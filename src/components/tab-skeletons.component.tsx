import { SkeletonLines } from './freshness-badge.component';

const Block = ({ className }: { className: string }) => <div className={`bg-gray-200 rounded animate-pulse ${className}`} />;

/** 탭 제목 자리 */
const TitleSkeleton = () => (
    <div className="flex items-center justify-between py-1">
        <Block className="h-7 w-32" />
        <Block className="h-9 w-9 rounded-xl" />
    </div>
);

export function MovementCardsSkeleton() {
    return (
        <div className="space-y-3">
            {[0, 1, 2, 3].map(i => (
                <div key={i} className="p-5 bg-white border border-gray-200 rounded-3xl">
                    <SkeletonLines widths={['30%', '90%', '65%']} />
                </div>
            ))}
        </div>
    );
}

export function CalendarGridSkeleton() {
    return (
        <div role="status" aria-label="불러오는 중" className="grid grid-cols-7 gap-px mt-4 bg-gray-100 border border-gray-100 rounded-2xl overflow-hidden">
            {Array.from({ length: 35 }, (_, i) => (
                <div key={i} className="h-20 p-1.5 bg-white space-y-1.5">
                    <Block className="h-3 w-4" />
                    {i % 3 === 0 && <Block className="h-3 w-full" />}
                </div>
            ))}
        </div>
    );
}

export function PersonnelRowsSkeleton() {
    return (
        <div className="flex flex-col gap-2.5">
            {[0, 1, 2, 3, 4, 5].map(i => (
                <div key={i} className="px-5 py-4 rounded-2xl border-2 border-gray-100 bg-white">
                    <SkeletonLines widths={['25%', '45%']} />
                </div>
            ))}
        </div>
    );
}

/** 탭의 코드를 받는 동안 보이는 틀 */
export function TabSkeleton({ tab }: { tab: string }) {
    return (
        <div className="space-y-6 pb-20">
            <TitleSkeleton />
            {tab === 'movement' ? <MovementCardsSkeleton />
                : tab === 'calendar' ? <CalendarGridSkeleton />
                : tab === 'personnel' ? <PersonnelRowsSkeleton />
                : [0, 1, 2].map(i => <SkeletonLines key={i} widths={['25%', '100%', '80%']} />)}
        </div>
    );
}
