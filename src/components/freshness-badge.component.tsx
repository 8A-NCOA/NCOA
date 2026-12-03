import { CloudOff, Loader2 } from 'lucide-react';
import type { FreshnessStatus } from '../utils/freshness/freshness';

/** 데이터가 갱신 중이거나, 최신인지 확인하지 못한 이전 데이터일 때만 보이는 표시 */
export function FreshnessBadge({ status }: { status: FreshnessStatus }) {
    if (status === 'updating') {
        return (
            <p role="status" className="flex items-center gap-1.5 text-xs font-bold text-gray-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                갱신 중
            </p>
        );
    }
    if (status === 'stale') {
        return (
            <p role="status" className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-800">
                <CloudOff className="w-4 h-4 shrink-0" />
                이전 데이터입니다. 최신인지 아직 확인하지 못했습니다.
            </p>
        );
    }
    return null;
}

/** 내용이 오기 전에 보이는 회색 틀 */
export function SkeletonLines({ widths, className = 'bg-gray-200' }: { widths: string[]; className?: string }) {
    return (
        <div role="status" aria-label="불러오는 중" className="space-y-3 animate-pulse">
            {widths.map((w, i) => <div key={i} className={`h-3.5 rounded ${className}`} style={{ width: w }} />)}
        </div>
    );
}
