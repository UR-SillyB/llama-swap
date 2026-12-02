// 界面偏好键清单（ui-redesign 附录 B）：设置 › 数据 › "重置界面偏好" clears
// exactly these localStorage keys and nothing else.
//
// The list mirrors appendix B: every key the table marks 保留, plus the
// prefix-matched families (models-dash-*, activity-*, model-detail-*,
// tailcat-activity-*, logPanel-*, panel-size-*). It never touches IndexedDB (the Playground chat history lives there) and never
// touches sessionStorage, where the chunk-reload marker (chunk-reload-at)
// lives. The obsolete sidebar-tree keys (models-menu-open, peers-menu-open,
// models-groups-collapsed) are not part of the reset: stores/sidebar.ts
// already removes them once at app start.

/** Exact localStorage keys that "重置界面偏好" removes. */
export const UI_PREF_KEYS: readonly string[] = [
  // 外观（stores/theme.ts）
  "theme-mode",
  "theme-name",
  "app-title",
  // 侧边栏（stores/sidebar.ts）
  "sidebar-open",
  "sidebar-width",
  "sidebar-recent-models",
  // 运行日志（routes/LogViewer.svelte；分栏宽度以 panel-size- 前缀覆盖）
  "logviewer-view-mode",
  // 请求活动 / 模型详情 / Tailcat 的每页条数（ActivityTable 列设置等走前缀）
  "tailcat-activity-page-size",
  // 在线测试：当前标签、各标签的模型选择，以及生成统计显示开关。
  // 对话参数、系统提示词、语音缓存等不是附录 B 的界面布局偏好，不在重置范围内。
  "playground-selected-tab",
  "playground-selected-model",
  "playground-image-model",
  "playground-speech-model",
  "playground-audio-model",
  "playground-realtime-model",
  "playground-rerank-model",
  "playground-docs-model",
  "playground-show-stats",
  // 性能监控（routes/Performance.svelte）
  "perf-window",
];

/** Key prefixes that "重置界面偏好" removes (every key starting with one). */
export const UI_PREF_PREFIXES: readonly string[] = [
  // 模型页显示偏好与分组折叠（stores/modelDisplay.ts）
  "models-dash-",
  // 请求活动页筛选、每页条数与列设置（routes/Activity.svelte + ActivityTable）
  "activity-",
  // 模型详情的请求活动标签（components/model/ModelActivityTab.svelte）
  "model-detail-",
  // Tailcat 组网请求表的列设置（routes/Tailcat.svelte + ActivityTable）
  "tailcat-activity-",
  // 日志面板字号/换行/过滤器（components/LogPanel.svelte）
  "logPanel-",
  // 运行日志页双栏拖动宽度（components/ResizablePanels.svelte）
  "panel-size-",
];

/** True when `key` is a UI preference the reset removes. */
export function isUiPrefKey(key: string): boolean {
  if (UI_PREF_KEYS.includes(key)) return true;
  return UI_PREF_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/**
 * Every key currently in `storage` that "重置界面偏好" removes, in storage
 * order. `storage` is a parameter so tests can run against a fake;
 * production passes localStorage.
 */
export function collectUiPrefKeys(storage: Storage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key !== null && isUiPrefKey(key)) keys.push(key);
  }
  return keys;
}

/**
 * Remove every UI preference key from `storage` and return the keys that were
 * removed. Never touches other entries (chunk-reload-at in sessionStorage is
 * a different storage anyway), and never touches IndexedDB.
 */
export function resetUiPrefs(storage: Storage): string[] {
  const removed = collectUiPrefKeys(storage);
  for (const key of removed) {
    try {
      storage.removeItem(key);
    } catch {
      // Storage unavailable (private mode): nothing else to do.
    }
  }
  return removed;
}
