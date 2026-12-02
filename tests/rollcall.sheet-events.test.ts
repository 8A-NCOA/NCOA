import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSheetEvents } from '../functions/src/utils/sheet.util.ts';

/** 한 사람의 11/12~11/18 셀로 점호 이벤트를 만든다 (오늘 = 11/15) */
function eventsFor(cells: Record<string, string>, today = '2026-11-15', tomorrow = '2026-11-16') {
    const days = ['12', '13', '14', '15', '16', '17', '18'].map(d => ({ dateStr: `2026-11-${d}`, m: 11, d: Number(d), cell: cells[`11.${d}`] || '' }));
    const data = [{ name: '홍길동', days }];
    return parseSheetEvents(data, data, data, today, tomorrow).filter((e: any) => e.startDate === today);
}

test('외휴연계 (외박복귀/휴가출발): on pass in the morning, on leave at night, not a pass returnee', () => {
    const ev = eventsFor({ '11.13': '외박출발', '11.14': '외박', '11.15': '외박복귀/휴가출발', '11.16': '휴가', '11.17': '휴가복귀' });
    const vac = ev.find((e: any) => e.type === 'vacation');
    const pass = ev.find((e: any) => e.type === 'pass');
    assert.ok(vac && vac.isDepartDay && !vac.isReturnDay && vac.eveningAway && !vac.morningAway);
    assert.equal(vac.dateText, '11.15~11.17');
    assert.ok(pass && pass.morningAway && !pass.eveningAway && pass.isConsecutive && !pass.isDepartDay);
    assert.equal(pass.dateText, '11.14~11.15');
});

test('휴외연계 (both labels) is a vacation return plus a pass departure, like the old label', () => {
    for (const cell of ['휴가복귀/외박출발', '휴가복귀(연계)/외박출발', '외박 휴가복귀/외박출발']) {
        const ev = eventsFor({ '11.13': '휴가출발', '11.14': '휴가', '11.15': cell, '11.16': '외박', '11.17': '외박복귀' });
        const vac = ev.find((e: any) => e.type === 'vacation');
        const pass = ev.find((e: any) => e.type === 'pass');
        assert.ok(vac && vac.isReturnDay, cell);
        assert.ok(pass && pass.isDepartDay, cell);
    }
});

test('당일 휴가 returns the same evening; with a pass departure it also departs on pass', () => {
    const one = eventsFor({ '11.15': '휴가출발/휴가복귀' });
    assert.equal(one.length, 1);
    assert.equal(one[0].isReturnDay, true);

    const thenPass = eventsFor({ '11.15': '휴가출발/휴가복귀/외박출발', '11.16': '외박', '11.17': '외박복귀' });
    assert.ok(thenPass.some((e: any) => e.type === 'vacation' && e.isReturnDay));
    assert.ok(thenPass.some((e: any) => e.type === 'pass' && e.isDepartDay));
});

test('외박 복귀일에 당일 휴가 (외박복귀/휴가출발/휴가복귀) is back that evening, with no pass departure', () => {
    const ev = eventsFor({ '11.13': '외박출발', '11.14': '외박', '11.15': '외박복귀/휴가출발/휴가복귀' });
    assert.ok(ev.every((e: any) => !e.eveningAway));
    assert.ok(!ev.some((e: any) => e.type === 'pass' && e.isDepartDay));
    const vac = ev.find((e: any) => e.type === 'vacation');
    assert.ok(vac && vac.isReturnDay);
});

test('plain pass return still works', () => {
    const ev = eventsFor({ '11.13': '외박출발', '11.14': '외박', '11.15': '외박복귀' });
    assert.equal(ev[0].type, 'pass');
    assert.equal(ev[0].isReturnDay, true);
    assert.equal(ev[0].dateText, '11.14~11.15');
});

test('a same-day vacation (휴가출발/휴가복귀) is not a 외휴연계 departure', () => {
    const ev = eventsFor({ '11.15': '휴가출발/휴가복귀' });
    assert.equal(ev[0].isConsecutive, false);
});

test('외박복귀/휴가출발 is the 외휴연계 departure', () => {
    const ev = eventsFor({ '11.13': '외박출발', '11.14': '외박', '11.15': '외박복귀/휴가출발', '11.16': '휴가' });
    const vac = ev.find((e: any) => e.type === 'vacation');
    assert.equal(vac.isConsecutive, true);
});

test('휴가 복귀 다음 날 외박출발이면 복귀일에는 외박 출발이 아니다', () => {
    // 11/15 휴가복귀, 11/16 외박출발, 11/17~18 외박
    const cells = { '11.13': '휴가출발', '11.14': '휴가', '11.15': '휴가복귀', '11.16': '외박출발', '11.17': '외박', '11.18': '외박복귀' };
    const onReturnDay = eventsFor(cells);
    assert.equal(onReturnDay.length, 1);
    assert.equal(onReturnDay[0].type, 'vacation');
    assert.equal(onReturnDay[0].isReturnDay, true);

    // 전날(11/14) 저녁점호의 '익일' 이벤트에도 11/15 외박 출발이 없어야 한다
    const days = ['12', '13', '14', '15', '16', '17', '18'].map(d => ({ dateStr: `2026-11-${d}`, m: 11, d: Number(d), cell: (cells as Record<string, string>)[`11.${d}`] || '' }));
    const data = [{ name: '홍길동', days }];
    const tomorrowEvents = parseSheetEvents(data, data, data, '2026-11-14', '2026-11-15').filter((e: any) => e.startDate === '2026-11-15');
    assert.ok(!tomorrowEvents.some((e: any) => e.type === 'pass' && e.isDepartDay));

    // 출발일(11/16)에는 외박 출발로 잡힌다
    const departEvents = parseSheetEvents(data, data, data, '2026-11-16', '2026-11-17').filter((e: any) => e.startDate === '2026-11-16');
    assert.ok(departEvents.some((e: any) => e.type === 'pass' && e.isDepartDay));
});

test('휴가 복귀 다음 날이 바로 외박일이면(예전 표기) 복귀일에 외박 출발', () => {
    const ev = eventsFor({ '11.13': '휴가출발', '11.14': '휴가', '11.15': '휴가복귀', '11.16': '외박', '11.17': '외박복귀' });
    assert.ok(ev.some((e: any) => e.type === 'pass' && e.isDepartDay));
});
