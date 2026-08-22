// 本地缓存（localStorage）键名统一管理，避免散落各处、难以维护。
// 新增本地缓存时，请在此处集中登记，业务代码统一引用，不要硬编码字符串。
export const STORAGE_KEYS = {
  refresh: {
    home: {
      auto: 'refresh.home.auto',
      interval: 'refresh.home.interval',
    },
    dashboard: {
      auto: 'refresh.dashboard.auto',
      interval: 'refresh.dashboard.interval',
    },
  },
  // 首页 UI 状态
  home: {
    showFilters: 'home.showFilters',
  },
};
