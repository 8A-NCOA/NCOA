import type { MovementRecord } from '../../types/movement/movement.type';

/** 시트에서 이어진 휴가 한 덩어리 (YYYY-MM-DD) */
export interface VacationBlock {
    start: string;
    end: string;
}

const addDays = (iso: string, n: number) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
};
const dayCount = (start: string, end: string) =>
    Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;

/** 카드에 보이는 날짜에서 휴가 덩어리를 찾는다. 하루라도 떨어져 있으면 다른 휴가다. 카드 끝에 닿은 덩어리는 카드 밖으로 이어서 센다. */
export function findVacationBlocks(dates: string[], isVacation: (iso: string) => boolean): VacationBlock[] {
    const blocks: VacationBlock[] = [];
    for (const iso of dates) {
        if (!isVacation(iso)) continue;
        const last = blocks[blocks.length - 1];
        if (last && addDays(last.end, 1) === iso) last.end = iso;
        else blocks.push({ start: iso, end: iso });
    }
    const first = blocks[0];
    const last = blocks[blocks.length - 1];
    if (first && first.start === dates[0]) {
        while (isVacation(addDays(first.start, -1))) first.start = addDays(first.start, -1);
    }
    if (last && last.end === dates[dates.length - 1]) {
        while (isVacation(addDays(last.end, 1))) last.end = addDays(last.end, 1);
    }
    return blocks;
}

/**
 * 저장된 출타 기록에 시트의 휴가를 보충한다 (카드 표시용). 저장 기록은 바꾸지 않고 새 목록을 돌려준다.
 * - 겹치는 저장 휴가가 있으면 그 휴가만 시트 덩어리만큼 넓힌다
 * - 없으면 그 덩어리를 '연가 N일'로 넣는다 (보이는 기간 window와 겹칠 때만)
 */
export function fillVacationsFromSheet(
    records: MovementRecord[],
    blocks: VacationBlock[],
    window: { start: string; end: string },
    name: string
): MovementRecord[] {
    const result = records.map(r => ({ ...r }));
    for (const { start, end } of blocks) {
        const overlapping = result
            .filter(r => r.type === 'vacation' && r.startDate <= end && r.endDate >= start)
            .sort((a, b) => a.startDate.localeCompare(b.startDate));
        if (overlapping.length > 0) {
            const first = overlapping[0];
            const last = overlapping[overlapping.length - 1];
            if (start < first.startDate) first.startDate = start;
            if (end > last.endDate) last.endDate = end;
            overlapping.forEach(v => {
                if (!v.reason || v.reason === '연가') v.reason = `연가 ${dayCount(v.startDate, v.endDate)}일`;
            });
        } else if (start <= window.end && end >= window.start) {
            result.push({
                id: `synth-vac-${name}-${start}`,
                name,
                type: 'vacation',
                startDate: start,
                endDate: end,
                reason: `연가 ${dayCount(start, end)}일`
            } as MovementRecord);
        }
    }
    return result;
}

const TYPE_ORDER: Record<string, number> = { pass: 1, stay: 2, vacation: 3 };

/** 날짜순 (시작일 → 종료일 → 외박·잔류·휴가) */
export function compareMovementsByDate(a: MovementRecord, b: MovementRecord): number {
    return a.startDate.localeCompare(b.startDate)
        || a.endDate.localeCompare(b.endDate)
        || (TYPE_ORDER[a.type] || 9) - (TYPE_ORDER[b.type] || 9);
}

export interface MovementCardGroup {
    type: MovementRecord['type'];
    reason: string;
    /** 이 항목에 함께 적을 기록 (휴가는 항상 하나) */
    items: MovementRecord[];
}

/**
 * 카드 말풍선에 적을 항목을 날짜순으로 묶는다.
 * - 외박: 당직을 피해 나눠 나간 외박은 사유가 같으므로 한 항목에 날짜를 함께 적는다
 * - 휴가: 사유가 같아도('연가 3일'이 두 번) 서로 다른 휴가이므로 각각 적는다
 * 같은 기간의 중복 기록은 한 번만 적는다.
 */
export function groupMovementsForCard(records: MovementRecord[]): MovementCardGroup[] {
    const groups: MovementCardGroup[] = [];
    [...records]
        .sort(compareMovementsByDate)
        .filter(m => m.type === 'vacation' || m.reason)
        .filter((m, i, arr) => arr.findIndex(o => o.type === m.type && o.startDate === m.startDate && o.endDate === m.endDate) === i)
        .forEach(m => {
            const reason = (m.reason || '연가').trim();
            const same = m.type === 'vacation' ? undefined : groups.find(g => g.type === m.type && g.reason === reason);
            if (same) same.items.push(m);
            else groups.push({ type: m.type, reason, items: [m] });
        });
    return groups;
}

/**
 * 이번 기간 문서(출타 특이사항)에 적을 휴가: 출발일이 이번 기간(수~화) 안인 것만, 날짜순.
 * 휴가마다 출발일은 하나이므로 어느 기간엔가 꼭 한 번만 적힌다. 외박과 이어졌는지는 보지 않는다.
 * (카드·편집 화면은 '없는 사람'을 보는 곳이라 겹치는 기간마다 표시한다)
 */
export function vacationsDepartingIn(
    records: MovementRecord[],
    blocks: VacationBlock[],
    period: VacationBlock,
    name: string
): MovementRecord[] {
    return fillVacationsFromSheet(records.filter(r => r.type === 'vacation'), blocks, period, name)
        .filter(v => v.startDate >= period.start && v.startDate <= period.end)
        .sort(compareMovementsByDate)
        .filter((v, i, arr) => arr.findIndex(o => o.startDate === v.startDate && o.endDate === v.endDate) === i);
}
