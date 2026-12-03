import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fingerprintDocs, settleDelay, sheetVersionOf } from '../src/utils/freshness/freshness.ts';
import { ROLL_CALL_RULE_VERSION, readLocalRollCall, rollCallStamp, writeLocalRollCall } from '../src/utils/rollcall/rollcall.cache.ts';
import { ROLL_CALL_RULE_VERSION as FUNCTIONS_RULE_VERSION } from '../functions/src/config/rollCall.config.ts';

const ts = (ms: number) => ({ toMillis: () => ms });

test('앱과 함수의 점호 규칙 버전이 같다', () => {
    assert.equal(ROLL_CALL_RULE_VERSION, FUNCTIONS_RULE_VERSION);
});

test('시트 버전: 지금 모드의 시각과 공통 시각 중 나중 것', () => {
    const data = { mode: 'prod', prodUpdatedAt: ts(200), testUpdatedAt: ts(900), updatedAt: ts(100) };
    assert.deepEqual(sheetVersionOf(data), { mode: 'prod', updatedAt: '200' });
    assert.deepEqual(sheetVersionOf({ ...data, updatedAt: ts(300) }), { mode: 'prod', updatedAt: '300' });
    assert.deepEqual(sheetVersionOf({ ...data, mode: 'test' }), { mode: 'test', updatedAt: '900' });
    assert.deepEqual(sheetVersionOf(undefined), { mode: 'test', updatedAt: '0' });
});

test('오래전에 고친 시트는 기다리지 않고, 방금 고친 시트만 4초를 채운다', () => {
    assert.equal(settleDelay('1000', 100_000), 0);
    assert.equal(settleDelay('100000', 101_000), 3000);
    // 기기 시계가 늦어도 4초를 넘지 않는다
    assert.equal(settleDelay('100000', 50_000), 4000);
});

test('지문: 순서와 무관하고 내용이 바뀌면 달라진다', () => {
    const a = { id: 'a', data: { memo: '홍길동', type: 'duty', createdAt: ts(1) } };
    const b = { id: 'b', data: { memo: '김철수', type: 'duty' } };
    const base = fingerprintDocs([a, b]);
    assert.equal(fingerprintDocs([b, { id: 'a', data: { createdAt: ts(1), type: 'duty', memo: '홍길동' } }]), base);
    assert.notEqual(fingerprintDocs([a, { id: 'b', data: { memo: '박영희', type: 'duty' } }]), base);
    assert.notEqual(fingerprintDocs([a]), base);
});

test('기기 캐시: 운영/테스트와 날짜가 섞이지 않고, 예전 형식과 오래된 캐시는 지운다', () => {
    const store: Record<string, string> = { 'rollcall_prod_2026-12-04_1': '{}', ncoa_active_tab: 'rollcall' };
    const methods = {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => { store[k] = v; },
        removeItem: (k: string) => { delete store[k]; },
    };
    (globalThis as any).localStorage = new Proxy(methods, {
        ownKeys: () => Object.keys(store),
        getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    });
    const data = { stats: {} } as any;
    const stamp = rollCallStamp({ updatedAt: '1', members: 'm', schedules: 's' });
    writeLocalRollCall('prod', '2026-11-01', { stamp, data, savedAt: 0 });
    writeLocalRollCall('prod', '2026-12-04', { stamp, data, savedAt: 30 * 24 * 3600 * 1000 });
    assert.equal(readLocalRollCall('prod', '2026-12-04')?.stamp, stamp);
    assert.equal(readLocalRollCall('test', '2026-12-04'), null);
    assert.equal(readLocalRollCall('prod', '2026-11-01'), null);
    assert.equal(store['rollcall_prod_2026-12-04_1'], undefined);
    assert.equal(store.ncoa_active_tab, 'rollcall');
});
