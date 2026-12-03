import { collection, onSnapshot, query, where, type Query, type QuerySnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { CONFIRM_TIMEOUT_MS } from './freshness';

/** 시작일이 from(YYYY-MM-DD) 이후인 일정. 여러 화면이 같은 from을 쓰면 한 번만 읽는다 */
export const recentSchedules = (from: string) => query(collection(db, 'schedules'), where('startDate', '>=', from));

/** 시작일이 from(YYYY-MM-DD) 이후인 출타 기록 */
export const recentMovements = (from: string) => query(collection(db, 'movements'), where('startDate', '>=', from));

/**
 * 서버가 확인한 결과부터 전달하는 구독. 기기에 저장된 일부 기록이 먼저 보였다가 바뀌는 것을 막는다.
 * 확인이 늦어지면(오프라인 등) 저장된 기록을 전달한다.
 */
export function watchConfirmed(q: Query, apply: (snap: QuerySnapshot) => void): () => void {
    let started = false;
    let waiting: QuerySnapshot | null = null;
    let delivered = false;
    const deliver = (snap: QuerySnapshot) => {
        delivered = true;
        apply(snap);
    };
    const timer = setTimeout(() => {
        started = true;
        if (waiting) deliver(waiting);
    }, CONFIRM_TIMEOUT_MS);
    const unsub = onSnapshot(q, { includeMetadataChanges: true }, (snap: QuerySnapshot) => {
        if (!started && snap.metadata.fromCache) {
            waiting = snap;
            return;
        }
        clearTimeout(timer);
        started = true;
        // 처음 전달한 뒤에는 내용이 바뀐 알림만 전달한다
        if (!delivered || snap.docChanges().length > 0) deliver(snap);
    }, (e) => console.error('구독 오류:', e));
    return () => {
        clearTimeout(timer);
        unsub();
    };
}
