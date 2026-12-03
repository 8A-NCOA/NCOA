/**
 * "서버에서 확인한 최신 상태와 정확히 맞는 결과만 보여준다"를 위한 계산 (화면·Firestore와 무관한 순수 함수).
 */

/** 화면에 보이는 데이터의 상태. stale = 최신인지 확인하지 못한 이전 데이터 */
export type FreshnessStatus = 'loading' | 'fresh' | 'updating' | 'stale' | 'error';

/** 서버 확인을 이만큼 기다려도 안 되면 이전 데이터를 표시와 함께 보여준다 */
export const CONFIRM_TIMEOUT_MS = 3000;
/** 시트를 고친 직후에는 연속 편집을 모으고 구글 CSV에 반영되기를 이만큼 기다린다 */
export const SHEET_SETTLE_MS = 4000;

export type SheetMode = 'test' | 'prod';

export interface SheetVersion {
    mode: SheetMode;
    /** 시트 수정 시각(ms 문자열). 기록이 없으면 '0' */
    updatedAt: string;
}

const toMillis = (value: unknown): number => {
    if (!value) return 0;
    const v = value as { toMillis?: () => number };
    const ms = typeof v.toMillis === 'function' ? v.toMillis() : Number(value);
    return Number.isFinite(ms) ? ms : 0;
};

/** settings/spreadsheet 문서 → 지금 쓰는 시트와 그 수정 시각 (모드별 시각과 공통 시각 중 나중 것) */
export function sheetVersionOf(data: Record<string, unknown> | undefined): SheetVersion {
    const mode: SheetMode = data?.mode === 'prod' ? 'prod' : 'test';
    const ms = Math.max(toMillis(data?.[mode === 'prod' ? 'prodUpdatedAt' : 'testUpdatedAt']), toMillis(data?.updatedAt));
    return { mode, updatedAt: String(ms) };
}

/** 마지막 시트 수정에서 SHEET_SETTLE_MS가 지날 때까지 남은 시간. 오래전에 고친 시트면 0 */
export function settleDelay(updatedAt: string, now: number): number {
    return Math.min(SHEET_SETTLE_MS, Math.max(0, SHEET_SETTLE_MS - (now - Number(updatedAt))));
}

/** 키 순서와 관계없이 같은 내용이면 같은 문자열 */
function stableStringify(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    if (value && typeof value === 'object') {
        const withMillis = value as { toMillis?: () => number };
        if (typeof withMillis.toMillis === 'function') return `t${withMillis.toMillis()}`;
        const obj = value as Record<string, unknown>;
        return `{${Object.keys(obj).sort().map(k => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
    }
    return JSON.stringify(value) ?? 'undefined';
}

/** 문서 모음의 내용을 짧게 요약한 값(지문). 문서 순서와 관계없고, 내용이 하나라도 바뀌면 달라진다 */
export function fingerprintDocs(docs: { id: string; data: unknown }[]): string {
    const text = docs.map(d => `${d.id}=${stableStringify(d.data)}`).sort().join('\n');
    // cyrb53
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
        const ch = text.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
