// 全局状态管理（轻量级：用 reactive + module singleton）
import { reactive, computed, watch } from 'vue';
import { getToken, setToken } from '@/api';
import { STORAGE_KEYS } from '@/utils/storageKeys';

// 认证状态
export const auth = reactive({
  token: getToken(),
  user: null,
});

export const isLoggedIn = computed(() => !!auth.token);

export function setAuthToken(t) {
  auth.token = t || '';
  setToken(t || '');
}

// 会话失效广播：任意业务接口返回 401 时（见 api 封装），
// 清空内存登录态，App.vue 的 v-if 会自动切回登录页。
window.addEventListener('1pm:auth-expired', () => {
  auth.token = '';
});

// 自动刷新设置：持久化到本地（localStorage），默认开启；首页 5s、面板管理页 3s
function loadRefresh(scope, defaultInterval) {
  const { auto, interval } = STORAGE_KEYS.refresh[scope];
  const autoVal = localStorage.getItem(auto);
  const intervalVal = localStorage.getItem(interval);
  return {
    autoRefresh: autoVal === null ? true : autoVal === 'true',
    interval: intervalVal ? Number(intervalVal) : defaultInterval,
  };
}
const homeRefresh = loadRefresh('home', 5);
const dashboardRefresh = loadRefresh('dashboard', 3);

// 面板列表状态
export const panelsStore = reactive({
  list: [],
  loading: false,
  lastUpdate: null,
  // 筛选状态
  activeVersion: 'all',
  activeStatus: 'all',
  activeCategory: 'all',
  search: '',
  // 列表 UI 设置（自动刷新，持久化到本地）
  autoRefresh: homeRefresh.autoRefresh,
  interval: homeRefresh.interval,
});

// 监控详情页状态
export const monitorStore = reactive({
  id: null,
  panel: null,
  data: null,
  error: null,
  loading: false,
  lastUpdate: null,
  interval: dashboardRefresh.interval,
  autoRefresh: dashboardRefresh.autoRefresh,
  activeTab: 'home', // home | apps | containers | terminal
  // 终端相关
  terminalHosts: [],
  terminalHostsLoading: false,
  terminalLocal: null,       // { id:'local', name, addr, ... }
  terminalCommands: [],
  terminalCommandsLoading: false,
  terminalSettings: null,
  // 应用相关
  apps: [],
  appsLoading: false,
  appOps: {},
  appSearch: '',
  appState: 'all',
  upgradeApp: null,
  upgradeVersions: [],
  upgradeIndex: 0,
  upgradeLoading: false,
  // 升级选项：升级前备份 / 拉取镜像 默认勾选（V1/V2 均支持）；删除旧镜像仅 V2，默认不勾
  upgradeOpts: { backup: true, pullImage: true, deleteImage: false },
  uninstallApp: null,
  uninstallOpts: { forceDelete: false, deleteBackup: false, deleteImage: true, deleteDB: true },
  // 应用商店相关（安装应用）
  storeOpen: false,
  storeLoading: false,
  storeApps: [],
  storeTotal: 0,
  storePage: 1,
  storePageSize: 18,
  storeSearch: '',
  storeTag: 'all',        // 'all' 或分类 key
  storeTags: [],          // 分类列表 [{key,name}]
  storeTagsLoading: false,
  storeAppDetail: null,   // 当前选中的应用详情（含版本 + 安装参数）
  storeDetailLoading: false,
  storeInstalling: false,
  storeInstallForm: { version: '', name: '', params: {}, pullImage: true },
  // 容器相关
  containers: [],
  containersLoading: false,
  containerOps: {},
  containerSearch: '',
  containerState: 'all',
  containerSelected: {},
  // Docker 服务 / 镜像
  dockerStatus: null,      // { isExist, isActive }
  dockerOps: {},
  pruneOps: {},
  images: [],
  imagesLoading: false,
  imageOps: {},
  imageSelected: {},
  showImages: false,
});

// Toast 通知
export const toastStore = reactive({
  msg: '',
  type: 'info', // info | success | error
  visible: false,
  _timer: null,
});

export function toast(msg, type = 'info', duration = 3000) {
  toastStore.msg = msg;
  toastStore.type = type;
  toastStore.visible = true;
  if (toastStore._timer) clearTimeout(toastStore._timer);
  toastStore._timer = setTimeout(() => {
    toastStore.visible = false;
  }, duration);
}

// 自动刷新设置持久化到本地
const { home: homeKey, dashboard: dashboardKey } = STORAGE_KEYS.refresh;
watch(() => [panelsStore.autoRefresh, panelsStore.interval], () => {
  localStorage.setItem(homeKey.auto, String(panelsStore.autoRefresh));
  localStorage.setItem(homeKey.interval, String(panelsStore.interval));
});
watch(() => [monitorStore.autoRefresh, monitorStore.interval], () => {
  localStorage.setItem(dashboardKey.auto, String(monitorStore.autoRefresh));
  localStorage.setItem(dashboardKey.interval, String(monitorStore.interval));
});
