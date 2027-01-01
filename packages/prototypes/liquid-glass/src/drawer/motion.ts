// iOS 26.5 的中档 UISheetPresentationController，进出各 500 ms。
// 50 倍慢放的顶边轨迹拟合为临界阻尼，进场 response 0.347 s，退场 0.335 s。
export const sheetTiming = { enterDuration: 500, leaveDuration: 500 };
export const sheetEasing = [0.326, 0.677, 0.114, 1] as const;
/** The spring with which that sheet turns solid near its full height, and into glass below it. */
const turn = { response: 0.344, damping: 1 };
export const sheetGlass = { in: turn, out: turn };
