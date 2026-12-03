import type { RollCallData } from '../../types/rollcall/rollcall.type';

/**
 * 점호 계산 규칙 버전. functions/src/config/rollCall.config.ts 와 같은 값이어야 한다 (테스트로 확인).
 * 점호 명단을 만드는 규칙을 고치면 두 곳을 함께 올린다 → 예전 규칙으로 계산한 캐시를 쓰지 않는다.
 */
export const ROLL_CALL_RULE_VERSION = 1;

export interface RollCallCacheEntry {
    /** 이 결과를 계산할 때의 상태. 지금 상태와 같을 때만 최신으로 본다 */
    stamp: string;
    data: RollCallData;
    /** 서버가 마지막으로 계산하거나 확인한 시각 */
    savedAt: number;
}

/** 알림 없이 시트가 바뀐 경우에 대비해, 맞는 캐시도 이만큼 지나면 한 번 더 계산해 확인한다 */
const VERIFY_AFTER_MS = 10 * 60 * 1000;

export const needsVerify = (savedAt: number, now: number) => now - savedAt >= VERIFY_AFTER_MS;

/** 점호 결과를 바꾸는 모든 것: 규칙 버전, 시트 수정 시각, 인원, 캘린더 (날짜와 운영/테스트는 저장 위치로 나눈다) */
export const rollCallStamp = (p: { updatedAt: string; members: string; schedules: string }) =>
    `r${ROLL_CALL_RULE_VERSION}_${p.updatedAt}_${p.members}_${p.schedules}`;

const PREFIX = 'ncoa_rollcall_';
const KEEP_MS = 14 * 24 * 3600 * 1000;
const keyOf = (mode: string, dateStr: string) => `${PREFIX}${mode}_${dateStr}`;

export function readLocalRollCall(mode: string, dateStr: string): RollCallCacheEntry | null {
    try {
        const raw = localStorage.getItem(keyOf(mode, dateStr));
        const entry = raw ? JSON.parse(raw) : null;
        return entry?.stamp && entry?.data ? entry : null;
    } catch {
        return null;
    }
}

export function writeLocalRollCall(mode: string, dateStr: string, entry: RollCallCacheEntry) {
    try {
        // 예전 형식(rollcall_...)과 오래된 날짜의 캐시를 지운다
        for (const k of Object.keys(localStorage)) {
            if (k.startsWith('rollcall_')) localStorage.removeItem(k);
            else if (k.startsWith(PREFIX)) {
                const savedAt = JSON.parse(localStorage.getItem(k) || '{}').savedAt || 0;
                if (entry.savedAt - savedAt > KEEP_MS) localStorage.removeItem(k);
            }
        }
        localStorage.setItem(keyOf(mode, dateStr), JSON.stringify(entry));
    } catch {
        // 저장하지 못해도 화면은 그대로
    }
}
