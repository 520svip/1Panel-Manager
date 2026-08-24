import crypto from 'node:crypto';

function normalizeEntry(entry) {
  if (!entry) return '';
  let e = String(entry).trim();
  if (e && !e.startsWith('/')) e = '/' + e;
  return e;
}

export function buildPanelUrl(panel) {
  return `${panel.protocol}://${panel.host}:${panel.port}${normalizeEntry(panel.entry)}`;
}

function buildApiBase(panel) {
  const v = panel.version === 'v1' ? 'v1' : 'v2';
  // API 路径不含安全入口；安全入口只用于打开面板网页
  return `${panel.protocol}://${panel.host}:${panel.port}/api/${v}`;
}

function authHeaders(panel) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const apiKey = panel.api_key ?? panel.apiKey ?? '';
  let token;
  if (panel.version === 'v1') {
    // V1: md5('1panel' + API-Key + timestamp)
    token = crypto.createHash('md5').update('1panel' + apiKey + timestamp).digest('hex');
  } else {
    // V2: HMAC-SHA256(API-Key, "1panel:" + timestamp)
    token = crypto.createHmac('sha256', apiKey).update('1panel:' + timestamp).digest('hex');
  }
  return {
    '1Panel-Token': token,
    '1Panel-Timestamp': timestamp,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

const PANEL_TIMEOUT_MS = Number(process.env.PANEL_TIMEOUT_MS) || 8000;

async function request(panel, method, path, body, timeout = PANEL_TIMEOUT_MS, extraHeaders = {}) {
  const url = buildApiBase(panel) + path;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { ...authHeaders(panel), ...extraHeaders },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    return {
      ok: false,
      networkError: true,
      code: 0,
      message: e?.name === 'TimeoutError' ? '请求超时' : (e?.message || '网络错误'),
      data: null,
    };
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* 非 JSON 响应（可能是安全入口错误页 / 网关页面 / 代理错误） */
  }
  if (!json) {
    const ct = res.headers.get('content-type') || '';
    const htmlLike = ct.includes('text/html') || ct.includes('text/plain');
    return {
      ok: false,
      code: res.status,
      data: null,
      message: htmlLike
        ? '面板返回了非 API 响应（可能是安全入口不正确，检查该面板的「安全入口」配置，可用 1pctl user-info 查看）'
        : (res.statusText || '非 JSON 响应'),
      networkError: false,
      htmlError: htmlLike,
      httpStatus: res.status,
    };
  }
  const code = json && typeof json.code !== 'undefined' ? json.code : res.status;
  return {
    ok: code === 200,
    code,
    data: json ? json.data : null,
    message: json ? json.message : res.statusText || '',
    networkError: false,
    httpStatus: res.status,
  };
}

// 在线检测 + 操作系统信息（V1/V2 均有）
export function getOsInfo(panel) {
  return request(panel, 'GET', '/dashboard/base/os');
}

// 仪表盘基础信息（主机名、CPU 型号、核心数、IP、当前占用等）
export function getBase(panel, io, net) {
  const i = encodeURIComponent(io || 'all');
  const n = encodeURIComponent(net || 'all');
  return request(panel, 'GET', `/dashboard/base/${i}/${n}`);
}

// 监控设置（获取默认网卡 / 磁盘设备名）
export function getMonitorSetting(panel) {
  return request(panel, 'GET', '/hosts/monitor/setting');
}

// 监控历史数据
export function getMonitorHistory(panel, opts) {
  return request(panel, 'POST', '/hosts/monitor/search', opts);
}

// 重启面板 / 重启系统（operation: "1panel" | "system"）
export function restart(panel, operation) {
  return request(panel, 'POST', `/dashboard/system/restart/${operation}`);
}

// 监控设置缓存（60 秒）
const settingCache = new Map();
async function getCachedMonitorSetting(panel) {
  const c = settingCache.get(panel.id);
  if (c && c.expiresAt > Date.now()) return c.setting;
  const r = await getMonitorSetting(panel);
  if (r.ok && r.data) {
    settingCache.set(panel.id, { setting: r.data, expiresAt: Date.now() + 60_000 });
    return r.data;
  }
  return null;
}

// 面板快照：在线状态 + 基础信息 + 当前占用
export async function getSnapshot(panel) {
  const os = await getOsInfo(panel);
  if (!os.ok) {
    return { os, base: null, current: null, setting: null };
  }
  const setting = await getCachedMonitorSetting(panel);
  const io = setting?.defaultIO || 'all';
  const net = setting?.defaultNetwork || 'all';
  const base = await getBase(panel, io, net);
  const baseCurrent = base.ok && base.data ? (base.data.currentInfo || null) : null;
  // V1：base.currentInfo 含 IO/网络但 CPU/内存/磁盘/负载全 0；
  //   getDashboardCurrent 已合并 scope=basic（基础信息）+ scope=ioNet（IO/网络），可完整补齐
  // V2：base.currentInfo 已包含完整数据，直接用
  let current = baseCurrent;
  if (panel.version === 'v1') {
    const baseHasBasic = baseCurrent
      && typeof baseCurrent.cpuUsedPercent === 'number'
      && (baseCurrent.memoryTotal || 0) > 0;
    if (!baseHasBasic) {
      const cur = await getDashboardCurrent(panel, io, net);
      if (cur.ok && cur.data) current = cur.data;
    }
  }
  return { os, base: base.ok ? base.data : null, current, setting };
}

// 实时监控数据：V1 POST /dashboard/current，V2 GET /dashboard/current/:io/:net
// V1 后端 scope 参数决定采集范围：
//   "basic" → CPU/内存/磁盘/负载（其他字段为 0）
//   "ioNet" → IO/网络（其他字段为 0）
// 必须分别调用两次再合并；其他 scope 值不会采集任何数据。
// 合并策略：每个字段优先取非 0/非 null 的值。
export async function getDashboardCurrent(panel, io, net) {
  if (panel.version === 'v1') {
    const body = { ioOption: io || 'all', netOption: net || 'all' };
    const [basic, ioNet] = await Promise.all([
      request(panel, 'POST', '/dashboard/current', { ...body, scope: 'basic' }),
      request(panel, 'POST', '/dashboard/current', { ...body, scope: 'ioNet' }),
    ]);
    const basicData = (basic.ok && basic.data) || {};
    const ioData = (ioNet.ok && ioNet.data) || {};
    // 合并：每个字段从 basic 和 ioNet 中优先选择"有值"的（有数据 > 0 / 数组非空 / 字符串非空）
    const pickBetter = (a, b) => {
      if (a == null) return b;
      if (b == null) return a;
      if (typeof a === 'number' && typeof b === 'number') {
        return a !== 0 ? a : b; // 优先非 0
      }
      if (Array.isArray(a) && Array.isArray(b)) {
        return a.length > 0 ? a : b;
      }
      return a || b;
    };
    const allKeys = new Set([...Object.keys(basicData), ...Object.keys(ioData)]);
    const data = {};
    for (const k of allKeys) {
      data[k] = pickBetter(basicData[k], ioData[k]);
    }
    return {
      ok: basic.ok || ioNet.ok,
      code: basic.ok ? basic.code : ioNet.code,
      data,
      message: basic.ok ? basic.message : ioNet.message,
      networkError: basic.networkError || ioNet.networkError,
      httpStatus: basic.httpStatus || ioNet.httpStatus,
    };
  }
  const i = encodeURIComponent(io || 'all');
  const n = encodeURIComponent(net || 'all');
  return request(panel, 'GET', `/dashboard/current/${i}/${n}`);
}

// 容器总数（分页 1 条取 total）
export function getContainerCount(panel) {
  return request(panel, 'POST', '/containers/search', {
    page: 1, pageSize: 1, order: 'null', orderBy: 'name', state: 'all',
  });
}

// 容器分页列表（state: all | running | paused | created | restarting | removing | exited | dead）
export function searchContainers(panel, opts = {}) {
  return request(panel, 'POST', '/containers/search', {
    page: 1, pageSize: 200, order: 'null', orderBy: 'name', state: 'all',
    ...opts,
  });
}

// 容器批量操作（operation: up | start | stop | restart | kill | pause | unpause | remove）
export function operateContainers(panel, names, operation) {
  return request(panel, 'POST', '/containers/operate', { names, operation });
}

// Docker 服务状态
// V2 返回 { isExist, isActive } 对象；V1 返回字符串（如 "Running" / "Stopped" / "NotExist"），统一归一化为对象
// 注意：V1 的 "Stopped" 表示 Docker 已安装但服务停止，必须视为 isExist:true 且 isActive:false
export async function getDockerStatus(panel) {
  const r = await request(panel, 'GET', '/containers/docker/status');
  if (r.ok && typeof r.data === 'string') {
    const s = String(r.data).toLowerCase().trim();
    // 白名单：只有明确表示"未安装/不存在"的值才判为 isExist:false
    const NOT_EXIST = new Set(['', 'notexist', 'not exist', 'none', 'error', 'unknown']);
    r.data = {
      isExist: !NOT_EXIST.has(s),
      isActive: s.includes('run') || s === 'active' || s === 'healthy' || s === 'ok' || s === 'exist:true,active:true',
    };
  }
  return r;
}

// 容器实时统计（CPU/内存），V1/V2 均支持 /containers/list/stats，返回数组
export function listContainerStats(panel) {
  return request(panel, 'GET', '/containers/list/stats');
}

// Docker 服务操作（operation: start | restart | stop）
export function operateDocker(panel, operation) {
  return request(panel, 'POST', '/containers/docker/operate', { operation });
}

// 清理 Docker（pruneType: container | image | volume | network | buildcache）
export function pruneDocker(panel, pruneType) {
  return request(panel, 'POST', '/containers/prune', { pruneType });
}

// 镜像列表
export function listImages(panel) {
  return request(panel, 'GET', '/containers/image/all');
}

// 删除镜像（names 为镜像 ID 或 仓库:标签，force 忽略镜像占用）
export function removeImages(panel, names, force = true) {
  return request(panel, 'POST', '/containers/image/remove', { names, force });
}

// 系统设置（含 systemVersion 面板版本号）
export function getSystemVersion(panel) {
  return request(panel, 'POST', '/settings/search');
}

// 已安装应用列表（应用商店）
// checkUpdate=true 时 1Panel 对比远程版本并填充 canUpdate；
// update=true 时只返回可更新的应用（官方「检查更新」用法）
export function getInstalledApps(panel, opts = {}) {
  const { checkUpdate = false, update = false } = opts || {};
  return request(panel, 'POST', '/apps/installed/search', {
    page: 1, pageSize: 200, all: true,
    ...(checkUpdate ? { checkUpdate: true } : {}),
    ...(update ? { update: true } : {}),
  });
}

// 可升级应用列表（V2 官方「检查更新」用法）
// update=true 只返回可更新的应用；sync=false 不触发远程商店同步
export function getUpdatableApps(panel) {
  return request(panel, 'POST', '/apps/installed/search', {
    page: 1, pageSize: 200, name: '', tags: [], update: true, sync: false,
  });
}

// 刷新应用商店对比（V1 检查更新前置步骤；V2 已改用 getUpdatableApps）
export function checkAppStoreUpdate(panel) {
  return request(panel, 'GET', '/apps/checkupdate');
}

// 更新远程应用商店
// V2: POST /apps/sync/remote
// V1: POST /apps/sync（V1 没有 remote/local 区分，一个接口搞定）
export function syncAppStoreRemote(panel) {
  const path = panel.version === 'v1' ? '/apps/sync' : '/apps/sync/remote';
  return request(panel, 'POST', path, { taskID: crypto.randomUUID() });
}

// 同步本地已安装应用
// V2: POST /apps/sync/local
// V1: POST /apps/installed/sync
export function syncAppStoreLocal(panel) {
  if (panel.version === 'v1') {
    return request(panel, 'POST', '/apps/installed/sync', {});
  }
  return request(panel, 'POST', '/apps/sync/local', { taskID: crypto.randomUUID() });
}

// 获取可升级版本列表（POST /apps/installed/update/versions，字段名因版本而异）
const versionKeyCache = new Map(); // panelId -> 有效的字段名及取值函数（仅 ok=true 时缓存）
const VERSION_FIELD_CANDIDATES = [
  ['installId', (id, detail) => id],
  ['appInstallId', (id, detail) => id],
  ['appInstallID', (id, detail) => id],
  ['id', (id, detail) => id],
  ['appDetailID', (id, detail) => detail || id],
  ['appDetailId', (id, detail) => detail || id],
  ['detailId', (id, detail) => detail || id],
];
export async function getAppUpdateVersions(panel, installId, appDetailID) {
  const known = versionKeyCache.get(panel.id);
  if (known) {
    const value = known.fn(installId, appDetailID);
    return request(panel, 'POST', '/apps/installed/update/versions', { [known.key]: value });
  }
  // 探测：遍历所有候选，优先返回 ok=true 的；否则返回最后一个 HTTP 200 的
  let best = null;
  for (const [key, fn] of VERSION_FIELD_CANDIDATES) {
    const value = fn(installId, appDetailID);
    const r = await request(panel, 'POST', '/apps/installed/update/versions', { [key]: value });
    if (r.ok) {
      versionKeyCache.set(panel.id, { key, fn });
      return r;
    }
    if (r.httpStatus === 404) return r; // 路径不存在，停止
    if (r.httpStatus === 200) best = r; // 字段被接受但业务返回非 200
  }
  if (best) {
    // 缓存首选字段，后续直接用（即使业务返回 400，表示无更新是正常的）
    const first = VERSION_FIELD_CANDIDATES[0];
    versionKeyCache.set(panel.id, { key: first[0], fn: first[1] });
    return best;
  }
  return request(panel, 'POST', '/apps/installed/update/versions', {});
}

// 操作已安装应用（operate: start | stop | restart | upgrade | uninstall 等）
// V1 和 V2 卸载都用 operate: "delete"，前端统一发 "uninstall"，这里做转换
export function operateInstalledApp(panel, installId, operate, extra = {}) {
  let op = operate;
  if (op === 'uninstall') op = 'delete'; // V1/V2 卸载后端都是 "delete"
  return request(panel, 'POST', '/apps/installed/op', { installId, operate: op, ...extra });
}

// 应用图标缓存（panelId:appKey -> { buf, contentType, expiresAt }），缓存 24 小时
const iconCache = new Map();
const ICON_CACHE_TTL = 24 * 3600 * 1000;

// 获取应用图标（GET /apps/icon/:appKey），返回图片二进制
export async function getAppIcon(panel, appKey) {
  const cacheKey = `${panel.id}:${appKey}`;
  const cached = iconCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ok: true, data: cached.buf, contentType: cached.contentType };
  }
  const url = buildApiBase(panel) + `/apps/icon/${encodeURIComponent(appKey)}`;
  try {
    const headers = authHeaders(panel);
    delete headers['Content-Type'];
    delete headers.Accept; // 不要强制 JSON，让 1Panel 返回图片
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(PANEL_TIMEOUT_MS),
    });
    if (!res.ok) {
      return { ok: false, httpStatus: res.status, message: `图标获取失败 (${res.status})` };
    }
    const contentType = res.headers.get('content-type') || 'application/octet-stream';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 0) {
      iconCache.set(cacheKey, { buf, contentType, expiresAt: Date.now() + ICON_CACHE_TTL });
    }
    return { ok: true, data: buf, contentType };
  } catch (e) {
    return { ok: false, networkError: true, message: e?.message || '图标请求失败' };
  }
}

// 同步应用商店
export function syncInstalledApps(panel) {
  return request(panel, 'POST', '/apps/installed/sync');
}

// 应用商店列表（POST /apps/search）
// V1/V2 字段一致：name（搜索）、tags（分类筛选）、page、pageSize 必填；
// V2 额外支持 resource（来源）、recommend、showCurrentArch、type
export function searchAppStore(panel, opts = {}) {
  const { name = '', tags = [], page = 1, pageSize = 18, ...rest } = opts || {};
  const body = { name, tags, page, pageSize };
  // V2 专用可选字段原样透传
  if (rest.resource) body.resource = rest.resource;
  if (typeof rest.recommend === 'boolean') body.recommend = rest.recommend;
  if (typeof rest.showCurrentArch === 'boolean') body.showCurrentArch = rest.showCurrentArch;
  if (rest.type) body.type = rest.type;
  return request(panel, 'POST', '/apps/search', body);
}

// 应用商店分类标签（V1/V2 均有 /apps/tags，由 buildApiBase 自动拼版本前缀）
// 1Panel 的 TagDTO 中 Key 始终有值（英文标识），Name 常为空（依赖多语言翻译）。
// 前端以 Key 作为显示名兜底，Name 有值则优先用 Name。
export async function getAppTags(panel) {
  const r = await request(panel, 'GET', '/apps/tags');
  return r.ok ? { ok: true, data: r.data ?? [] } : { ok: false, message: r.message, data: [] };
}

// 应用概览（按 key 查询，返回版本列表 versions + 基础信息）
// GET /apps/:key（V1/V2 通用，key 来自商店列表 AppItem.key）
export function getAppByKey(panel, key) {
  return request(panel, 'GET', `/apps/${encodeURIComponent(key)}`);
}

// 已安装应用服务列表（type=apps 参数选择已安装实例时使用）
// GET /apps/services/:key（V1/V2 均有）
export function getAppServices(panel, key) {
  return request(panel, 'GET', `/apps/services/${encodeURIComponent(key)}`);
}

// 数据库字符集/排序规则选项（安装涉及数据库的应用时选择 mysql/mariadb 后展示）
// POST /databases/format/options，body { name: 数据库类型如 mysql/mariadb }
export function getDatabaseFormatOptions(panel, name) {
  return request(panel, 'POST', '/databases/format/options', { name: name || 'mysql' });
}

// 应用详情（安装前获取某版本的参数 / compose 等）
// version 必填（不能为空，空会查不到记录报错）。V2 额外支持 /apps/detail/node/:appKey/:version
// type 固定传 'app'（V1/V2 官方前端安装表单均如此）。
// 注意：传 AppDTO.type（如 runtime/website）在 V1/V2 都会导致 params 为空查不到安装字段。
export function getAppDetail(panel, appId, version, type = '') {
  const v = encodeURIComponent(version || '');
  const t = encodeURIComponent('app');
  return request(panel, 'GET', `/apps/detail/${appId}/${v}/${t}`);
}

// 安装应用（POST /apps/install）
// 必填：appDetailId、name；V1/V2 字段大体一致（params 为安装表单键值对）
export function installApp(panel, payload) {
  const body = {
    appDetailId: payload.appDetailId,
    name: payload.name,
    type: payload.type || '',
    version: payload.version || '',
    appKey: payload.appKey || '',
    pullImage: payload.pullImage !== false,
    advatages: undefined, // 兼容占位（部分版本拼写）
    ...(payload.params ? { params: payload.params } : {}),
    ...(payload.dockerCompose ? { dockerCompose: payload.dockerCompose } : {}),
  };
  if (panel.version !== 'v1') {
    // V2 可选资源字段
    if (payload.taskID) body.taskID = payload.taskID;
    if (typeof payload.advanced === 'boolean') body.advanced = payload.advanced;
    if (payload.containerName) body.containerName = payload.containerName;
    if (typeof payload.allowPort === 'boolean') body.allowPort = payload.allowPort;
  }
  // 移除 undefined 键
  Object.keys(body).forEach((k) => body[k] === undefined && delete body[k]);
  return request(panel, 'POST', '/apps/install', body);
}

// ---------- 终端（主机） ----------

// 终端 WebSocket 鉴权头（仅签名，不含 Content-Type/Accept）
export function wsAuthHeaders(panel) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const apiKey = panel.api_key ?? panel.apiKey ?? '';
  let token;
  if (panel.version === 'v1') {
    // V1: md5('1panel' + API-Key + timestamp)
    token = crypto.createHash('md5').update('1panel' + apiKey + timestamp).digest('hex');
  } else {
    // V2: HMAC-SHA256(API-Key, "1panel:" + timestamp)
    token = crypto.createHmac('sha256', apiKey).update('1panel:' + timestamp).digest('hex');
  }
  return { '1Panel-Token': token, '1Panel-Timestamp': timestamp };
}

// 主机列表（V1/V2 均为 POST /hosts/search）
export function searchTerminalHosts(panel) {
  return request(panel, 'POST', '/hosts/search', { page: 1, pageSize: 200, info: '', groupID: 0 });
}

// ---------- 主机列表管理（增删改查 + 测试连接 + 分组） ----------

// 主机分页搜索（V1: SearchHostWithPage / V2: SearchPageWithGroup，字段一致）
// opts: { page, pageSize, groupID, info }
export function searchHostManage(panel, opts) {
  const body = {
    page: Number(opts?.page) || 1,
    pageSize: Number(opts?.pageSize) || 10,
    groupID: Number(opts?.groupID) || 0,
    info: opts?.info || '',
  };
  return request(panel, 'POST', '/hosts/search', body);
}

// 1Panel 的主机接口（V1 / V2 的 HostOperate：/hosts、/hosts/update、/hosts/test/byinfo）
// password / passPhrase / privateKey 均需 base64 编码后上传，否则后端无法正确校验凭据
// （会导致错误密码/密钥也“连接成功”，或正确凭据也“连接失败”）。
function encodeHostPasswords(panel, data) {
  if (!data) return data;
  const b64 = (s) => (s == null || s === '' ? '' : Buffer.from(String(s), 'utf8').toString('base64'));
  return {
    ...data,
    password: b64(data.password),
    passPhrase: b64(data.passPhrase),
    privateKey: b64(data.privateKey),
  };
}

// 测试主机连接（V1/V2 均为 POST /hosts/test/byinfo）
export function testHostConn(panel, data) {
  const f = encodeHostPasswords(panel, data || {});
  return request(panel, 'POST', '/hosts/test/byinfo', f);
}

// 创建主机（V1/V2 均为 POST /hosts，body: HostOperate）
export function createHost(panel, data) {
  const { id, ...rest } = encodeHostPasswords(panel, data || {});
  return request(panel, 'POST', '/hosts', rest);
}

// 更新主机（V1/V2 均为 POST /hosts/update，body: HostOperate，含 id）
export function updateHost(panel, data) {
  return request(panel, 'POST', '/hosts/update', encodeHostPasswords(panel, data || {}));
}

// 删除主机（V1: BatchDeleteReq { ids } / V2: OperateByIDs { ids }，字段一致）
export function deleteHosts(panel, ids) {
  return request(panel, 'POST', '/hosts/del', { ids: Array.isArray(ids) ? ids : [ids] });
}

// 主机分组搜索（V1/V2 均为 POST /groups/search，body: { type }）
export function searchHostGroups(panel) {
  return request(panel, 'POST', '/groups/search', { type: 'host' });
}

// 主机详情
// V2: POST /hosts/info { id }（含已保存凭据）
// V1: 无单独详情接口，通过列表搜索按 id 取出（V1 列表项已含 password 等凭据）
export async function getHostDetail(panel, id) {
  const hid = Number(id);
  if (panel.version === 'v1') {
    const r = await searchHostManage(panel, { page: 1, pageSize: 100, groupID: 0, info: '' });
    if (!r.ok) return r;
    const items = Array.isArray(r.data?.items) ? r.data.items : (Array.isArray(r.data) ? r.data : []);
    const found = items.find((h) => Number(h.id) === hid);
    if (!found) return { ok: false, code: 404, message: '未找到该主机' };
    return { ok: true, code: 200, data: found };
  }
  return request(panel, 'POST', '/hosts/info', { id: hid });
}

// 快速命令树
// V2: POST /core/commands/tree { type }
// V1: GET  /hosts/command/tree
export function getTerminalCommandTree(panel) {
  if (panel.version === 'v1') {
    return request(panel, 'GET', '/hosts/command/tree');
  }
  return request(panel, 'POST', '/core/commands/tree', { type: 'command' });
}

// 终端配置（字体/主题等；V1 无此接口，返回空）
export function getTerminalSettings(panel) {
  if (panel.version === 'v1') return Promise.resolve({ ok: false, data: null });
  return request(panel, 'POST', '/core/settings/terminal/search');
}

// 构建 1Panel 终端 WebSocket 地址与鉴权头
// V2：本地 /hosts/terminal/local；远程 /hosts/terminal/ssh?id=<id>
// V1：/terminals?id=<id>（本地主机也是列表中的一条，id 为其主机 ID）
export function buildTerminalWs(panel, hostKey, cols, rows) {
  const c = Math.min(500, Math.max(2, Number(cols) || 80));
  const r = Math.min(200, Math.max(2, Number(rows) || 24));
  const scheme = panel.protocol === 'https' ? 'wss' : 'ws';
  const v = panel.version === 'v1' ? 'v1' : 'v2';
  let path;
  if (panel.version === 'v1') {
    path = `/terminals?cols=${c}&rows=${r}&id=${encodeURIComponent(String(hostKey))}`;
  } else if (String(hostKey) === 'local') {
    path = `/hosts/terminal/local?cols=${c}&rows=${r}`;
  } else {
    path = `/hosts/terminal/ssh?cols=${c}&rows=${r}&id=${encodeURIComponent(String(hostKey))}`;
  }
  return {
    url: `${scheme}://${panel.host}:${panel.port}/api/${v}${path}`,
    headers: wsAuthHeaders(panel),
  };
}
