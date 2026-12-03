import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movementsFrom, schedulesFrom } from '../src/utils/freshness/data-window.ts';
import { needsVerify } from '../src/utils/rollcall/rollcall.cache.ts';

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day, 12);

test('출타 기록은 지난달 1일부터 (해가 바뀌어도)', () => {
    assert.equal(movementsFrom(d(2026, 12, 4)), '2026-11-01');
    assert.equal(movementsFrom(d(2026, 12, 31)), '2026-11-01');
    assert.equal(movementsFrom(d(2027, 1, 1)), '2026-12-01');
    assert.equal(movementsFrom(d(2027, 3, 31)), '2027-02-01');
});

test('시트가 범위 안에서 시작하면 그대로, 더 앞에서 시작하면 그 전달 1일까지 넓힌다', () => {
    assert.equal(movementsFrom(d(2026, 12, 4), d(2026, 11, 24)), '2026-11-01');
    assert.equal(movementsFrom(d(2026, 12, 4), d(2026, 11, 1)), '2026-11-01');
    assert.equal(movementsFrom(d(2026, 12, 4), d(2026, 10, 28)), '2026-09-01');
});

test('일정은 네 달 전 1일부터, 더 앞의 날짜를 보면 그 세 달 전 1일부터', () => {
    assert.equal(schedulesFrom(d(2026, 12, 4)), '2026-08-01');
    assert.equal(schedulesFrom(d(2027, 2, 28)), '2026-10-01');
    // 오늘·앞날·지난달을 볼 때는 같은 쿼리를 쓴다 (한 번만 과금)
    assert.equal(schedulesFrom(d(2026, 12, 4), d(2026, 12, 4)), '2026-08-01');
    assert.equal(schedulesFrom(d(2026, 12, 4), d(2027, 1, 10)), '2026-08-01');
    assert.equal(schedulesFrom(d(2026, 12, 4), d(2026, 11, 24)), '2026-08-01');
    assert.equal(schedulesFrom(d(2026, 12, 4), d(2026, 9, 10)), '2026-06-01');
});

test('맞는 점호 캐시는 10분이 지난 것만 다시 확인한다', () => {
    const now = 100 * 60_000;
    assert.equal(needsVerify(now - 9 * 60_000, now), false);
    assert.equal(needsVerify(now - 10 * 60_000, now), true);
    assert.equal(needsVerify(0, now), true);
});
