import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSheetEvents } from '../functions/src/utils/sheet.util.ts';
import { expectedReturnees, returnListStamp } from '../functions/src/utils/returnees.util.ts';

const TODAY = '2026-12-04';
const TOMORROW = '2026-12-05';

/** 이름별 12/3~12/6 시트 칸 → 12/4 복귀 명단 */
function lists(cells: Record<string, string[]>, opts: { passes?: any[]; link?: boolean; excluded?: string[] } = {}) {
    const data = Object.entries(cells).map(([name, row]) => ({
        name,
        days: row.map((cell, i) => ({ dateStr: `2026-12-0${3 + i}`, m: 12, d: 3 + i, cell })),
    }));
    const events = parseSheetEvents(data, data, data, TODAY, TOMORROW);
    return expectedReturnees(events, opts.passes || [], TODAY, new Set(opts.excluded || []), !!opts.link);
}

const CELLS = {
    휴가복귀: ['휴가', '휴가복귀', '', ''],
    외박복귀: ['외박', '외박복귀', '', ''],
    휴외연계: ['휴가', '휴가복귀/외박출발', '외박', '외박복귀'],
    외휴연계: ['외박', '외박복귀/휴가출발', '휴가', '휴가복귀'],
    내일복귀: ['휴가', '휴가', '휴가복귀', ''],
};

test('휴외연계 미허용: 바로 외박을 나가는 사람도 복귀 명단에 있다', () => {
    const r = lists(CELLS);
    assert.deepEqual(r.expectedVacation, ['휴가복귀', '휴외연계']);
    assert.deepEqual(r.expectedPass, ['외박복귀']);
});

test('휴외연계 허용: 바로 외박을 나가는 사람은 빠진다', () => {
    assert.deepEqual(lists(CELLS, { link: true }).expectedVacation, ['휴가복귀']);
});

test('시트에 외박출발이 없어도 내일 시작하는 외박 기록이 있으면 연계로 본다', () => {
    const passes = [{ name: '휴가복귀', type: 'pass', startDate: TOMORROW }];
    assert.deepEqual(lists(CELLS, { link: true, passes }).expectedVacation, []);
    // 잔류·휴가 기록은 외박 출발이 아니다
    const others = [{ name: '휴가복귀', type: 'stay' }, { name: '휴가복귀', type: 'vacation' }];
    assert.deepEqual(lists(CELLS, { link: true, passes: others }).expectedVacation, ['휴가복귀']);
});

test('유급생·러너는 명단에서 빠진다', () => {
    assert.deepEqual(lists(CELLS, { excluded: ['휴가복귀', '외박복귀'] }), { expectedVacation: ['휴외연계'], expectedPass: [] });
});

const at = (ms: number) => ({ toMillis: () => ms });

test('앱에서 저장하면(모드별 시각만 바뀌어도) 명단을 다시 만든다', () => {
    const before = returnListStamp({ mode: 'prod', updatedAt: at(1000), prodUpdatedAt: at(2000) }, { updatedAt: at(500) }, 100_000);
    const after = returnListStamp({ mode: 'prod', updatedAt: at(1000), prodUpdatedAt: at(90_000) }, { updatedAt: at(500) }, 100_000);
    assert.notEqual(before.stamp, after.stamp);
    // 테스트 시트 저장은 운영 명단과 관계없다
    const testEdit = returnListStamp({ mode: 'prod', updatedAt: at(1000), prodUpdatedAt: at(2000), testUpdatedAt: at(90_000) }, { updatedAt: at(500) }, 100_000);
    assert.equal(before.stamp, testEdit.stamp);
});

test('시트 공통 시각, 휴외연계 설정, 모드가 바뀌어도 다시 만든다', () => {
    const base = { mode: 'prod', updatedAt: at(1000), prodUpdatedAt: at(2000) };
    const stamp = (s: any, m: any) => returnListStamp(s, m, 100_000).stamp;
    const before = stamp(base, { updatedAt: at(500) });
    assert.notEqual(before, stamp({ ...base, updatedAt: at(3000) }, { updatedAt: at(500) }));
    assert.notEqual(before, stamp(base, { updatedAt: at(600) }));
    assert.notEqual(before, stamp({ ...base, mode: 'test' }, { updatedAt: at(500) }));
    assert.equal(stamp(null, null), 'test_0_0');
});

test('방금 고친 시트로 만든 명단은 확정하지 않는다', () => {
    const s = { mode: 'prod', prodUpdatedAt: at(10_000) };
    assert.equal(returnListStamp(s, null, 13_000).settled, false);
    assert.equal(returnListStamp(s, null, 14_000).settled, true);
});
