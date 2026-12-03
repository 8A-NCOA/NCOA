import { useState, useEffect, useRef, useCallback } from 'react';
import { doc, getDoc, setDoc, onSnapshot, serverTimestamp, collection, type DocumentSnapshot, type QuerySnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import type { RollCallData } from '../../types/rollcall/rollcall.type';
import {
    CONFIRM_TIMEOUT_MS,
    SHEET_SETTLE_MS,
    fingerprintDocs,
    settleDelay,
    sheetVersionOf,
    type FreshnessStatus,
    type SheetMode,
    type SheetVersion,
} from '../../utils/freshness/freshness';
import { ROLL_CALL_RULE_VERSION, readLocalRollCall, rollCallStamp, writeLocalRollCall } from '../../utils/rollcall/rollcall.cache';

const FUNCTION_URL = 'https://getrollcalldata-daomamzojq-du.a.run.app';
/** 서버 확인은 됐는데 계산이 이만큼 늦어지면 이전 데이터를 표시와 함께 보여준다 */
const COMPUTE_TIMEOUT_MS = 10_000;

interface View {
    dateStr: string;
    mode: SheetMode | null;
    data: RollCallData | null;
    status: FreshnessStatus;
}

async function computeRollCall(dateStr: string): Promise<{ data: RollCallData; cacheable: boolean }> {
    const res = await fetch(`${FUNCTION_URL}?date=${dateStr}&t=${Date.now()}`);
    const json = await res.json();
    if (json.status !== 'success') throw new Error(json.message || '점호 계산 실패');
    // 앱과 함수의 규칙 버전이 다르면(배포 중) 보여주기만 하고 저장하지 않는다
    return { data: json.data, cacheable: json.ruleVersion === ROLL_CALL_RULE_VERSION };
}

/**
 * 점호 데이터. 서버가 확인한 현재 상태(시트 수정 시각·인원·캘린더·규칙 버전)와 정확히 맞는 결과만 'fresh'로 보여준다.
 * 확인이 늦어지면 이전 데이터를 'stale'로 보여주고, 확인되면 바꾼다.
 */
export function useRollCallSync(baseDate: Date) {
    const dateStr = `${baseDate.getFullYear()}-${String(baseDate.getMonth() + 1).padStart(2, '0')}-${String(baseDate.getDate()).padStart(2, '0')}`;

    // 기기에 저장된 값(fromCache)은 최신인지 알 수 없으므로 서버가 확인한 값만 쓴다
    const [sheet, setSheet] = useState<SheetVersion | null>(null);
    const [membersFp, setMembersFp] = useState<string | null>(null);
    const [schedulesFp, setSchedulesFp] = useState<string | null>(null);
    /** 서버 확인 전에 이전 데이터를 찾을 때만 쓰는, 기기에 저장된 시트 모드 */
    const cachedModeRef = useRef<SheetMode | null>(null);

    useEffect(() => {
        const opts = { includeMetadataChanges: true };
        const unsubSheet = onSnapshot(doc(db, 'settings', 'spreadsheet'), opts, (snap: DocumentSnapshot) => {
            const version = sheetVersionOf(snap.data());
            if (snap.exists()) cachedModeRef.current = version.mode;
            const confirmed = !snap.metadata.fromCache && !snap.metadata.hasPendingWrites;
            setSheet(prev => !confirmed ? null
                : prev?.mode === version.mode && prev.updatedAt === version.updatedAt ? prev : version);
        });
        const watch = (name: string, set: (fp: string | null) => void) =>
            onSnapshot(collection(db, name), opts, (snap: QuerySnapshot) => {
                const confirmed = !snap.metadata.fromCache && !snap.metadata.hasPendingWrites;
                set(confirmed ? fingerprintDocs(snap.docs.map(d => ({ id: d.id, data: d.data() }))) : null);
            });
        const unsubMembers = watch('members', setMembersFp);
        const unsubSchedules = watch('schedules', setSchedulesFp);
        return () => {
            unsubSheet();
            unsubMembers();
            unsubSchedules();
        };
    }, []);

    const mode = sheet?.mode ?? null;
    const updatedAt = sheet?.updatedAt ?? null;
    const stamp = updatedAt && membersFp && schedulesFp
        ? rollCallStamp({ updatedAt, members: membersFp, schedules: schedulesFp })
        : null;

    const [view, setViewState] = useState<View>({ dateStr, mode: null, data: null, status: 'loading' });
    const viewRef = useRef(view);
    const setView = useCallback((next: View) => {
        viewRef.current = next;
        setViewState(next);
    }, []);

    // 요청 번호: 가장 마지막에 시작한 일의 결과만 화면에 반영한다
    const runRef = useRef(0);

    /** 서버에서 새로 계산해 보여주고 저장한다 */
    const compute = useCallback(async (run: number, target: { dateStr: string; mode: SheetMode | null; stamp: string | null }) => {
        const { data, cacheable } = await computeRollCall(target.dateStr);
        if (runRef.current !== run) return;

        const prev = viewRef.current;
        const same = prev.dateStr === target.dateStr && prev.data !== null && JSON.stringify(prev.data) === JSON.stringify(data);
        setView({ dateStr: target.dateStr, mode: target.mode, data: same ? prev.data : data, status: 'fresh' });

        if (!cacheable || !target.mode || !target.stamp) return;
        const local = readLocalRollCall(target.mode, target.dateStr);
        if (local?.stamp === target.stamp && JSON.stringify(local.data) === JSON.stringify(data)) return;
        writeLocalRollCall(target.mode, target.dateStr, { stamp: target.stamp, data, savedAt: Date.now() });
        // 날짜마다 문서 하나만 두고 덮어쓴다 (stamp가 맞을 때만 읽으므로 안전)
        setDoc(doc(db, 'rollcall_cache', `${target.mode}_${target.dateStr}`), { stamp: target.stamp, data, updatedAt: serverTimestamp() })
            .catch(e => console.error('Firestore cache write error:', e));
    }, [setView]);

    /** 최신 확인이나 계산이 안 될 때: 보던 것 또는 이 기기의 이전 데이터를 '이전 데이터'로 보여준다 */
    const showStale = useCallback((target: { dateStr: string; mode: SheetMode | null }, whenMissing: FreshnessStatus) => {
        const prev = viewRef.current;
        const shown = prev.dateStr === target.dateStr && (!target.mode || !prev.mode || prev.mode === target.mode) ? prev.data : null;
        const fallbackMode = target.mode ?? cachedModeRef.current;
        const data = shown ?? (fallbackMode ? readLocalRollCall(fallbackMode, target.dateStr)?.data : null) ?? null;
        setView({ dateStr: target.dateStr, mode: shown ? prev.mode : fallbackMode, data, status: data ? 'stale' : whenMissing });
    }, [setView]);

    useEffect(() => {
        const run = ++runRef.current;
        const target = { dateStr, mode, stamp };
        const alive = () => runRef.current === run;
        const timers: ReturnType<typeof setTimeout>[] = [];
        const later = (fn: () => void, ms: number) => { timers.push(setTimeout(() => { if (alive()) fn(); }, ms)); };
        const stop = () => timers.forEach(clearTimeout);
        const computeOrStale = () => compute(run, target).catch(e => {
            console.error('roll call compute error:', e);
            if (alive()) showStale(target, 'error');
        }).finally(stop);

        if (!mode || !stamp || !updatedAt) {
            // 아직 서버가 확인하지 않았다. 늦어지면 이전 데이터를 보여주면서 계산 함수에 직접 물어본다
            later(() => {
                showStale(target, 'loading');
                computeOrStale();
            }, CONFIRM_TIMEOUT_MS);
            return stop;
        }

        const load = async () => {
            const prev = viewRef.current;
            const watching = prev.dateStr === dateStr && prev.mode === mode && prev.data !== null;

            const local = readLocalRollCall(mode, dateStr);
            if (local?.stamp === stamp) {
                setView({ dateStr, mode, data: local.data, status: 'fresh' });
            } else {
                setView(watching ? { ...prev, status: 'updating' } : { dateStr, mode, data: null, status: 'loading' });
                later(() => showStale(target, 'loading'), COMPUTE_TIMEOUT_MS);

                // 보는 중에 바뀌었으면 연속 편집을 모은다. 처음 열 때는 방금 고친 시트일 때만 기다린다
                const wait = watching && prev.status !== 'stale' ? SHEET_SETTLE_MS : settleDelay(updatedAt, Date.now());
                if (wait > 0) await new Promise<void>(resolve => { timers.push(setTimeout(resolve, wait)); });
                if (!alive()) return;

                try {
                    const snap = await getDoc(doc(db, 'rollcall_cache', `${mode}_${dateStr}`));
                    if (!alive()) return;
                    const shared = snap.data();
                    if (shared?.stamp === stamp) {
                        stop();
                        setView({ dateStr, mode, data: shared.data, status: 'fresh' });
                        writeLocalRollCall(mode, dateStr, { stamp, data: shared.data, savedAt: Date.now() });
                    }
                } catch (e) {
                    console.error('Firestore cache read error:', e);
                }
                if (!alive()) return;
            }

            // 맞는 캐시를 보여준 뒤에도 한 번은 뒤에서 확인한다 (알림 없이 시트가 바뀐 경우 대비, 같으면 화면은 그대로)
            if (viewRef.current.status === 'fresh') {
                compute(run, target).catch(e => console.error('roll call verify error:', e));
            } else {
                computeOrStale();
            }
        };
        load();
        return stop;
    }, [dateStr, mode, updatedAt, stamp, compute, showStale, setView]);

    const refresh = useCallback((clear: boolean) => {
        const run = ++runRef.current;
        // 방금 고친 시트는 CSV에 아직 반영되지 않았을 수 있으므로 결과를 저장하지 않는다
        const settled = !updatedAt || settleDelay(updatedAt, Date.now()) === 0;
        const target = { dateStr, mode, stamp: settled ? stamp : null };
        const prev = viewRef.current;
        const keep = !clear && prev.dateStr === dateStr && prev.data !== null;
        setView(keep ? { ...prev, status: 'updating' } : { dateStr, mode, data: null, status: 'loading' });
        return compute(run, target).catch(e => {
            console.error('roll call refresh error:', e);
            if (runRef.current === run) showStale(target, 'error');
        });
    }, [dateStr, mode, updatedAt, stamp, compute, showStale, setView]);

    // 휴대폰에서 앱으로 돌아오거나 인터넷이 다시 연결되면, 보던 화면은 두고 다시 확인한다
    useEffect(() => {
        const onVisible = () => { if (document.visibilityState === 'visible') refresh(false); };
        const onOnline = () => { refresh(false); };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('online', onOnline);
        return () => {
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('online', onOnline);
        };
    }, [refresh]);

    // 날짜나 시트를 막 바꾼 순간에는 이전 화면의 데이터를 내보내지 않는다
    const matches = view.dateStr === dateStr && (!mode || !view.mode || view.mode === mode);
    return {
        rollCallData: matches ? view.data : null,
        status: matches ? view.status : 'loading' as FreshnessStatus,
        handleManualRefresh: () => refresh(true),
    };
}
