// 全局状态管理（轻量级：用 reactive + module singleton）
import { reactive, computed, watch } from 'vue';
import { getToken, setToken } from '@/api';
import { STORAGE_KEYS } from '@/utils/storageKeys';

// 面板页签枚举，避免散落的字符串字面量
export const TAB = {
  HOME: 'home',
  APPS: 'apps',
  CONTAINERS: 'containers',
  TERMINAL: 'terminal',
};
export const TAB_LIST = [TAB.HOME, TAB.APPS, TAB.CONTAINERS, TAB.TERMINAL];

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

// 主机表单初始值（新增/编辑共用）
export function emptyHostForm() {
  return {
    name: '',
    addr: '',
    port: 22,
    user: 'root',
    authMode: 'password',   // password | key
    password: '',
    privateKey: '',
    passPhrase: '',
    groupID: '',
    description: '',
    rememberPassword: false,
  };
}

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
  activeTab: TAB.HOME, // TAB.HOME | TAB.APPS | TAB.CONTAINERS | TAB.TERMINAL
  // 终端相关
  terminalHosts: [],
  terminalHostsLoading: false,
  terminalLocal: null,       // { id:'local', name, addr, ... }
  terminalHostKey: 'local',  // 当前选中的主机（持久化，切换标签页不丢失）
  terminalCommands: [],
  terminalCommandsLoading: false,
  terminalSettings: null,
  // 主机列表管理（终端 Tab 内的「主机管理」弹窗）
  hostManageOpen: false,       // 管理弹窗开关
  hostManageList: [],          // 主机列表
  hostManageTotal: 0,
  hostManagePage: 1,
  hostManagePageSize: 10,
  hostManageSearch: '',        // 关键词（名称/地址/用户）
  hostManageGroup: 0,          // 分组筛选，0 = 全部
  hostManageGroups: [],        // 分组下拉
  hostManageGroupsLoading: false,
  hostManageLoading: false,
  hostManageFormOpen: false,   // 新增/编辑表单弹窗
  hostManageSaving: false,
  hostManageTesting: false,
  hostManageEditId: 0,         // 0 = 新增，>0 = 编辑
  hostManageForm: emptyHostForm(),
  hostManageSelected: {},      // 列表选中态 { id: true }
  hostManageTestOk: false,     // 最近一次连接测试是否成功（成功才允许保存）
  hostManageTestMsg: '',
  hmShowPwd: false,            // 是否明文显示密码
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
