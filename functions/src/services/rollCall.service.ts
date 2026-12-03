/* eslint-disable @typescript-eslint/no-explicit-any */
import { getAllMembers } from "../repositories/member.repository";
import { getSchedulesStartingBetween } from "../repositories/schedule.repository";
import { getSheetData } from "../repositories/sheet.repository";
import { addDaysToIsoDate } from "../utils/kta.util";
import { parseSheetEvents, parseScheduleEvents, rollCallLists } from "../utils/sheet.util";
import { getMemberDisplayName, compareMembersByHobong } from "../utils/rank.util";

export async function processRollCallData(dateStr: string, options: { excludeHoldover?: boolean } = {}) {
    const baseDate = new Date(dateStr);
    const tomorrow = new Date(baseDate);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const todayStr = dateStr;
    const tomorrowStr = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;

    const [members, schedules] = await Promise.all([
        getAllMembers(),
        // 오늘·내일에 걸치는 일정과, 모레가 휴일인지(내일이 공식 외박 출발일인지)만 필요하다
        getSchedulesStartingBetween(addDaysToIsoDate(dateStr, -31), addDaysToIsoDate(dateStr, 2)),
    ]);

    const sheetData = await getSheetData();
    const sheetEvents = parseSheetEvents(sheetData, sheetData, sheetData, todayStr, tomorrowStr);
    // schedules (유급생 등) 데이터를 sheetEvents와 100% 동일한 규격의 일일 이벤트로 변환
    const scheduleEvents = parseScheduleEvents(schedules, [todayStr, tomorrowStr]);

    // 부대원(시트)과 유급생(캘린더) 데이터를 완전 일치된 단일 이벤트 배열로 통합
    const allMovementEvents = [...sheetEvents, ...scheduleEvents];

    // 기준일(todayStr) 기준으로 전입일(joinDate)이 미래인 신병들을 백엔드 레벨에서 제외
    let activeMembers = members.filter((m) => !m.joinDate || todayStr >= m.joinDate);
    if (options.excludeHoldover) {
        activeMembers = activeMembers.filter((m) => m.role !== "holdover");
    }

    const nonRunnerMembers = activeMembers.filter((m) => m.role !== "runner");
    const totalCount = nonRunnerMembers.length;

    const todayDuties = schedules.filter((e) => e.type === "duty" && e.startDate === todayStr);
    const tomorrowDuties = schedules.filter((e) => e.type === "duty" && e.startDate === tomorrowStr);


    // 부대원과 유급생 모두 같은 규칙 (utils/sheet.util.ts rollCallLists): 저녁점호는 그날 밤 상태, 아침점호는 다음 날 아침 상태
    const lists = rollCallLists(allMovementEvents, todayStr, tomorrowStr);
    const notRunner = (e: any) => {
        const m = activeMembers.find((member) => member.name === e.memo);
        return !!m && m.role !== "runner";
    };
    const todayVacations = lists.eveningVacations.filter(notRunner);
    const todayPasses = lists.eveningPasses.filter(notRunner);

    const todayDutiesFilteredForStats = todayDuties.filter((d) => {
        const m = activeMembers.find((member) => member.name === d.memo);
        return m && m.role !== "runner";
    });

    const dutyCount = todayDutiesFilteredForStats.length;
    const vacationCount = todayVacations.length;
    const passCount = todayPasses.length;
    const offCount = dutyCount + vacationCount + passCount;
    const presentCount = totalCount - offCount;

    const tomorrowDeparts = lists.tomorrowVacationDeparts;

    const holidays = schedules.filter((s: any) => s.type === "holiday");
    const isHolidayDate = (ds: string) => {
        const d = new Date(ds + "T00:00:00");
        const day = d.getDay();
        if (day === 0 || day === 6) return true;
        return holidays.some((h: any) => {
            const s = h.startDate;
            const e = h.endDate || h.startDate;
            return ds >= s && ds <= e;
        });
    };

    const isOfficialPassDepartDate = (ds: string) => {
        if (isHolidayDate(ds)) return false;
        const nextD = new Date(ds + "T00:00:00");
        nextD.setDate(nextD.getDate() + 1);
        const nextDs = `${nextD.getFullYear()}-${String(nextD.getMonth() + 1).padStart(2, "0")}-${String(nextD.getDate()).padStart(2, "0")}`;
        return isHolidayDate(nextDs);
    };

    const isOfficialPassDepartTomorrow = isOfficialPassDepartDate(tomorrowStr);
    const tomorrowPassDeparts = isOfficialPassDepartTomorrow ? [] : lists.tomorrowPassDeparts.filter(notRunner);

    const compareMembers = (nameA: string, nameB: string, asOfDate: Date = baseDate) => {
        const mA = activeMembers.find((m) => m.name === nameA);
        const mB = activeMembers.find((m) => m.name === nameB);
        const isHoldoverA = mA?.role === "holdover" ? 1 : 0;
        const isHoldoverB = mB?.role === "holdover" ? 1 : 0;
        // 유급생은 무조건 기간병보다 아래 (holdover = 1, regular = 0)
        if (isHoldoverA !== isHoldoverB) return isHoldoverA - isHoldoverB;
        // 기간병끼리는 조기진급을 적용한 호봉순 (호봉 > 입대일 > 이름 가나다 순)
        if (mA && mB) {
            return compareMembersByHobong(mA, mB, asOfDate);
        }
        if (mA) return -1;
        if (mB) return 1;
        return nameA.localeCompare(nameB, "ko");
    };

    const getEveningDisplayName = (memoName: string) => {
        const member = activeMembers.find((m) => m.name === memoName);
        return member ? getMemberDisplayName(member, baseDate) : memoName;
    };

    const getMorningDisplayName = (memoName: string) => {
        const member = activeMembers.find((m) => m.name === memoName);
        return member ? getMemberDisplayName(member, tomorrow) : memoName;
    };

    return {
        stats: { total: totalCount, present: presentCount, absent: offCount, dutyCount, vacationCount, passCount },
        evening: {
            duties: [...todayDuties].sort((a, b) => compareMembers(a.memo, b.memo)).map((d) => getEveningDisplayName(d.memo)),
            recoveries: [...todayDuties].sort((a, b) => compareMembers(a.memo, b.memo)).map((d) => getEveningDisplayName(d.memo)),
            tomorrowDuties: [...tomorrowDuties].sort((a, b) => compareMembers(a.memo, b.memo)).map((d) => getEveningDisplayName(d.memo)),
            tomorrowDeparts: [...tomorrowDeparts].sort((a, b) => compareMembers(a.memo, b.memo)).map((e) => getEveningDisplayName(e.memo)),
            tomorrowPassDeparts: [...tomorrowPassDeparts].sort((a, b) => compareMembers(a.memo, b.memo)).map((e) => getEveningDisplayName(e.memo)),
            vacations: [...todayVacations].sort((a, b) => compareMembers(a.memo, b.memo)).map((e) => ({
                name: getEveningDisplayName(e.memo),
                dateText: e.dateText || (() => {
                    const ps = e.startDate?.split("-"); const pe = e.endDate?.split("-");
                    if (!ps || !pe) return "";
                    return `${Number(ps[1])}.${Number(ps[2])}~${Number(pe[1])}.${Number(pe[2])}`;
                })(),
            })),
            passes: [...todayPasses].sort((a, b) => compareMembers(a.memo, b.memo)).map((e) => ({
                name: getEveningDisplayName(e.memo),
                dateText: e.dateText || (() => {
                    const ps = e.startDate?.split("-"); const pe = e.endDate?.split("-");
                    if (!ps || !pe) return "";
                    return `${Number(ps[1])}.${Number(ps[2])}~${Number(pe[1])}.${Number(pe[2])}`;
                })(),
            })),
        },
        morning: {
            tomorrowStr,
            duties: [...tomorrowDuties].sort((a, b) => compareMembers(a.memo, b.memo, tomorrow)).map((d) => getMorningDisplayName(d.memo)),
            recoveries: [...todayDuties].sort((a, b) => compareMembers(a.memo, b.memo, tomorrow)).map((d) => getMorningDisplayName(d.memo)),
            vacations: lists.morningVacations
                .filter((e: any) => activeMembers.find((m) => m.name === e.memo)?.role !== "runner")
                .sort((a: any, b: any) => compareMembers(a.memo, b.memo, tomorrow))
                .map((e: any) => getMorningDisplayName(e.memo)),
            passes: lists.morningPasses
                .filter((e: any) => activeMembers.find((m) => m.name === e.memo)?.role !== "runner")
                .sort((a: any, b: any) => compareMembers(a.memo, b.memo, tomorrow))
                .map((e: any) => getMorningDisplayName(e.memo)),
            presentMembers: nonRunnerMembers
                .filter((m) => {
                    const name = m.name;
                    const isDuty = tomorrowDuties.some((d: any) => d.memo === name);
                    const isRecovery = todayDuties.some((d: any) => d.memo === name);
                    const isAway = allMovementEvents.some(
                        (e: any) => e.startDate === tomorrowStr && e.morningAway && e.memo === name
                    );
                    return !isDuty && !isRecovery && !isAway;
                })
                .sort((a, b) => compareMembers(a.name, b.name, tomorrow))
                .map((m) => getMemberDisplayName(m, tomorrow)),
        },
        sheetEvents: allMovementEvents,
    };
}
