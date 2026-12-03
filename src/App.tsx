import { useState, useEffect, lazy, startTransition, Suspense, type ReactNode } from 'react';
import BottomNav from './components/BottomNav';
import { MovementSaveStatus } from './components/movement/movement.save-status.component';
import { TabSkeleton } from './components/tab-skeletons.component';
import { auth, db } from './lib/firebase';
import { onSnapshot, doc } from 'firebase/firestore';
import { onAuthStateChanged, signInAnonymously } from 'firebase/auth';
import { useRollCallSchedule } from './hooks/rollcall/rollcall.schedule.hook';
import { schedulesFrom } from './utils/freshness/data-window';
import { recentSchedules } from './utils/freshness/recent-queries';
import { DEFAULT_TAB, readSavedTab, saveTab } from './utils/active-tab';

const loadRollCallTab = () => import('./components/tabs/RollCallTab');
const loadPersonnelTab = () => import('./components/tabs/PersonnelTab');
const loadCalendarTab = () => import('./components/tabs/CalendarTab');
const loadMovementTab = () => import('./components/tabs/MovementTab');
const loadSettingsTab = () => import('./components/tabs/SettingsTab');
const loadDutyScheduler = () => import('./components/duty/DutySchedulerWorkspace');

const RollCallTab = lazy(loadRollCallTab);
const PersonnelTab = lazy(loadPersonnelTab);
const CalendarTab = lazy(loadCalendarTab);
const MovementTab = lazy(loadMovementTab);
const SettingsTab = lazy(loadSettingsTab);
const DutySchedulerWorkspace = lazy(loadDutyScheduler);

function formatDateStr(dateStr: unknown): string | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const parts = dateStr.trim().split(/[-./]/);
  if (parts.length >= 3) {
    const y = parts[0];
    const m = parts[1].padStart(2, '0');
    const d = parts[2].substring(0, 2).padStart(2, '0');
    if (y.length === 4 && m.length === 2 && d.length === 2) {
      return `${y}-${m}-${d}`;
    }
  }
  const date = new Date(dateStr);
  if (!isNaN(date.getTime())) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return null;
}

const keepIfSame = <T,>(prev: T, next: T): T => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next);

/** 탭 하나의 자리. 열기 전에는 아무것도 만들지 않고, 연 뒤에는 숨겨만 두어 다시 올 때 바로 보인다 */
function TabPanel({ tab, activeTab, opened, children }: { tab: string; activeTab: string; opened: boolean; children: ReactNode }) {
  return (
    <div className={activeTab === tab ? '' : 'hidden'}>
      {opened && <Suspense fallback={<TabSkeleton tab={tab} />}>{children}</Suspense>}
    </div>
  );
}

function App() {
  const [activeTab, setActiveTab] = useState(readSavedTab);
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set([activeTab]));
  const [showDutyScheduler, setShowDutyScheduler] = useState(() => {
    return localStorage.getItem('ncoa_show_duty_scheduler') === 'true';
  });

  useEffect(() => {
    localStorage.setItem('ncoa_show_duty_scheduler', String(showDutyScheduler));
  }, [showDutyScheduler]);

  useEffect(() => {
    saveTab(activeTab);
    setVisitedTabs(prev => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);

  /** 한 번이라도 연 탭만 화면과 구독을 만든다 (외특은 아래에서 미리 연다) */
  const isOpened = (tab: string) => tab === activeTab || visitedTabs.has(tab);
  const rollCallOpened = isOpened('rollcall');

  // RollCallTab states lifted to persist across tab switches
  const [healthNote, setHealthNote] = useState('');
  const [tomorrowNote, setTomorrowNote] = useState('');
  const [baseDate, setBaseDate] = useState(new Date());
  const [scheduleText, setScheduleText] = useState('');
  const {
    scheduleParticipants,
    customSchedules,
    addCustomSchedule,
    removeCustomSchedule,
    toggleMember
  } = useRollCallSchedule(baseDate);
  const [ktaBatches, setKtaBatches] = useState<{ batch: string, startDate: string, ktaType?: 'A' | 'B', memo?: string }[]>([]);
  const [ktaTemplate, setKtaTemplate] = useState<any>(null);
  const [blcBatches, setBlcBatches] = useState<{ batch: string, startDate: string, memo?: string }[]>([]);
  const [blcTemplate, setBlcTemplate] = useState<any>(null);
  const [holidays, setHolidays] = useState<{startDate: string, endDate: string}[]>([]);
  const [dutyHolidays, setDutyHolidays] = useState<{startDate: string, endDate: string}[]>([]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!currentUser) {
        try {
          await signInAnonymously(auth);
        } catch (error) {
          console.error('Anonymous sign-in failed', error);
        }
      }
    });

    return () => unsubscribe();
  }, []);

  // 첫 화면을 그린 뒤 브라우저 유휴 시간에 나머지 탭의 코드를 미리 받는다.
  // 데이터는 외특 탭만 미리 받고, 다른 탭은 처음 누를 때 받는다 (Firestore는 읽은 문서 수만큼 요금이 붙는다)
  useEffect(() => {
    let dutyTimer: any = null;

    const prefetchTabs = async () => {
      await loadMovementTab().catch(() => undefined);
      // transition: 뒤에서 준비하는 동안 지금 보는 탭의 조작이 끊기지 않게 한다
      startTransition(() => {
        setVisitedTabs(prev => (prev.has(DEFAULT_TAB) ? prev : new Set(prev).add(DEFAULT_TAB)));
      });

      await Promise.allSettled([
        loadRollCallTab(),
        loadPersonnelTab(),
        loadCalendarTab(),
        loadSettingsTab(),
      ]);

      // 최후순위: 핵심 탭 준비 후 여유 있게 PC 전용 당직 플래너 다운로드
      const scheduleLowestPriority = () => {
        if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
          (window as any).requestIdleCallback(() => loadDutyScheduler(), { timeout: 5000 });
        } else {
          loadDutyScheduler();
        }
      };

      dutyTimer = setTimeout(scheduleLowestPriority, 2500);
    };

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const handle = (window as any).requestIdleCallback(prefetchTabs, { timeout: 2000 });
      return () => {
        (window as any).cancelIdleCallback(handle);
        if (dutyTimer) clearTimeout(dutyTimer);
      };
    } else {
      const timer = setTimeout(prefetchTabs, 600);
      return () => {
        clearTimeout(timer);
        if (dutyTimer) clearTimeout(dutyTimer);
      };
    }
  }, []);

  // 점호 탭의 주요 일정에 쓰는 KTA, BLC, Holiday 구독. 점호 탭을 연 뒤에만 하고,
  // 일정은 외특·점호 탭과 같은 쿼리를 써서 두 번 읽지 않는다.
  const schedulesSince = schedulesFrom(new Date(), baseDate);
  useEffect(() => {
    if (!rollCallOpened) return;
    const unsubSchedules = onSnapshot(recentSchedules(schedulesSince), (snap) => {
      const kBatches: { batch: string, startDate: string, ktaType?: 'A' | 'B', memo?: string }[] = [];
      const bBatches: { batch: string, startDate: string, memo?: string }[] = [];
      const hDays: {startDate: string, endDate: string}[] = [];
      const dHolidays: {startDate: string, endDate: string}[] = [];

      snap.docs.forEach(doc => {
        const data = doc.data();
        if (data.type === 'kta' && data.memo && data.memo.startsWith('Day 0')) {
          const sDate = formatDateStr(data.startDate);
          if (data.batch && sDate) kBatches.push({ batch: data.batch, startDate: sDate, ktaType: data.ktaType });
        } else if (data.type === 'blc') {
          const sDate = formatDateStr(data.startDate);
          if (data.batch && sDate) bBatches.push({ batch: data.batch, startDate: sDate, memo: data.memo });
        } else if (data.type === 'holiday') {
          const sDate = formatDateStr(data.startDate);
          const eDate = formatDateStr(data.endDate || data.startDate);
          if (sDate && eDate) {
            if (data.holidayType === 'duty') {
              dHolidays.push({ startDate: sDate, endDate: eDate });
            } else {
              hDays.push({ startDate: sDate, endDate: eDate });
            }
          }
        }
      });
      // 당직 등 다른 일정이 바뀐 알림에는 값을 그대로 둔다 (바뀌면 아래에서 주요 일정을 다시 채워, 직접 고친 내용을 덮는다)
      setKtaBatches(prev => keepIfSame(prev, kBatches));
      setBlcBatches(prev => keepIfSame(prev, bBatches));
      setHolidays(prev => keepIfSame(prev, hDays));
      setDutyHolidays(prev => keepIfSame(prev, dHolidays));
    });

    const unsubKtaTemplate = onSnapshot(doc(db, 'settings', 'ktaTemplate'), (snap) => {
      if (snap.exists()) setKtaTemplate(snap.data());
    });

    const unsubBlcTemplate = onSnapshot(doc(db, 'settings', 'blcTemplate'), (snap) => {
      if (snap.exists()) setBlcTemplate(snap.data());
    });

    return () => {
      unsubSchedules();
      unsubKtaTemplate();
      unsubBlcTemplate();
    };
  }, [rollCallOpened, schedulesSince]);

  // 점호 탭 3번(주요일정) 자동 입력 로직 (다중 KTA/BLC 기수)
  useEffect(() => {
    let scheduleLines: string[] = [];

    // 2. KTA 일정 추가 로직 (모든 활성 기수에 대해 검사)
    if (ktaBatches.length > 0 && ktaTemplate) {
      const tomorrowCalc = new Date(baseDate);
      tomorrowCalc.setDate(tomorrowCalc.getDate() + 1);
      tomorrowCalc.setHours(0, 0, 0, 0);

      ktaBatches.forEach(b => {
        const ktaStart = new Date(b.startDate);
        ktaStart.setHours(0, 0, 0, 0);

        const diffTime = tomorrowCalc.getTime() - ktaStart.getTime();
        const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

        if (diffDays >= 0 && diffDays <= 20) {
          const dayData = ktaTemplate.schedules?.find((s: any) => s.day === diffDays);
          if (dayData && dayData.events.length > 0) {
            const batch = b.batch || '';
            const type = b.ktaType || 'A';
            const ktaEvents = dayData.events
              .map((e: string) => {
                let replaced = e.replace(/\{batch\}/g, batch);
                if (type === 'A') {
                  replaced = replaced.replace(/\{first\}/g, '1, 2').replace(/\{second\}/g, '3, 4');
                } else {
                  replaced = replaced.replace(/\{first\}/g, '3, 4').replace(/\{second\}/g, '1, 2');
                }
                return replaced;
              });
            
            scheduleLines = [...scheduleLines, ...ktaEvents];
          }
        }
      });
    }

    // 3. BLC 일정 추가 로직
    if (blcBatches.length > 0 && blcTemplate) {
      const tomorrowCalc = new Date(baseDate);
      tomorrowCalc.setDate(tomorrowCalc.getDate() + 1);
      tomorrowCalc.setHours(0, 0, 0, 0);
      const tomorrowStr = `${tomorrowCalc.getFullYear()}-${String(tomorrowCalc.getMonth() + 1).padStart(2, '0')}-${String(tomorrowCalc.getDate()).padStart(2, '0')}`;
      
      const isSunday = tomorrowCalc.getDay() === 0;
      const isHolidayDate = (dateStr: string) => holidays.some((h: any) => dateStr >= h.startDate && dateStr <= h.endDate);
      const isHoliday = isHolidayDate(tomorrowStr);

      if (!isSunday && !isHoliday) {
        blcBatches.filter(b => b.memo?.includes('Day 0')).forEach(b => {
          const blcStart = new Date(b.startDate);
          blcStart.setHours(0, 0, 0, 0);

          let dayCount: number | null = null;

          if (tomorrowCalc >= blcStart) {
            dayCount = 0;
            let current = new Date(blcStart);
            while (current < tomorrowCalc) {
              const currentStr = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}-${String(current.getDate()).padStart(2, '0')}`;
              const cIsSunday = current.getDay() === 0;
              const cIsHoliday = isHolidayDate(currentStr);
              if (!cIsSunday && !cIsHoliday) {
                dayCount++;
              }
              current.setDate(current.getDate() + 1);
            }
          } else {
            // 입교 전날 (Day -1) 체크
            const oneDayBefore = new Date(blcStart);
            oneDayBefore.setDate(oneDayBefore.getDate() - 1);
            if (tomorrowCalc.getTime() === oneDayBefore.getTime()) {
              dayCount = -1;
            }
          }

          if (dayCount !== null && dayCount >= -1 && dayCount <= 30) {
            const dayData = blcTemplate.schedules?.find((s: any) => s.day === dayCount);
            if (dayData && dayData.events && dayData.events.length > 0) {
              const batch = b.batch || '';
              const blcEvents = dayData.events
                .filter((e: string) => e.trim() !== '')
                .map((e: string) => e.replace(/\{batch\}/g, batch));
              scheduleLines = [...scheduleLines, ...blcEvents];
            }
          }
        });
      }
    }

    // 시간 순 정렬 (HHmm 형식으로 시작한다고 가정)
    const sortedSchedule = scheduleLines
      .filter(line => line.trim() !== '')
      .sort((a, b) => {
        const timeA = a.match(/^\d{4}/)?.[0] || '9999';
        const timeB = b.match(/^\d{4}/)?.[0] || '9999';
        return timeA.localeCompare(timeB);
      })
      .join('\n');

    // 강제 업데이트
    setScheduleText(sortedSchedule);
  }, [baseDate, ktaBatches, ktaTemplate, blcBatches, blcTemplate, holidays, dutyHolidays]);

  // 당직 플래너는 원래 화면 위에 띄운다. 원래 화면(점호·캘린더·외특 등)은 지우지 않고 숨겨만 두어,
  // 플래너를 닫을 때 탭들을 처음부터 다시 만들고 데이터를 다시 받는 지연이 없게 한다.
  const dutySchedulerOverlay = showDutyScheduler && (
    <Suspense fallback={
      <div className="fixed inset-0 z-50 min-h-screen flex items-center justify-center bg-slate-50">
        <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
      </div>
    }>
      <DutySchedulerWorkspace onClose={() => setShowDutyScheduler(false)} />
    </Suspense>
  );

  return (
    <>
    {dutySchedulerOverlay}
    <div className={`min-h-screen bg-gray-50 flex justify-center items-start sm:items-center relative overflow-x-hidden ${showDutyScheduler ? 'hidden' : ''}`}>
      {/* 데스크톱 전용 모바일 프레임 외곽 플로팅 위젯 카드 */}
      <div className="hidden lg:flex flex-col gap-4 fixed left-[calc(50%+240px)] top-1/2 -translate-y-1/2 p-6 bg-white rounded-xl border border-gray-100 shadow-lg max-w-xs z-10">
        <div className="w-12 h-12 bg-indigo-50 rounded-xl flex items-center justify-center text-indigo-650">
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-calendar"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg>
        </div>
        <div>
          <h3 className="text-sm font-black text-gray-900 tracking-tight flex items-center gap-1.5">
            🖥️ PC 전용 당직 플래너
          </h3>
          <p className="text-[11px] leading-relaxed text-gray-500 font-bold mt-1.5">
            더 넓은 데스크톱 화면에서 한눈에 당직 일정을 조율, 배정, 실시간 횟수 통계 조회까지 간편하게 관리하세요!
          </p>
        </div>
        <button
          onClick={() => setShowDutyScheduler(true)}
          className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs rounded-xl transition-all shadow-md shadow-indigo-100 flex items-center justify-center gap-1.5 active:scale-95"
        >
          당직표 짜기 시작
        </button>
      </div>

      <main className="w-full max-w-md min-h-screen bg-white shadow-2xl relative">
        <div className="min-h-full safe-area-top pb-12 px-4 sm:px-6 pt-4">
          <TabPanel tab="rollcall" activeTab={activeTab} opened={rollCallOpened}>
            <RollCallTab
              active={activeTab === 'rollcall'}
              healthNote={healthNote}
              setHealthNote={setHealthNote}
              tomorrowNote={tomorrowNote}
              setTomorrowNote={setTomorrowNote}
              baseDate={baseDate}
              setBaseDate={setBaseDate}
              scheduleText={scheduleText}
              setScheduleText={setScheduleText}
              scheduleParticipants={scheduleParticipants}
              customSchedules={customSchedules}
              addCustomSchedule={addCustomSchedule}
              removeCustomSchedule={removeCustomSchedule}
              toggleMember={toggleMember}
            />
          </TabPanel>
          <TabPanel tab="calendar" activeTab={activeTab} opened={isOpened('calendar')}>
            <CalendarTab baseDate={baseDate} />
          </TabPanel>
          <TabPanel tab="movement" activeTab={activeTab} opened={isOpened('movement')}>
            <MovementTab baseDate={baseDate} />
          </TabPanel>
          <TabPanel tab="personnel" activeTab={activeTab} opened={isOpened('personnel')}>
            <PersonnelTab baseDate={baseDate} />
          </TabPanel>
          <TabPanel tab="settings" activeTab={activeTab} opened={isOpened('settings')}>
            <SettingsTab />
          </TabPanel>
        </div>

        <MovementSaveStatus />
        <BottomNav activeTab={activeTab} onTabChange={setActiveTab} />
      </main>
    </div>
    </>
  );
}

export default App;
