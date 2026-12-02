export interface SheetEvent {
    memo: string;
    startDate: string;
    endDate: string;
    type: string;
    isDepartDay?: boolean;
    isReturnDay?: boolean;
    isConsecutive?: boolean;
    /** 그날 아침에 이 종류(외박/휴가)로 부대 밖에 있는지 (칸의 첫 항목) */
    morningAway?: boolean;
    /** 그날 밤에 이 종류로 부대 밖에 있는지 (칸의 마지막 항목) */
    eveningAway?: boolean;
    dateText?: string;
}

export interface Stats {
    total: number;
    present: number;
    absent: number;
    dutyCount: number;
    vacationCount: number;
    passCount: number;
}

export interface EveningData {
    duties: string[];
    vacations: any[];
    passes: any[];
    recoveries: string[];
    tomorrowDuties: string[];
    tomorrowDeparts: string[];
    tomorrowPassDeparts?: string[];
}

export interface MorningData {
    duties: string[];
    recoveries: string[];
    vacations: string[];
    passes: string[];
    tomorrowStr: string;
    presentMembers: string[];
}

export interface RollCallData {
    stats: Stats;
    evening: EveningData;
    morning: MorningData;
    sheetEvents: SheetEvent[];
}
