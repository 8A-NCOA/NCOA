/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * 시트 칸 읽기 규칙 (점호·복귀 보고 공통)
 * - 칸에는 그날 일어난 일을 '/'로 잇는다 (예: '외박복귀/휴가출발', '휴가복귀/외박출발', '외박복귀/외박출발').
 * - 첫 항목이 그날 아침 상태: '외박'·'외박복귀'면 외박 중, '휴가'·'휴가복귀'면 휴가 중, 출발이면 아직 부대.
 * - 마지막 항목이 그날 밤 상태: '외박'·'외박출발'이면 외박, '휴가'·'휴가출발'이면 휴가, 복귀면 부대.
 * 이웃 칸을 보고 짐작하지 않는다 (예전 표기 하나만 예외: 휴가 복귀일 다음 날이 바로 외박일인 경우).
 */
export const KIND_WORDS = {
    pass: { day: "외박", depart: "외박출발", ret: "외박복귀" },
    vacation: { day: "휴가", depart: "휴가출발", ret: "휴가복귀" },
} as const;
type Kind = keyof typeof KIND_WORDS;

/** '휴가복귀(연계)/외박출발' → ['휴가복귀', '외박출발'] */
export function cellTokens(cell: string | undefined | null): string[] {
    return (cell || "").split(/[/\s]+/).map((t) => t.replace(/\(연계\)/g, "").trim()).filter(Boolean);
}

function kindOf(token: string): Kind | null {
    if (token.startsWith("외박")) return "pass";
    if (token.startsWith("휴가")) return "vacation";
    return null;
}

/** 그날 아침·밤에 부대 밖에 있는 종류 (없으면 null) */
export function dayState(tokens: string[]): { morning: Kind | null; evening: Kind | null } {
    const first = tokens[0];
    const last = tokens[tokens.length - 1];
    const firstKind = first ? kindOf(first) : null;
    const lastKind = last ? kindOf(last) : null;
    const morning = firstKind && (first === KIND_WORDS[firstKind].day || first === KIND_WORDS[firstKind].ret) ? firstKind : null;
    const evening = lastKind && (last === KIND_WORDS[lastKind].day || last === KIND_WORDS[lastKind].depart) ? lastKind : null;
    return { morning, evening };
}

/**
 * idx 칸이 속한 kind 블록의 날짜 범위 (rowDays 인덱스). 외박은 출발일을 빼고 첫 외박일부터, 휴가는 출발일부터.
 */
function blockRange(rowDays: any[], idx: number, kind: Kind): { start: number; end: number } | null {
    const w = KIND_WORDS[kind];
    const at = (k: number) => cellTokens(rowDays[k]?.cell);
    const here = at(idx);
    if (!here.some((t) => t === w.day || t === w.depart || t === w.ret)) return null;

    // 시작
    let start = idx;
    if (here.includes(w.depart) && !here.includes(w.day) && !here.includes(w.ret)) {
        start = kind === "pass" ? idx + 1 : idx;
    } else if (!(kind === "vacation" && here.includes(w.depart))) {
        for (let k = idx - 1; k >= Math.max(0, idx - 30); k--) {
            const t = at(k);
            if (t.includes(w.depart)) { start = kind === "pass" ? k + 1 : k; break; }
            if (!t.includes(w.day)) { start = k + 1; break; }
            start = k;
        }
    }
    // 끝
    let end = Math.max(idx, start);
    if (!(here.includes(w.ret) && start <= idx)) {
        for (let k = Math.max(idx, start); k < Math.min(rowDays.length, idx + 31); k++) {
            const t = at(k);
            if (k > idx && t.includes(w.ret)) { end = k; break; }
            if (k > idx && !t.includes(w.day)) { end = k - 1; break; }
            end = k;
        }
    }
    if (start >= rowDays.length) return null;
    return { start: Math.min(start, end), end };
}

export function parseSheetEvents(prevData: any[], currData: any[], nextData: any[], todayStr: string, tomorrowStr: string): any[] {
    const allNames = new Set([
        ...prevData.map((d) => d.name),
        ...currData.map((d) => d.name),
        ...nextData.map((d) => d.name),
    ]);

    const parsed: any[] = [];

    allNames.forEach((name) => {
        const pDays = prevData.find((d) => d.name === name)?.days || [];
        const cDays = currData.find((d) => d.name === name)?.days || [];
        const nDays = nextData.find((d) => d.name === name)?.days || [];

        const uniqueMap = new Map<string, any>();
        [...pDays, ...cDays, ...nDays].forEach((day) => {
            if (!uniqueMap.has(day.dateStr) || day.cell.trim() !== "") {
                uniqueMap.set(day.dateStr, day);
            }
        });

        const rowDays = Array.from(uniqueMap.values()).sort((a, b) =>
            a.dateStr.localeCompare(b.dateStr)
        );
        if (rowDays.length === 0) return;

        [todayStr, tomorrowStr].forEach((targetDate) => {
            const idx = rowDays.findIndex((d) => d.dateStr === targetDate);
            if (idx === -1) return;
            const day = rowDays[idx];
            const tokens = cellTokens(day.cell);
            if (tokens.length === 0) return;
            const { morning, evening } = dayState(tokens);

            const label = (s: number, e: number) => {
                const a = rowDays[s]; const b = rowDays[e];
                return a.m === b.m && a.d === b.d ? `${a.m}.${a.d}` : `${a.m}.${a.d}~${b.m}.${b.d}`;
            };

            (["vacation", "pass"] as const).forEach((kind) => {
                const w = KIND_WORDS[kind];
                if (!tokens.some((t) => t === w.day || t === w.depart || t === w.ret)) return;
                const block = blockRange(rowDays, idx, kind);
                parsed.push({
                    id: `sheet-${kind}-${name}-${day.dateStr}`,
                    type: kind, memo: name,
                    startDate: day.dateStr, endDate: day.dateStr,
                    isReturnDay: tokens.includes(w.ret),
                    isDepartDay: tokens.includes(w.depart),
                    // 외휴연계: 외박 복귀일에 휴가 출발 (외박 이벤트에도 표시 — 부대로 돌아오지 않으므로 외박 복귀자가 아니다)
                    isConsecutive: tokens.includes("외박복귀") && tokens.includes("휴가출발"),
                    // 그날 아침·밤에 이 종류로 부대 밖에 있는지 (첫 항목 = 아침, 마지막 항목 = 밤)
                    morningAway: morning === kind,
                    eveningAway: evening === kind,
                    dateText: block ? label(block.start, block.end) : "",
                });
            });

            // 예전 표기: 휴가 복귀일 칸에 '외박출발'을 적지 않고, 다음 날 칸이 바로 외박일('외박'·'외박복귀')이면 복귀일에 외박 출발
            // (다음 날이 '외박출발'만이면 출발은 다음 날이다)
            const next = rowDays[idx + 1];
            const nextTokens = next ? cellTokens(next.cell) : [];
            const nextIsPassDay = nextTokens.includes("외박") || nextTokens.includes("외박복귀");
            if (tokens.includes("휴가복귀") && !tokens.some((t) => t.startsWith("외박")) && nextIsPassDay) {
                const block = blockRange(rowDays, idx + 1, "pass");
                parsed.push({
                    id: `sheet-pass-depart-${name}-${day.dateStr}`,
                    type: "pass", memo: name,
                    startDate: day.dateStr, endDate: day.dateStr,
                    isReturnDay: false,
                    isDepartDay: true,
                    isConsecutive: false,
                    morningAway: false,
                    eveningAway: true,
                    dateText: block ? label(block.start, block.end) : "",
                });
                // 그날 밤은 외박이므로 휴가 이벤트의 밤 상태는 부대가 아니라 외박
                parsed.forEach((e) => {
                    if (e.memo === name && e.startDate === day.dateStr && e.type === "vacation") e.eveningAway = false;
                });
            }
        });
    });

    return parsed;
}

/**
 * 점호 명단 (시트·캘린더 이벤트 공통 규칙). 같은 사람은 한 번만.
 * - 저녁점호(오늘 밤): eveningAway — 예) '휴가복귀/외박출발' → 외박, '외박복귀/휴가출발' → 휴가, 내일 '외박출발'은 오늘과 무관
 * - 아침점호(내일 아침): morningAway — 예) '휴가복귀/외박출발' → 휴가, '외박복귀/외박출발' → 외박
 * - 익일 출발: 내일 칸에 출발이 있고 오늘 밤 그 종류로 나가 있지 않은 사람
 */
export function rollCallLists(events: any[], todayStr: string, tomorrowStr: string) {
    const unique = (list: any[]) => {
        const seen = new Set<string>();
        return list.filter((e) => (seen.has(e.memo) ? false : (seen.add(e.memo), true)));
    };
    const on = (date: string, type: string) => events.filter((e) => e.startDate === date && e.type === type);
    const eveningPasses = unique(on(todayStr, "pass").filter((e) => e.eveningAway));
    const eveningVacations = unique(on(todayStr, "vacation").filter((e) => e.eveningAway));
    const passTonight = new Set(eveningPasses.map((e) => e.memo));
    const vacationTonight = new Set(eveningVacations.map((e) => e.memo));
    return {
        eveningVacations,
        eveningPasses,
        morningVacations: unique(on(tomorrowStr, "vacation").filter((e) => e.morningAway)),
        morningPasses: unique(on(tomorrowStr, "pass").filter((e) => e.morningAway)),
        tomorrowVacationDeparts: unique(on(tomorrowStr, "vacation").filter((e) => e.isDepartDay && !vacationTonight.has(e.memo))),
        tomorrowPassDeparts: unique(on(tomorrowStr, "pass").filter((e) => e.isDepartDay && !passTonight.has(e.memo))),
    };
}

/**
 * schedules (유급생 및 캘린더 일정) 데이터를 sheetEvents와 100% 동일한 형식의 일일 이벤트로 변환합니다.
 * - 외박: 시작일 전날(departDay) 저녁 출발 ~ 복귀일(returnDay) 저녁 복귀
 * - 휴가: 시작일 당일(departDay) 출발 ~ 복귀일(returnDay) 저녁 복귀
 */
export function parseScheduleEvents(schedules: any[], targetDates: string[]): any[] {
    const parsed: any[] = [];

    schedules.forEach((s) => {
        if (s.type !== "vacation" && s.type !== "pass") return;

        const start = s.startDate; // YYYY-MM-DD
        const end = s.endDate || s.startDate; // YYYY-MM-DD

        // dateText 생성 (예: 9.12~9.15 또는 9.12)
        const ps = start.split("-");
        const pe = end.split("-");
        const dateText = start === end
            ? `${Number(ps[1])}.${Number(ps[2])}`
            : `${Number(ps[1])}.${Number(ps[2])}~${Number(pe[1])}.${Number(pe[2])}`;

        // 외박 출발일: 시작일 전날
        // 휴가 출발일: 시작일 당일
        let departDateStr = start;
        if (s.type === "pass") {
            const d = new Date(start);
            d.setDate(d.getDate() - 1);
            departDateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        }
        const returnDateStr = end;

        targetDates.forEach((targetDate) => {
            // 해당 targetDate가 이 일정의 활동 범위에 포함되는지 확인
            // 활동 범위: [departDateStr, returnDateStr]
            if (targetDate < departDateStr || targetDate > returnDateStr) return;

            const isDepartDay = (targetDate === departDateStr);
            const isReturnDay = (targetDate === returnDateStr);
            // 아침: 출발일이 아니면 이미 나가 있다 / 밤: 복귀일이 아니면 아직 나가 있다 (당일 휴가는 출발일이자 복귀일)
            const morningAway = !isDepartDay;
            const eveningAway = !isReturnDay;

            parsed.push({
                id: `schedule-${s.type}-${s.memo}-${targetDate}`,
                type: s.type,
                memo: s.memo,
                startDate: targetDate,
                endDate: targetDate,
                isDepartDay,
                isReturnDay,
                isConsecutive: false,
                morningAway,
                eveningAway,
                dateText,
            });
        });
    });

    return parsed;
}

export function getA1Address(colIdx: number, rowIdx: number, sheetName: string = "NEW") {
    let temp = colIdx;
    let letter = "";
    while (temp >= 0) {
        letter = String.fromCharCode((temp % 26) + 65) + letter;
        temp = Math.floor(temp / 26) - 1;
    }
    return `'${sheetName}'!${letter}${rowIdx + 1}`;
}
