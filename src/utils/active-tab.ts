/** 앱을 새로 열었을 때 보이는 탭 */
export const DEFAULT_TAB = 'movement';

const KEY = 'ncoa_active_tab';
const TABS = ['rollcall', 'calendar', 'movement', 'personnel', 'settings'];

/** 새로고침하면 보던 탭, 앱을 새로 열면 기본 탭 (sessionStorage는 새로고침에는 남고 앱을 닫으면 지워진다) */
export function readSavedTab(): string {
    try {
        localStorage.removeItem(KEY); // 예전에는 기기에 계속 남겼다
        const saved = sessionStorage.getItem(KEY);
        return saved && TABS.includes(saved) ? saved : DEFAULT_TAB;
    } catch {
        return DEFAULT_TAB;
    }
}

export function saveTab(tab: string) {
    try {
        sessionStorage.setItem(KEY, tab);
    } catch {
        // 저장하지 못하면 새로고침 때 기본 탭이 보인다
    }
}
