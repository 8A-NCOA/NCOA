import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSheetEvents, parseScheduleEvents, rollCallLists } from '../functions/src/utils/sheet.util.ts';

/** 한 사람의 칸 ({'12.1': '휴가복귀', ...}, 2026년) → 오늘·내일 점호 명단 (이름 목록) */
function listsFor(cells: Record<string, string>, today: string, tomorrow: string, name = '홍길동') {
    const days = Object.keys(cells).map(md => {
        const [m, d] = md.split('.').map(Number);
        return { dateStr: `2026-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, m, d, cell: cells[md] };
    }).sort((a, b) => a.dateStr.localeCompare(b.dateStr));
    const data = [{ name, days }];
    const events = parseSheetEvents(data, data, data, today, tomorrow);
    const l = rollCallLists(events, today, tomorrow);
    const names = (list: any[]) => list.map((e: any) => e.memo);
    return {
        eveningVacations: names(l.eveningVacations),
        eveningPasses: names(l.eveningPasses),
        morningVacations: names(l.morningVacations),
        morningPasses: names(l.morningPasses),
        tomorrowVacationDeparts: names(l.tomorrowVacationDeparts),
        tomorrowPassDeparts: names(l.tomorrowPassDeparts),
        events,
    };
}

const none = { eveningVacations: [], eveningPasses: [], morningVacations: [], morningPasses: [], tomorrowVacationDeparts: [], tomorrowPassDeparts: [] };
const pick = (r: any) => { const { events: _e, ...rest } = r; return rest; };

// 실제 사례: 최인성 병장 (12/1 휴가복귀, 12/2 외박출발)
const CHOI = {
    '11.29': '외박복귀/휴가출발', '11.30': '휴가', '12.1': '휴가복귀', '12.2': '외박출발',
    '12.3': '외박', '12.4': '외박', '12.5': '외박', '12.6': '휴가출발', '12.7': '휴가',
};

test('12/1 저녁: 휴가에서 복귀해 부대에 있고, 내일 외박 출발자로만 나온다', () => {
    assert.deepEqual(pick(listsFor(CHOI, '2026-12-01', '2026-12-02')), { ...none, tomorrowPassDeparts: ['홍길동'] });
});

test('12/2 저녁: 외박 (12.3~12.5), 12/3 아침도 외박', () => {
    const r = listsFor(CHOI, '2026-12-02', '2026-12-03');
    assert.deepEqual(r.eveningPasses, ['홍길동']);
    assert.deepEqual(r.morningPasses, ['홍길동']);
    assert.deepEqual(r.tomorrowPassDeparts, []);
    const pass = r.events.find((e: any) => e.type === 'pass' && e.startDate === '2026-12-02');
    assert.equal(pass.dateText, '12.3~12.5');
});

test('11/30 저녁: 휴가 중 (11.29~12.1), 12/1 아침도 휴가', () => {
    const r = listsFor(CHOI, '2026-11-30', '2026-12-01');
    assert.deepEqual(r.eveningVacations, ['홍길동']);
    assert.deepEqual(r.morningVacations, ['홍길동']);
    assert.deepEqual(r.eveningPasses, []);
    assert.equal(r.events.find((e: any) => e.type === 'vacation' && e.startDate === '2026-11-30').dateText, '11.29~12.1');
});

// 실제 사례: 김원범 병장 (11/19 휴가복귀, 11/20 외박출발)
const KIM = { '11.16': '휴가출발', '11.17': '휴가', '11.18': '휴가', '11.19': '휴가복귀', '11.20': '외박출발', '11.21': '외박', '11.22': '외박복귀' };

test('11/18 저녁: 휴가 중이고, 내일(11/19) 외박 출발자가 아니다', () => {
    const r = listsFor(KIM, '2026-11-18', '2026-11-19');
    assert.deepEqual(r.eveningVacations, ['홍길동']);
    assert.deepEqual(r.tomorrowPassDeparts, []);
    assert.deepEqual(r.morningVacations, ['홍길동']);
});

test('11/19 저녁: 부대에 있고, 내일 외박 출발', () => {
    assert.deepEqual(pick(listsFor(KIM, '2026-11-19', '2026-11-20')), { ...none, tomorrowPassDeparts: ['홍길동'] });
});

test('휴가복귀/외박출발: 그날 아침은 휴가, 밤은 외박', () => {
    const cells = { '11.13': '휴가출발', '11.14': '휴가', '11.15': '휴가복귀/외박출발', '11.16': '외박', '11.17': '외박복귀' };
    const before = listsFor(cells, '2026-11-14', '2026-11-15');
    assert.deepEqual(before.morningVacations, ['홍길동']);
    assert.deepEqual(before.morningPasses, []);
    assert.deepEqual(before.tomorrowPassDeparts, ['홍길동']);
    const day = listsFor(cells, '2026-11-15', '2026-11-16');
    assert.deepEqual(day.eveningPasses, ['홍길동']);
    assert.deepEqual(day.eveningVacations, []);
    assert.deepEqual(day.morningPasses, ['홍길동']);
});

test('외박복귀/외박출발 (연속 외박): 아침도 밤도 외박, 내일 외박 출발자가 아니다', () => {
    const cells = { '11.13': '외박출발', '11.14': '외박복귀/외박출발', '11.15': '외박', '11.16': '외박복귀' };
    const before = listsFor(cells, '2026-11-13', '2026-11-14');
    assert.deepEqual(before.eveningPasses, ['홍길동']);
    assert.deepEqual(before.morningPasses, ['홍길동']);
    assert.deepEqual(before.tomorrowPassDeparts, []);
    assert.deepEqual(listsFor(cells, '2026-11-14', '2026-11-15').eveningPasses, ['홍길동']);
});

test('외박복귀/휴가출발 (외휴연계): 아침은 외박, 밤은 휴가, 내일 휴가 출발자로 나온다', () => {
    const cells = { '11.13': '외박출발', '11.14': '외박', '11.15': '외박복귀/휴가출발', '11.16': '휴가', '11.17': '휴가복귀' };
    const before = listsFor(cells, '2026-11-14', '2026-11-15');
    assert.deepEqual(before.morningPasses, ['홍길동']);
    assert.deepEqual(before.morningVacations, []);
    assert.deepEqual(before.tomorrowVacationDeparts, ['홍길동']);
    const day = listsFor(cells, '2026-11-15', '2026-11-16');
    assert.deepEqual(day.eveningVacations, ['홍길동']);
    assert.deepEqual(day.eveningPasses, []);
});

test('당일 휴가 (휴가출발/휴가복귀): 아침·밤 모두 부대', () => {
    assert.deepEqual(pick(listsFor({ '11.14': '', '11.15': '휴가출발/휴가복귀', '11.16': '' }, '2026-11-15', '2026-11-16')), none);
    assert.deepEqual(listsFor({ '11.14': '', '11.15': '휴가출발/휴가복귀' }, '2026-11-14', '2026-11-15').morningVacations, []);
});

test('예전 표기: 휴가복귀 다음 날이 바로 외박일이면 복귀일 밤은 외박', () => {
    const r = listsFor({ '11.13': '휴가출발', '11.14': '휴가복귀', '11.15': '외박', '11.16': '외박복귀' }, '2026-11-14', '2026-11-15');
    assert.deepEqual(r.eveningPasses, ['홍길동']);
    assert.deepEqual(r.eveningVacations, []);
});

test('캘린더 일정(유급생)도 같은 규칙: 외박 12/3~12/5는 12/2 밤부터 12/5 아침까지', () => {
    const schedules = [{ type: 'pass', memo: '유급생', startDate: '2026-12-03', endDate: '2026-12-05' }];
    const at = (today: string, tomorrow: string) => rollCallLists(parseScheduleEvents(schedules, [today, tomorrow]), today, tomorrow);
    const d1 = at('2026-12-01', '2026-12-02');
    assert.deepEqual(d1.eveningPasses, []);
    assert.deepEqual(d1.tomorrowPassDeparts.map((e: any) => e.memo), ['유급생']);
    assert.deepEqual(d1.morningPasses, []);
    const d2 = at('2026-12-02', '2026-12-03');
    assert.deepEqual(d2.eveningPasses.map((e: any) => e.memo), ['유급생']);
    assert.deepEqual(d2.morningPasses.map((e: any) => e.memo), ['유급생']);
    const d5 = at('2026-12-05', '2026-12-06');
    assert.deepEqual(d5.eveningPasses, []);
});
