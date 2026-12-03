import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareMovementsByDate, fillVacationsFromSheet, findVacationBlocks, groupMovementsForCard, vacationsDepartingIn } from '../src/utils/movement/movement.vacation-blocks.ts';

const dates = Array.from({ length: 10 }, (_, i) => `2026-12-${String(i + 2).padStart(2, '0')}`);
const window = { start: '2026-12-02', end: '2026-12-08' };
const rec = (type: string, startDate: string, endDate: string, reason = '') =>
    ({ id: `${type}-${startDate}`, name: '강건', type, startDate, endDate, reason }) as any;
const on = (...days: string[]) => (iso: string) => days.includes(iso);

// 실제 사례: 12/4 당일 휴가 → 12/5~12/6 외박 → 12/7~12/9 휴가
test('떨어져 있는 두 휴가는 합쳐지지 않고, 외박과 함께 날짜순으로 나온다', () => {
    const saved = [
        rec('pass', '2026-12-05', '2026-12-06', '일반 투데이'),
        rec('vacation', '2026-12-04', '2026-12-04', '연가 1일'),
        rec('vacation', '2026-12-07', '2026-12-09', '연가 3일'),
    ];
    const blocks = findVacationBlocks(dates, on('2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09'));
    const result = fillVacationsFromSheet(saved, blocks, window, '강건').sort(compareMovementsByDate);
    assert.deepEqual(result.map(r => [r.type, r.startDate, r.endDate]), [
        ['vacation', '2026-12-04', '2026-12-04'],
        ['pass', '2026-12-05', '2026-12-06'],
        ['vacation', '2026-12-07', '2026-12-09'],
    ]);
});

test('저장 휴가가 시트보다 짧으면 넓혀 보여주되, 저장 기록은 바꾸지 않는다', () => {
    const saved = [rec('vacation', '2026-12-07', '2026-12-08', '연가')];
    const blocks = findVacationBlocks(dates, on('2026-12-07', '2026-12-08', '2026-12-09'));
    const [v] = fillVacationsFromSheet(saved, blocks, window, '강건');
    assert.equal(v.endDate, '2026-12-09');
    assert.equal(v.reason, '연가 3일');
    assert.equal(saved[0].endDate, '2026-12-08');
    assert.equal(saved[0].reason, '연가');
});

test('저장 기록이 없는 휴가는 시트로 채우고, 보이는 기간 밖이면 넣지 않는다', () => {
    const blocks = findVacationBlocks(dates, on('2026-12-03', '2026-12-10', '2026-12-11'));
    const result = fillVacationsFromSheet([], blocks, window, '강건');
    assert.deepEqual(result.map(r => [r.startDate, r.endDate, r.reason]), [['2026-12-03', '2026-12-03', '연가 1일']]);
});

test('카드 끝에 닿은 휴가는 카드 밖 날짜까지 이어서 센다', () => {
    const days = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-11', '2026-12-12'];
    assert.deepEqual(findVacationBlocks(dates, on(...days)), [
        { start: '2026-11-30', end: '2026-12-02' },
        { start: '2026-12-11', end: '2026-12-12' },
    ]);
});

test('특이사항 휴가: 출발일이 든 기간에 한 번만 나온다 (떨어진 휴가는 각각)', () => {
    const saved = [
        rec('pass', '2026-12-05', '2026-12-06', '일반 투데이'),
        rec('vacation', '2026-11-29', '2026-12-01', '연가 3일'),
        rec('vacation', '2026-12-07', '2026-12-09', '연가 3일'),
        rec('vacation', '2026-12-04', '2026-12-04', '연가 1일'),
    ];
    const isVac = on('2026-11-29', '2026-11-30', '2026-12-01', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09');
    const listed = (first: string, start: string, end: string) => {
        const from = Date.parse(`${first}T00:00:00Z`);
        const shown = Array.from({ length: 10 }, (_, i) => new Date(from + i * 86_400_000).toISOString().slice(0, 10));
        return vacationsDepartingIn(saved, findVacationBlocks(shown, isVac), { start, end }, '강건').map(v => `${v.startDate.slice(5)}~${v.endDate.slice(5)}`);
    };
    assert.deepEqual(listed('2026-11-25', '2026-11-25', '2026-12-01'), ['11-29~12-01']);
    assert.deepEqual(listed('2026-12-02', '2026-12-02', '2026-12-08'), ['12-04~12-04', '12-07~12-09']);
    assert.deepEqual(listed('2026-12-09', '2026-12-09', '2026-12-15'), []);
});

const groupsOf = (records: any[]) =>
    groupMovementsForCard(records).map(g => [g.type, g.reason, g.items.map(m => `${m.startDate}~${m.endDate}`)]);

// 실제 사례: 12/7~12/9 연가 3일 → 12/12~12/13 외박 → 12/14~12/16 연가 3일
test('말풍선: 사유가 같은 두 휴가도 따로, 날짜순으로 적는다', () => {
    assert.deepEqual(groupsOf([
        rec('vacation', '2026-12-14', '2026-12-16', '연가 3일'),
        rec('pass', '2026-12-12', '2026-12-13', '일반 투데이'),
        rec('vacation', '2026-12-07', '2026-12-09', '연가 3일'),
    ]), [
        ['vacation', '연가 3일', ['2026-12-07~2026-12-09']],
        ['pass', '일반 투데이', ['2026-12-12~2026-12-13']],
        ['vacation', '연가 3일', ['2026-12-14~2026-12-16']],
    ]);
});

test('말풍선: 당직을 피해 나눠 나간 외박은 한 항목, 같은 기간의 중복 기록은 한 번만', () => {
    assert.deepEqual(groupsOf([
        rec('pass', '2026-12-05', '2026-12-05', 'KOM 포데이'),
        rec('pass', '2026-12-07', '2026-12-08', 'KOM 포데이'),
        rec('vacation', '2026-12-09', '2026-12-09', '연가 1일'),
        rec('vacation', '2026-12-09', '2026-12-09', '연가 1일'),
    ]), [
        ['pass', 'KOM 포데이', ['2026-12-05~2026-12-05', '2026-12-07~2026-12-08']],
        ['vacation', '연가 1일', ['2026-12-09~2026-12-09']],
    ]);
});
