/**
 * 어느 날짜부터의 기록을 구독할지. Firestore는 읽은 문서 수만큼 요금이 붙으므로 화면에 필요한 만큼만 받는다.
 * 달 첫날로 고정해 여러 화면·기기가 같은 쿼리를 쓰게 한다 (한 기기에서 같은 쿼리는 한 번만 과금된다).
 */
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** date가 든 달에서 months달 전의 1일 */
const monthStart = (date: Date, months: number) => iso(new Date(date.getFullYear(), date.getMonth() - months, 1));

const earlier = (a: string, b: string) => (a < b ? a : b);

/**
 * 출타 기록: 지난달 1일부터. 시트는 보통 지난달 하순부터 있으므로 시트에 나오는 주의 사유가 모두 들어온다.
 * 시트가 더 앞에서 시작하면(월 정리가 멈춘 경우) 그 전달 1일부터 (그 전에 시작해 이어지는 휴가까지).
 */
export function movementsFrom(today: Date, sheetStart?: Date | null): string {
    const from = monthStart(today, 1);
    return sheetStart && iso(sheetStart) < from ? monthStart(sheetStart, 1) : from;
}

/**
 * 일정(당직·휴일·KTA·BLC): 네 달 전 1일부터. 편집 화면의 기수 버튼이 외박 출발일의 세 달 전까지 본다.
 * 더 앞의 날짜(지난 점호, 일찍 시작하는 시트)를 볼 때는 그 날짜의 세 달 전 1일까지 넓힌다.
 */
export function schedulesFrom(today: Date, viewed?: Date | null): string {
    const from = monthStart(today, 4);
    return viewed ? earlier(from, monthStart(viewed, 3)) : from;
}
