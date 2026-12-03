/* eslint-disable @typescript-eslint/no-explicit-any */
/** 오늘 복귀 예정 명단(dailyReturns) 계산. Firestore와 무관한 순수 함수. */

/** 시트를 고친 직후에는 구글 CSV에 아직 반영되지 않았을 수 있다 */
const SHEET_SETTLE_MS = 4000;

const toMillis = (value: any): number => (typeof value?.toMillis === "function" ? value.toMillis() : 0);

/**
 * 명단을 만들 때 쓴 시트·출타 설정의 상태. 저장된 명단의 값과 다르면 다시 만든다.
 * 시트 수정 시각은 모드별 시각(앱 저장)과 공통 시각 중 나중 것을 본다 (앱의 sheetVersionOf와 같은 규칙).
 */
export function returnListStamp(spreadsheet: any, movementSetting: any, now: number): { stamp: string; settled: boolean } {
    const mode = spreadsheet?.mode === "prod" ? "prod" : "test";
    const sheetAt = Math.max(
        toMillis(mode === "prod" ? spreadsheet?.prodUpdatedAt : spreadsheet?.testUpdatedAt),
        toMillis(spreadsheet?.updatedAt)
    );
    return {
        stamp: `${mode}_${sheetAt}_${toMillis(movementSetting?.updatedAt)}`,
        settled: now - sheetAt >= SHEET_SETTLE_MS,
    };
}

/**
 * 오늘 복귀 예정 명단.
 * @param passesFromTomorrow 내일이 첫 외박일(= 오늘 출발)인 출타 기록. 휴외연계를 허용할 때만 쓴다.
 */
export function expectedReturnees(
    events: any[],
    passesFromTomorrow: any[],
    todayStr: string,
    excludedNames: Set<string>,
    allowVacationPassLink: boolean
): { expectedVacation: string[]; expectedPass: string[] } {
    const today = events.filter((e) => e.startDate === todayStr && !excludedNames.has(e.memo));
    const unique = (list: any[]): string[] => Array.from(new Set(list.map((e) => e.memo as string)));

    // 오늘 휴가에서 복귀하면서 바로 외박을 출발하는 사람:
    // - 휴외연계 허용: 부대로 복귀하지 않으므로 명단에서 뺀다
    // - 휴외연계 미허용: 복귀했다가 다시 출발하므로 명단에 넣는다
    const leavingOnPass = new Set<string>([
        ...today.filter((e) => e.type === "pass" && e.isDepartDay).map((e) => e.memo),
        ...passesFromTomorrow.filter((m) => m.type === "pass").map((m) => m.name),
    ]);

    return {
        expectedVacation: unique(today.filter((e) => e.type === "vacation" && e.isReturnDay))
            .filter((name) => !(allowVacationPassLink && leavingOnPass.has(name))),
        // 외휴연계(외박복귀/휴가출발)는 부대로 돌아오지 않고 휴가를 떠나므로 외박 복귀자가 아니다
        expectedPass: unique(today.filter((e) => e.type === "pass" && e.isReturnDay && !e.isConsecutive)),
    };
}
