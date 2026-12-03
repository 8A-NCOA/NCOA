import { type Dispatch, type SetStateAction } from 'react';
import { Clock } from 'lucide-react';
import { cn } from '../../lib/utils';

import { useMembers } from '../../hooks/member/member.subscription.hook';
import { useRollCallSync } from '../../hooks/rollcall/rollcall.sync.hook';
import { generateEveningReportText, generateMorningReportText } from '../../utils/rollcall/rollcall.parser.util';
import { compareMembersByHobong } from '../../lib/rankUtils';

import { RollCallHeader } from '../rollcall/rollcall.header.component';
import { RollCallPreview } from '../rollcall/rollcall.preview.component';
import { RollCallMentionInput } from '../rollcall/rollcall.mention-input.component';
import { RollCallScheduleList } from '../rollcall/rollcall.schedule-list.component';

interface RollCallTabProps {
    /** 지금 보고 있는 탭인지 (안 볼 때는 점호를 계산하지 않는다) */
    active: boolean;
    healthNote: string;
    setHealthNote: Dispatch<SetStateAction<string>>;
    tomorrowNote: string;
    setTomorrowNote: Dispatch<SetStateAction<string>>;
    baseDate: Date;
    setBaseDate: Dispatch<SetStateAction<Date>>;
    scheduleText: string;
    setScheduleText: Dispatch<SetStateAction<string>>;
    
    // Props from the new hook
    scheduleParticipants: Record<string, string[]>;
    customSchedules: { name: string; participants: string[] }[];
    addCustomSchedule: (name: string) => void;
    removeCustomSchedule: (name: string) => void;
    toggleMember: (memberName: string, category: string) => void;
}

export default function RollCallTab({
    active,
    healthNote,
    setHealthNote,
    tomorrowNote,
    setTomorrowNote,
    baseDate,
    setBaseDate,
    scheduleText,
    setScheduleText,
    scheduleParticipants,
    customSchedules,
    addCustomSchedule,
    removeCustomSchedule,
    toggleMember,
}: RollCallTabProps) {
    const { rollCallData, status, handleManualRefresh } = useRollCallSync(baseDate, active);
    const { members: allMembers } = useMembers();

    // baseDate 기준으로 전입일(joinDate)이 미래인 부대원 필터링 (없는 사람 취급) 및 호봉순(짬순) 정렬
    const dateStr = `${baseDate.getFullYear()}-${String(baseDate.getMonth() + 1).padStart(2, '0')}-${String(baseDate.getDate()).padStart(2, '0')}`;
    const members = allMembers
        .filter(m => !m.joinDate || dateStr >= m.joinDate)
        .sort((a, b) => compareMembersByHobong(a, b, baseDate));

    // 점호 명단(휴가·외박·익일 외박 출발)은 서버가 시트 칸을 그대로 읽어 만든다.
    // 칸의 첫 항목이 그날 아침, 마지막 항목이 그날 밤 상태다 (예: '휴가복귀/외박출발' = 밤에 외박).
    // 여기서 이웃 칸이나 저장된 출타 기록으로 다시 짐작하지 않는다 — 내일 '외박출발'을 오늘 외박으로 잘못 넣은 원인이었다.

    const handleSortSchedules = () => {
        const sorted = scheduleText
            .split('\n')
            .filter(line => line.trim().length > 0)
            .sort((a, b) => {
                const timeA = a.trim().substring(0, 4);
                const timeB = b.trim().substring(0, 4);
                return timeA.localeCompare(timeB);
            })
            .join('\n');
        setScheduleText(sorted);
    };

    const generateReport = () => {
        return generateEveningReportText({
            rollCallData,
            baseDate,
            healthNote,
            tomorrowNote,
            scheduleText,
            members
        });
    };

    const generateMorningReport = () => {
        return generateMorningReportText({
            rollCallData,
            baseDate,
            healthNote,
            scheduleParticipants,
            customSchedules,
            members
        });
    };

    const inputBase = "w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-gray-900";
    const labelBase = "text-sm font-bold text-gray-700 mb-1.5 block ml-1";

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-20">
            <RollCallHeader 
                baseDate={baseDate} 
                setBaseDate={setBaseDate} 
                handleManualRefresh={handleManualRefresh} 
            />

            <RollCallMentionInput
                label="1. 건강 특이사항"
                value={healthNote}
                onChange={setHealthNote}
                members={members}
                asOf={baseDate}
            />

            <RollCallMentionInput
                label="2. 익일 특이사항"
                value={tomorrowNote}
                onChange={setTomorrowNote}
                members={members}
                asOf={baseDate}
            />

            <section className="space-y-4">
                <div className="flex justify-between items-center pr-1">
                    <label className={labelBase}>3. 주요 일정</label>
                    <button
                        onClick={handleSortSchedules}
                        className="text-[10px] font-black text-indigo-600 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg px-2 py-1 transition-all flex items-center gap-1"
                    >
                        <Clock className="w-3 h-3" />
                        시간순 정렬
                    </button>
                </div>
                <div className="space-y-3">
                    <textarea
                        value={scheduleText}
                        onChange={(e) => setScheduleText(e.target.value)}
                        className={cn(inputBase, "min-h-[120px] resize-y")}
                    />
                </div>
            </section>

            <RollCallScheduleList
                members={members}
                scheduleParticipants={scheduleParticipants}
                customSchedules={customSchedules}
                toggleMember={toggleMember}
                addCustomSchedule={addCustomSchedule}
                removeCustomSchedule={removeCustomSchedule}
                baseDate={baseDate}
                rollCallData={rollCallData}
                isLoading={status === 'loading'}
            />

            <RollCallPreview 
                eveningReportText={generateReport()} 
                morningReportText={generateMorningReport()} 
                status={status}
            />
        </div>
    );
}
