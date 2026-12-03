/**
 * 점호 계산 규칙 버전. 앱의 src/utils/rollcall/rollcall.cache.ts 와 같은 값이어야 한다 (테스트로 확인).
 * 점호 명단을 만드는 규칙(rollCall.service, sheet.util)을 고치면 두 곳을 함께 올린다.
 * 앱은 이 값이 자기 값과 같을 때만 결과를 캐시에 저장한다.
 */
export const ROLL_CALL_RULE_VERSION = 1;
