// 业务操作函数（从原 app.js 迁移）
import { api, getToken, setToken } from '@/api';
import { panelsStore, monitorStore, toast } from '@/stores';
import { emptyHostForm } from '@/stores';

// 安全 base64 解码：成功则返回解码后的明文，失败（非 base64 或解码异常）原样返回。
// 用于编辑回显时把接口返回的 base64 凭据还原为明文，避免二次编码。
function safeB64Decode(s) {
  if (typeof s !== 'string' || s === '') return s;
  try {
    const t = atob(s);
    // 简单校验：解码结果应可转为可见 UTF-8 字符串
    return decodeURIComponent(escape(t));
  } catch {
    return s;
  }
}

// 并发限流：最多同时执行 limit 个任务，避免大量机器同时刷新造成连接风暴
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

export const REFRESH_CONCURRENCY = 5; // 同时刷新最多 5 台

// 生成随机密码：默认前缀 + "_" + 6 位随机字符（1Panel random 字段约定格式）
export function randomPassword(prefix) {
  const base = prefix !== undefined && prefix !== null && prefix !== '' ? String(prefix) : 'pwd';
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) suffix += chars[Math.floor(Math.random() * chars.length)];
  return `${base}_${suffix}`;
}

export function normalizeEntry(entry) {
  if (!entry) return '';
  let e = String(entry).trim();
  if (e && !e.startsWith('/')) e = '/' + e;
  return e;
}

// 显示用：安全入口补前导 "/"（存储值不含 /，拼接地址时展示）
export function panelEntry(entry) {
  if (!entry) return '';
  const e = String(entry).trim();
  return e.startsWith('/') ? e : '/' + e;
}

export async function loadPanels() {
  panelsStore.loading = true;
  try {
    panelsStore.list = await api('/api/panels');
    await mapLimit(panelsStore.list, REFRESH_CONCURRENCY, (p) => refreshPanel(p.id, true));
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    panelsStore.loading = false;
  }
}

export async function refreshPanel(id, silent = false) {
  const p = panelsStore.list.find((x) => x.id === id);
  if (!p) return;
  if (p._refreshing) return; // 防止并发重复请求
  p._refreshing = true;
  try {
    const data = await api(`/api/panels/${id}/refresh`, { method: 'POST' });
    p._online = data.online;
    p._error = data.error;
    p._current = data.current;
    p._base = data.base;
    p._noData = !!data.noData;
    p._noDataHint = data.noDataHint || null;
    if (!silent && data.online) toast(`「${p.name}」已刷新`);
  } catch (e) {
    p._online = false;
    p._error = e.message;
    if (!silent) toast(e.message, 'error');
  } finally {
    p._refreshing = false;
  }
}

let refreshingAll = false; // 防止定时器与手动刷新重叠
export async function refreshAll(silent = false) {
  if (refreshingAll) return;
  refreshingAll = true;
  try {
    await mapLimit(panelsStore.list, REFRESH_CONCURRENCY, (p) => refreshPanel(p.id, true));
    if (!silent) toast('已刷新全部面板');
  } finally {
    refreshingAll = false;
  }
}

export function openPanel(p) {
  const url = `${p.protocol}://${p.host}:${p.port}${normalizeEntry(p.entry)}`;
  window.open(url, '_blank', 'noopener');
}

export async function restartPanel(p) {
  if (!confirm(`确定要重启面板「${p.name}」吗？`)) return;
  try {
    const r = await api(`/api/panels/${p.id}/restart`, { method: 'POST' });
    toast(r && r.message ? r.message : '重启指令已下发', 'success');
  } catch (e) {
    toast(e.message, 'error');
  }
}

export async function rebootPanel(p) {
  if (!confirm(`确定要重启「${p.name}」所在服务器系统吗？此操作会中断服务，请谨慎！`)) return;
  try {
    const r = await api(`/api/panels/${p.id}/reboot`, { method: 'POST' });
    toast(r && r.message ? r.message : '重启系统指令已下发', 'success');
  } catch (e) {
    toast(e.message, 'error');
  }
}

export async function deletePanel(p) {
  if (!confirm(`确定要删除面板「${p.name}」的配置信息吗？`)) return;
  try {
    await api(`/api/panels/${p.id}`, { method: 'DELETE' });
    panelsStore.list = panelsStore.list.filter((x) => x.id !== p.id);
    toast('已删除', 'success');
  } catch (e) {
    toast(e.message, 'error');
  }
}

// ---- 面板表单 ----
export function blankForm() {
  return {
    name: '', protocol: 'http', host: '', port: 8888, entry: '', version: 'v2', apiKey: '', remark: '', category: '',
  };
}

export async function savePanel(form, editing) {
  if (!form.name || !form.host) {
    toast('请填写名称和主机地址', 'error');
    return false;
  }
  const body = { ...form, port: Number(form.port) || 8888 };
  try {
    if (editing) {
      const updated = await api(`/api/panels/${editing.id}`, { method: 'PUT', body });
      const idx = panelsStore.list.findIndex((x) => x.id === updated.id);
      if (idx >= 0) panelsStore.list.splice(idx, 1, updated);
      toast('已保存', 'success');
    } else {
      const created = await api('/api/panels', { method: 'POST', body });
      panelsStore.list.push(created);
      toast('已添加', 'success');
    }
    refreshPanel(editing ? editing.id : panelsStore.list[panelsStore.list.length - 1].id, true);
    return true;
  } catch (e) {
    toast(e.message, 'error');
    return false;
  }
}

// ---- 设置 ----
export async function changePassword(form) {
  if (form.newPassword.length < 6) {
    toast('新密码至少 6 位', 'error');
    return false;
  }
  if (form.newPassword !== form.confirm) {
    toast('两次输入的新密码不一致', 'error');
    return false;
  }
  try {
    await api('/api/settings/password', {
      method: 'POST',
      body: { oldPassword: form.oldPassword, newPassword: form.newPassword },
    });
    toast('密码已修改', 'success');
    return true;
  } catch (e) {
    toast(e.message, 'error');
    return false;
  }
}

// ---- 登录 ----
export async function doLogin(password, onOk) {
  if (!password) return;
  try {
    const data = await api('/api/auth/login', { method: 'POST', body: { password } });
    setToken(data.token);
    onOk && onOk();
  } catch (e) {
    toast(e.message, 'error');
  }
}

export async function doLogout() {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
  setToken('');
}

// ---- 监控 ----
export function normalizeHistory(history) {
  const series = {};
  const pick = (v, keys) => {
    if (v == null) return null;
    if (typeof v === 'number') return v;
    if (typeof v === 'object') {
      for (const k of keys) { if (typeof v[k] === 'number') return v[k]; }
    }
    return null;
  };
  for (const item of history || []) {
    const p = String(item.param || '').toLowerCase();
    const dates = item.date || [];
    const values = item.value || [];
    if (p.includes('cpu')) {
      series.cpu = { dates, values: values.map((v) => pick(v, ['cpu', 'Cpu', 'cpuUsedPercent'])) };
    } else if (p.includes('memory') || p.includes('mem')) {
      series.memory = { dates, values: values.map((v) => pick(v, ['memory', 'Memory', 'memoryUsedPercent', 'mem'])) };
    } else if (p.includes('load')) {
      series.load = { dates, values: values.map((v) => pick(v, ['load1', 'Load1', 'cpuLoad1', 'CpuLoad1'])) };
    } else if (p.includes('network')) {
      series.network = {
        dates,
        up: values.map((v) => pick(v, ['up', 'Up', 'netBytesSent', 'NetBytesSent'])),
        down: values.map((v) => pick(v, ['down', 'Down', 'netBytesRecv', 'NetBytesRecv'])),
      };
    } else if (p.includes('io')) {
      series.io = {
        dates,
        read: values.map((v) => pick(v, ['read', 'Read', 'ioReadBytes', 'IOReadBytes'])),
        write: values.map((v) => pick(v, ['write', 'Write', 'ioWriteBytes', 'IOWriteBytes'])),
      };
    } else if (p === 'base') {
      // 兼容部分版本将 CPU/内存/负载合并为 base 对象数组
      series.cpu = { dates, values: values.map((v) => pick(v, ['cpu', 'Cpu'])) };
      series.memory = { dates, values: values.map((v) => pick(v, ['memory', 'Memory'])) };
      series.load = { dates, values: values.map((v) => pick(v, ['cpuLoad1', 'CpuLoad1', 'load1', 'Load1'])) };
    }
  }
  return series;
}

export async function fetchMonitor() {
  const id = monitorStore.id;
  if (!id) return;
  if (monitorStore.loading) return; // 防止上一次请求未完成时重叠发起
  monitorStore.loading = true;
  try {
    const data = await api(`/api/panels/${id}/monitor`);
    data.series = normalizeHistory(data.history);
    monitorStore.data = data;
    if (data.stats) monitorStore.stats = data.stats;
    monitorStore.lastUpdate = new Date();
    monitorStore.error = null;
  } catch (e) {
    monitorStore.data = monitorStore.data || null;
    monitorStore.error = e.message;
    toast(e.message, 'error');
  } finally {
    monitorStore.loading = false;
  }
}

// 已安装应用列表（应用商店）
export async function fetchApps() {
  const id = monitorStore.id;
  if (!id) return;
  if (monitorStore.appsLoading) return;
  monitorStore.appsLoading = true;
  try {
    const token = getToken();
    const apps = (await api(`/api/panels/${id}/apps`)) || [];
    // <img> 无法带 Authorization 头，把会话 token 拼到图标 URL 上
    monitorStore.apps = apps.map((a) => {
      if (a.iconUrl && token && !a.iconUrl.startsWith('data:')) {
        a.iconUrl += (a.iconUrl.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token);
      }
      return a;
    });
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    monitorStore.appsLoading = false;
  }
}

// 操作应用：start / stop / restart / rebuild / uninstall（uninstall 会打开弹窗）
export async function operateApp(app, operate) {
  const labels = { start: '启动', stop: '停止', restart: '重启', rebuild: '重建', uninstall: '卸载' };
  const label = labels[operate] || operate;
  if (operate === 'uninstall') {
    // 每次打开卸载弹窗都重置勾选为默认，避免上一次的选择被缓存
    monitorStore.uninstallOpts = { forceDelete: false, deleteBackup: false, deleteImage: true, deleteDB: true };
    monitorStore.uninstallApp = app;
    return;
  }
  if (!confirm(`确定要对「${app.name}」执行「${label}」操作吗？`)) return;
  const key = app.id;
  if (monitorStore.appOps[key]) return;
  monitorStore.appOps[key] = true;
  try {
    const r = await api(`/api/panels/${monitorStore.id}/apps/${app.id}/op`, {
      method: 'POST',
      body: { operate },
    });
    toast(r && r.message ? r.message : `「${label}」操作已下发`, 'success');
    // 稍等片刻再刷新列表，让状态有时间更新
    setTimeout(fetchApps, 1500);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    monitorStore.appOps[key] = false;
  }
}

// 执行卸载（从 modal 确认）
export async function doUninstall() {
  const app = monitorStore.uninstallApp;
  if (!app) return;
  const opts = monitorStore.uninstallOpts;
  const key = app.id;
  if (monitorStore.appOps[key]) return;
  monitorStore.appOps[key] = true;
  monitorStore.uninstallApp = null;
  try {
    const panel = panelsStore.list.find((x) => x.id === monitorStore.id);
    const isV2 = panel && panel.version !== 'v1';
    const extra = {
      forceDelete: !!opts.forceDelete,
      deleteBackup: !!opts.deleteBackup,
    };
    // 删除关联数据库：V1/V2 均支持（V1 的 AppInstalledOperate 含 deleteDB 字段）
    if (opts.deleteDB) extra.deleteDB = true;
    if (isV2) {
      // V2 才支持 deleteImage / taskID
      if (opts.deleteImage) extra.deleteImage = true;
      extra.taskID = crypto.randomUUID();
    }
    const r = await api(`/api/panels/${monitorStore.id}/apps/${app.id}/op`, {
      method: 'POST',
      body: { operate: 'uninstall', ...extra },
    });
    toast(r && r.message ? r.message : '卸载指令已下发', 'success');
    setTimeout(fetchApps, 1500);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    monitorStore.appOps[key] = false;
  }
}

// 同步应用商店
export async function syncApps() {
  try {
    const r = await api(`/api/panels/${monitorStore.id}/apps/sync`, { method: 'POST' });
    toast(r && r.message ? r.message : '已触发应用商店同步', 'success');
  } catch (e) {
    toast(e.message, 'error');
  }
}

// 打开升级弹窗（优先使用"检查更新"时已缓存的版本列表）
export async function openUpgrade(app) {
  monitorStore.upgradeApp = app;
  monitorStore.upgradeIndex = 0;
  // 重置为默认选项：备份 + 拉取镜像勾选，删除旧镜像不勾
  monitorStore.upgradeOpts = { backup: true, pullImage: true, deleteImage: false };
  if (app.updateVersions && app.updateVersions.length) {
    monitorStore.upgradeVersions = app.updateVersions;
    monitorStore.upgradeLoading = false;
    return;
  }
  monitorStore.upgradeVersions = [];
  monitorStore.upgradeLoading = true;
  try {
    const versions = await api(`/api/panels/${monitorStore.id}/apps/${app.id}/versions`);
    monitorStore.upgradeVersions = versions || [];
  } catch (e) {
    toast(e.message, 'error');
    monitorStore.upgradeApp = null;
  } finally {
    monitorStore.upgradeLoading = false;
  }
}

// 执行升级
export async function doUpgrade(app, version) {
  if (!confirm(`确定将「${app.name}」升级到 ${version.version} 吗？`)) return;
  const key = app.id;
  if (monitorStore.appOps[key]) return;
  monitorStore.appOps[key] = true;
  const panel = panelsStore.list.find((x) => x.id === monitorStore.id);
  const isV2 = panel && panel.version !== 'v1';
  const opts = monitorStore.upgradeOpts || {};
  try {
    const r = await api(`/api/panels/${monitorStore.id}/apps/${app.id}/op`, {
      method: 'POST',
      body: {
        operate: 'upgrade',
        detailId: version.detailId,
        version: version.version,
        dockerCompose: version.dockerCompose || '',
        // 升级前备份 / 拉取镜像：V1、V2 均支持，按勾选发送
        backup: opts.backup !== false,
        pullImage: opts.pullImage !== false,
        // 删除旧镜像：仅 V2 支持
        ...(isV2 ? { deleteImage: opts.deleteImage === true } : {}),
      },
    });
    toast(r && r.message ? r.message : '升级已下发', 'success');
    monitorStore.upgradeApp = null;
    setTimeout(fetchApps, 1500);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    monitorStore.appOps[key] = false;
  }
}

// 图标加载失败（404/网络错误）时回退为文字占位
export function iconError(app) {
  app.iconError = true;
}

// 磁盘使用率（列表卡片里）
export function diskUsedPercent(p) {
  const disks = p._current?.diskData;
  if (!disks || !disks.length) return null;
  const used = disks.reduce((s, d) => s + (Number(d.used) || 0), 0);
  const total = disks.reduce((s, d) => s + (Number(d.total) || 0), 0);
  if (!total) return null;
  return (used / total) * 100;
}

// ---- 应用商店（安装应用） ----

// 打开应用商店：初始化分类 + 拉第一页
export async function openAppStore() {
  monitorStore.storeOpen = true;
  monitorStore.storePage = 1;
  monitorStore.storeSearch = '';
  monitorStore.storeTag = 'all';
  monitorStore.storeApps = [];
  await loadStoreTags();
  await searchStoreApps(true);
}

// 加载分类标签（V1/V2 均走 /apps/tags，由 panelApi 自动拼版本前缀）
export async function loadStoreTags() {
  const id = monitorStore.id;
  if (!id) return;
  monitorStore.storeTagsLoading = true;
  try {
    const r = await api(`/api/panels/${id}/apps/tags`);
    if (Array.isArray(r)) {
      const tags = r
        .map((t) => {
          // 兼容多种真实返回：字符串数组 / {key,name} / {id,key,name}
          if (typeof t === 'string') return { key: t, name: t };
          const key = String(t.key ?? t.id ?? t.name ?? '');
          // Key 始终有值（英文标识）；Name 有中文翻译则优先显示
          const name = String(t.name || key);
          return { key, name: name || key };
        })
        .filter((t) => t.key);
      monitorStore.storeTags = tags;
    } else {
      monitorStore.storeTags = [];
    }
  } catch {
    monitorStore.storeTags = [];
  } finally {
    monitorStore.storeTagsLoading = false;
  }
}

// 搜索应用商店（支持关键词 + 分类 + 分页；V1 自动从结果聚合分类）
export async function searchStoreApps(reset = false) {
  const id = monitorStore.id;
  if (!id) return;
  if (reset) monitorStore.storePage = 1;
  monitorStore.storeLoading = true;
  try {
    const token = getToken();
    const r = await api(`/api/panels/${id}/apps/store/search`, {
      method: 'POST',
      body: {
        name: monitorStore.storeSearch,
        tags: monitorStore.storeTag === 'all' ? [] : [monitorStore.storeTag],
        page: monitorStore.storePage,
        pageSize: monitorStore.storePageSize,
      },
    });
    const list = (r?.items ?? r ?? []).map((a) => {
      const iconRaw = a.icon;
      let iconUrl = '';
      if (iconRaw && typeof iconRaw === 'string' && iconRaw.length) {
        iconUrl = iconRaw.startsWith('data:') ? iconRaw : `data:image/png;base64,${iconRaw}`;
      }
      if (!iconUrl && a.key) {
        iconUrl = `/api/panels/${id}/apps/${encodeURIComponent(a.key)}/icon`;
        if (token) iconUrl += `?token=${encodeURIComponent(token)}`;
      }
      return { ...a, iconUrl, installed: !!a.installed };
    });
    monitorStore.storeApps = list;
    monitorStore.storeTotal = Number(r?.total ?? list.length);
    // V1 无独立 tags 接口，从本页结果聚合分类
    if (monitorStore.storeTags.length === 0) {
      const agg = new Map();
      for (const a of list) {
        const tags = Array.isArray(a.tags) ? a.tags : [];
        for (const t of tags) {
          if (typeof t === 'string') agg.set(t, t);
          else if (t && t.key) agg.set(String(t.key), String(t.name ?? t.key));
        }
      }
      if (agg.size) {
        monitorStore.storeTags = [...agg].map(([key, name]) => ({ key, name }));
      }
    }
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    monitorStore.storeLoading = false;
  }
}

// 翻页
export async function storeChangePage(page) {
  monitorStore.storePage = page;
  await searchStoreApps();
}

// 切换分类 / 搜索时重置到第一页
export async function storeApplyFilter() {
  await searchStoreApps(true);
}

// 打开安装弹窗：先用 key 拉版本列表，再拉首个版本的详情（参数 / compose）
export async function openStoreInstall(app) {
  const id = monitorStore.id;
  if (!id) return;
  monitorStore.storeAppDetail = app;
  monitorStore.storeDetailLoading = true;
  monitorStore.storeInstallForm = {
    version: '',
    name: app.name,
    params: {},
    pullImage: true,
  };
  try {
    // 第一步：按 key 获取应用主体（/apps/:key），拿到面板真实 appId、type、versions
    const info = await api(`/api/panels/${id}/apps/store/${encodeURIComponent(app.key || app.id)}/info`);
    const appId = info?.id ?? app.id;                 // 面板真实 appId（detail 要用）
    const appType = info?.type ?? app.type ?? '';      // 面板 appType（detail 要用）
    const versions = Array.isArray(info?.versions) ? info.versions : (app.versions || []);
    const firstVersion = versions[0] || '';
    if (!firstVersion) {
      throw new Error('该应用无可安装版本');
    }
    // 第二步：拉该版本的详情（参数、compose 等），version 必填
    // /apps/detail/:appId/:version/:type，其中 appId/type 均来自第一步的 AppDTO
    const detail = await api(`/api/panels/${id}/apps/store/${appId}/detail?version=${encodeURIComponent(firstVersion)}&type=${encodeURIComponent(appType)}`);
    // V2 的 params 是对象 { formFields: [...] }；V1 的 params 直接是数组 AppParam[]
    const rawParams = detail?.params;
    const rawList = Array.isArray(rawParams)
      ? rawParams
      : (rawParams && Array.isArray(rawParams.formFields) ? rawParams.formFields : []);
    // 归一化字段名：V2 用 envKey/default/labelZh，V1 用 key/value/label
    // 注意：key 必须是 envKey（面板按 envKey 识别安装参数），不能改用 labelZh，否则安装会失败
    // label（显示名）统一用 labelZh；select 保留 values/multiple 供前端渲染选项
    const paramsSchema = rawList.map((p) => ({
      key: p.envKey ?? p.key,
      label: p.labelZh || p.labelEn || p.label || p.envKey || p.key,
      value: p.default !== undefined ? p.default : p.value,
      type: p.type || 'text',
      required: !!p.required,
      multiple: !!p.multiple,
      values: p.values,
      // 密码字段是否支持随机生成（random: true）
      random: !!p.random,
      // apps 类型带关联子参数（service 类型，如 PANEL_DB_HOST 选择已安装实例）
      child: p.child,
    }));
    // 预填每个安装参数的默认值（多选 select 的默认值为数组；random 密码字段生成随机值）
    const params = {};
    for (const p of paramsSchema) {
      if (!p || p.key == null) continue;
      if (p.multiple) {
        if (Array.isArray(p.value)) params[p.key] = [...p.value];
        else if (p.value != null && p.value !== '') params[p.key] = [String(p.value)];
        else params[p.key] = [];
      } else if (p.random && p.type === 'password') {
        // random 密码：默认值 + 6 位随机字符（1Panel 面板约定格式）
        params[p.key] = randomPassword(p.value);
      } else if (p.value !== undefined && p.value !== '') {
        params[p.key] = p.value;
      }
      // apps 子参数也预填默认值
      if (p.child?.envKey && p.child.default !== undefined && p.child.default !== '') {
        params[p.child.envKey] = p.child.default;
      }
    }
    monitorStore.storeInstallForm = {
      version: firstVersion,
      name: app.name,
      params,
      pullImage: true,
    };
    monitorStore.storeAppDetail = {
      ...app,
      appId,                 // 面板真实 appId（安装时传给后端）
      appType,               // 面板 appType
      appDetailId: detail?.id, // 安装详情 id（提交安装用）
      detail: detail || {},
      versions,
      paramsSchema,
    };
  } catch (e) {
    toast(e.message, 'error');
    monitorStore.storeAppDetail = { ...app, detail: {}, versions: app.versions || [], paramsSchema: [] };
  } finally {
    monitorStore.storeDetailLoading = false;
  }
}

// 切换版本：重新拉该版本的详情（参数、compose 等），更新字段
export async function storeChangeVersion() {
  const id = monitorStore.id;
  const app = monitorStore.storeAppDetail;
  if (!id || !app) return;
  const version = monitorStore.storeInstallForm.version;
  if (!version) return;
  const appId = app.appId ?? app.id;
  const appType = app.appType || app.type || '';
  monitorStore.storeDetailLoading = true;
  try {
    const detail = await api(`/api/panels/${id}/apps/store/${appId}/detail?version=${encodeURIComponent(version)}&type=${encodeURIComponent(appType)}`);
    const rawParams = detail?.params;
    const rawList = Array.isArray(rawParams)
      ? rawParams
      : (rawParams && Array.isArray(rawParams.formFields) ? rawParams.formFields : []);
    const paramsSchema = rawList.map((p) => ({
      key: p.envKey ?? p.key,
      label: p.labelZh || p.labelEn || p.label || p.envKey || p.key,
      value: p.default !== undefined ? p.default : p.value,
      type: p.type || 'text',
      required: !!p.required,
      multiple: !!p.multiple,
      values: p.values,
      random: !!p.random,
      child: p.child,
    }));
    // 预填默认值（保留已填写的值，仅对未填写的字段补默认；多选补默认数组；random 密码生成随机值）
    const params = { ...monitorStore.storeInstallForm.params };
    for (const p of paramsSchema) {
      if (!p || p.key == null || params[p.key] !== undefined) continue;
      if (p.multiple) {
        if (Array.isArray(p.value)) params[p.key] = [...p.value];
        else if (p.value != null && p.value !== '') params[p.key] = [String(p.value)];
        else params[p.key] = [];
      } else if (p.random && p.type === 'password') {
        params[p.key] = randomPassword(p.value);
      } else if (p.value !== undefined && p.value !== '') {
        params[p.key] = p.value;
      }
      if (p.child?.envKey && params[p.child.envKey] === undefined && p.child.default !== undefined && p.child.default !== '') {
        params[p.child.envKey] = p.child.default;
      }
    }
    monitorStore.storeInstallForm = {
      ...monitorStore.storeInstallForm,
      version,
      params,
    };
    monitorStore.storeAppDetail = {
      ...app,
      appDetailId: detail?.id,
      detail: detail || {},
      paramsSchema,
    };
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    monitorStore.storeDetailLoading = false;
  }
}

// 提交安装
export async function submitStoreInstall() {
  const id = monitorStore.id;
  const app = monitorStore.storeAppDetail;
  if (!id || !app) return;
  if (!monitorStore.storeInstallForm.name?.trim()) {
    toast('请填写应用名称', 'error');
    return;
  }
  // 应用名用作 compose 服务名，不能含中文/空格/大写，否则面板安装会失败（InstallErr）
  const name = monitorStore.storeInstallForm.name.trim();
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(name)) {
    toast('应用名称仅支持小写字母、数字、中划线、下划线，且以字母或数字开头（作为容器/服务名）', 'error');
    return;
  }
  // 必填参数校验（含 apps 关联的 service 子参数）
  const schema = app.paramsSchema || [];
  for (const p of schema) {
    if (p.required) {
      const v = monitorStore.storeInstallForm.params[p.key];
      if (v === undefined || v === null || String(v).trim() === '') {
        toast(`请填写必填参数：${p.label || p.key}`, 'error');
        return;
      }
    }
    // apps 类型的 child（service 子参数）必填校验
    const children = Array.isArray(p.child) ? p.child : (p.child ? [p.child] : []);
    for (const sub of children) {
      if (sub && sub.required) {
        const sv = monitorStore.storeInstallForm.params[sub.envKey];
        if (sv === undefined || sv === null || String(sv).trim() === '') {
          toast(`请选择必填的${sub.labelZh || sub.labelEn || sub.label || sub.envKey}`, 'error');
          return;
        }
      }
    }
  }
  monitorStore.storeInstalling = true;
  try {
    const r = await api(`/api/panels/${id}/apps/store/install`, {
      method: 'POST',
      body: {
        appDetailId: app.appDetailId ?? app.id,
        name: monitorStore.storeInstallForm.name.trim(),
        version: monitorStore.storeInstallForm.version,
        type: app.appType || app.type || '',
        appKey: app.key || '',
        pullImage: monitorStore.storeInstallForm.pullImage,
        params: monitorStore.storeInstallForm.params,
      },
    });
    toast(r?.message || '安装已下发', 'success');
    monitorStore.storeAppDetail = null;
    // 刷新已安装列表 & 关闭商店
    setTimeout(fetchApps, 1500);
    monitorStore.storeOpen = false;
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    monitorStore.storeInstalling = false;
  }
}

// ---- 终端（主机） ----

// 主机列表（本地主机 + 已添加的远程主机）
export async function fetchTerminalHosts() {
  const id = monitorStore.id;
  if (!id) return;
  if (monitorStore.terminalHostsLoading) return;
  monitorStore.terminalHostsLoading = true;
  try {
    const data = await api(`/api/panels/${id}/terminal/hosts`);
    monitorStore.terminalLocal = data?.local || null;
    monitorStore.terminalHosts = data?.hosts || [];
    // 确保当前选中的主机 key 合法：若不在可选范围（本地 + 远程列表）内，则回退到本地主机，
    // 避免切换标签页后下拉框因找不到匹配项而显示为空。
    const l = monitorStore.terminalLocal;
    const localKey = l && l.id != null ? String(l.id) : 'local';
    const allowed = new Set([localKey, ...monitorStore.terminalHosts.map((h) => String(h.id))]);
    if (!allowed.has(monitorStore.terminalHostKey)) {
      monitorStore.terminalHostKey = localKey;
    }
  } catch (e) {
    toast(e.message, 'error');
    monitorStore.terminalLocal = null;
    monitorStore.terminalHosts = [];
  } finally {
    monitorStore.terminalHostsLoading = false;
  }
}

// 快速命令树
export async function fetchTerminalCommands() {
  const id = monitorStore.id;
  if (!id) return;
  if (monitorStore.terminalCommandsLoading) return;
  monitorStore.terminalCommandsLoading = true;
  try {
    const data = await api(`/api/panels/${id}/terminal/commands`);
    monitorStore.terminalCommands = Array.isArray(data) ? data : (data?.items || data || []);
  } catch {
    monitorStore.terminalCommands = [];
  } finally {
    monitorStore.terminalCommandsLoading = false;
  }
}

// 终端配置（V2 字体 / 主题）
export async function fetchTerminalSettings() {
  const id = monitorStore.id;
  if (!id) return;
  try {
    const data = await api(`/api/panels/${id}/terminal/settings`);
    monitorStore.terminalSettings = data || null;
  } catch {
    monitorStore.terminalSettings = null;
  }
}

// ---- 主机列表管理（终端 Tab 内的主机增删改查） ----

// 打开主机管理弹窗：加载分组 + 第一页列表
export async function openHostManage() {
  monitorStore.hostManageOpen = true;
  monitorStore.hostManagePage = 1;
  monitorStore.hostManageSearch = '';
  monitorStore.hostManageGroup = 0;
  monitorStore.hostManageSelected = {};
  await Promise.all([fetchHostManageGroups(), fetchHostManageList()]);
}

export function closeHostManage() {
  monitorStore.hostManageOpen = false;
}

// 分组下拉
export async function fetchHostManageGroups() {
  const id = monitorStore.id;
  if (!id) return;
  monitorStore.hostManageGroupsLoading = true;
  try {
    const data = await api(`/api/panels/${id}/terminal/hosts/groups`);
    monitorStore.hostManageGroups = data?.items || data || [];
  } catch {
    monitorStore.hostManageGroups = [];
  } finally {
    monitorStore.hostManageGroupsLoading = false;
  }
}

// 分页列表（带关键词 + 分组筛选）
export async function fetchHostManageList() {
  const id = monitorStore.id;
  if (!id) return;
  if (monitorStore.hostManageLoading) return;
  monitorStore.hostManageLoading = true;
  try {
    const q = new URLSearchParams({
      page: String(monitorStore.hostManagePage),
      pageSize: String(monitorStore.hostManagePageSize),
      groupID: String(monitorStore.hostManageGroup || 0),
      info: monitorStore.hostManageSearch || '',
    });
    const data = await api(`/api/panels/${id}/terminal/hosts/manage?${q.toString()}`);
    monitorStore.hostManageList = data?.items || [];
    monitorStore.hostManageTotal = data?.total || 0;
  } catch (e) {
    toast(e.message, 'error');
    monitorStore.hostManageList = [];
    monitorStore.hostManageTotal = 0;
  } finally {
    monitorStore.hostManageLoading = false;
  }
}

export function hostManageSearchReset() {
  monitorStore.hostManagePage = 1;
  fetchHostManageList();
}

// 打开新增表单
export function openHostForm() {
  monitorStore.hostManageEditId = 0;
  monitorStore.hostManageForm = emptyHostForm();
  // 默认选中接口返回的第一个分组，且分组必填
  const groups = monitorStore.hostManageGroups || [];
  if (groups.length > 0) {
    monitorStore.hostManageForm.groupID = groups[0].id;
  }
  monitorStore.hostManageTestOk = false;
  monitorStore.hostManageTestMsg = '';
  monitorStore.hostManageFormOpen = true;
}

// 打开编辑表单（先从面板拉取详情以回显已保存的凭据）
export async function openHostEditForm(row) {
  if (!row) return;
  const id = monitorStore.id;
  const hid = Number(row.id) || 0;
  monitorStore.hostManageEditId = hid;
  monitorStore.hostManageFormOpen = true;
  monitorStore.hostManageTestOk = false;
  monitorStore.hostManageTestMsg = '';
  // 先用列表行数据填充，避免详情接口慢时白屏
  monitorStore.hostManageForm = {
    name: row.name || '',
    addr: row.addr || '',
    port: row.port || 22,
    user: row.user || 'root',
    authMode: row.authMode || 'password',
    password: '',
    privateKey: '',
    passPhrase: '',
    groupID: Number(row.groupID) || 0,
    description: row.description || '',
    rememberPassword: !!row.rememberPassword,
  };
  if (!id || !hid) return;
  try {
    const detail = await api(`/api/panels/${id}/terminal/hosts/manage/${hid}`);
    const d = detail || {};
    // 接口返回的 privateKey/password 是 base64，回填表单时需解码为原始明文，
    // 这样重新保存时 encodeHostPasswords 会再次正确 base64 编码（避免双重编码）。
    monitorStore.hostManageForm = {
      name: d.name || row.name || '',
      addr: d.addr || row.addr || '',
      port: d.port || row.port || 22,
      user: d.user || row.user || 'root',
      authMode: d.authMode || row.authMode || 'password',
      password: safeB64Decode(d.password) || '',
      privateKey: safeB64Decode(d.privateKey) || '',
      passPhrase: '',
      groupID: Number(d.groupID || row.groupID) || 0,
      description: d.description || row.description || '',
      rememberPassword: !!d.rememberPassword,
    };
  } catch {
    // 详情获取失败（如 V1 面板不支持）时，保留列表行数据，密码留空由用户按需填写
  }
}

// 保存（新增 / 编辑）—— 必须先通过连接测试
export async function saveHostManage() {
  const id = monitorStore.id;
  if (!id) return;
  const f = monitorStore.hostManageForm;
  if (!f.name || !f.addr || !f.port || !f.user) {
    toast('请填写名称、地址、端口、用户名', 'error');
    return;
  }
  if (!f.groupID) {
    toast('请选择分组', 'error');
    return;
  }
  if (f.authMode === 'password' && !f.password && monitorStore.hostManageEditId === 0) {
    toast('请填写登录密码', 'error');
    return;
  }
  if (f.authMode === 'key' && !f.privateKey && monitorStore.hostManageEditId === 0) {
    toast('请填写私钥', 'error');
    return;
  }
  if (!monitorStore.hostManageTestOk) {
    toast('请先点击「测试连接」并通过后再保存', 'error');
    return;
  }
  monitorStore.hostManageSaving = true;
  try {
    // 编辑模式下，若凭据字段为空则不上传（避免误清空已保存的凭据）
    const payload = {
      name: f.name,
      addr: f.addr,
      port: Number(f.port) || 22,
      user: f.user,
      authMode: f.authMode,
      passPhrase: f.passPhrase || '',
      groupID: Number(f.groupID) || 0,
      description: f.description || '',
      rememberPassword: !!f.rememberPassword,
    };
    if (f.authMode === 'password') {
      if (f.password) payload.password = f.password;
    } else if (f.privateKey) {
      payload.privateKey = f.privateKey;
    }
    if (monitorStore.hostManageEditId > 0) {
      await api(`/api/panels/${id}/terminal/hosts/manage/${monitorStore.hostManageEditId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      toast('更新成功', 'success');
    } else {
      await api(`/api/panels/${id}/terminal/hosts/manage`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      toast('添加成功', 'success');
    }
    monitorStore.hostManageFormOpen = false;
    await fetchHostManageList();
    fetchTerminalHosts(); // 同步刷新终端下拉
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    monitorStore.hostManageSaving = false;
  }
}

// 删除选中主机
export async function deleteHostManage() {
  const id = monitorStore.id;
  if (!id) return;
  const ids = Object.keys(monitorStore.hostManageSelected)
    .filter((k) => monitorStore.hostManageSelected[k])
    .map(Number);
  if (!ids.length) {
    toast('请选择要删除的主机', 'error');
    return;
  }
  if (!confirm(`确定删除选中的 ${ids.length} 台主机？`)) return;
  try {
    await api(`/api/panels/${id}/terminal/hosts/manage`, {
      method: 'DELETE',
      body: JSON.stringify({ ids }),
    });
    toast('删除成功', 'success');
    monitorStore.hostManageSelected = {};
    await fetchHostManageList();
    fetchTerminalHosts();
  } catch (e) {
    toast(e.message, 'error');
  }
}

// 测试连接（基于表单当前内容，不落库）
export async function testHostManageConn() {
  const id = monitorStore.id;
  if (!id) return;
  const f = monitorStore.hostManageForm;
  if (!f.addr || !f.port || !f.user) {
    toast('请填写地址、端口、用户名', 'error');
    return;
  }
  if (f.authMode === 'password' && !f.password) {
    toast('请填写登录密码', 'error');
    return;
  }
  if (f.authMode === 'key' && !f.privateKey) {
    toast('请填写私钥', 'error');
    return;
  }
  monitorStore.hostManageTesting = true;
  monitorStore.hostManageTestOk = false;
  monitorStore.hostManageTestMsg = '';
  try {
    // api() 仅在后端返回 HTTP 200 时 resolve（否则抛错）；
    // 后端已把 1Panel 的真实成败映射为 HTTP 状态，故此处 resolve 即代表连接成功。
    await api(`/api/panels/${id}/terminal/hosts/test`, {
      method: 'POST',
      body: JSON.stringify({
        name: f.name,
        addr: f.addr,
        port: Number(f.port) || 22,
        user: f.user,
        authMode: f.authMode,
        password: f.password || '',
        privateKey: f.privateKey || '',
        passPhrase: f.passPhrase || '',
        groupID: Number(f.groupID) || 0,
        description: f.description || '',
        rememberPassword: !!f.rememberPassword,
      }),
    });
    monitorStore.hostManageTestOk = true;
    monitorStore.hostManageTestMsg = '连接成功';
    toast('连接测试成功', 'success');
  } catch (e) {
    monitorStore.hostManageTestOk = false;
    monitorStore.hostManageTestMsg = e.message || '连接失败';
    toast('连接测试失败：' + (e.message || '未知错误'), 'error');
  } finally {
    monitorStore.hostManageTesting = false;
  }
}

// ---- 容器 ----
// 容器列表（全量拉取，状态与名称由前端过滤）
export async function fetchContainers() {
  const id = monitorStore.id;
  if (!id) return;
  if (monitorStore.containersLoading) return;
  monitorStore.containersLoading = true;
  try {
    const data = await api(`/api/panels/${id}/containers`);
    monitorStore.containers = Array.isArray(data) ? data : (data?.items || []);
    // 拉取实时统计（CPU/内存）并按 containerID 合并到容器项
    await fetchContainerStats();
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    monitorStore.containersLoading = false;
  }
}

// 容器实时统计：V2 列表接口不返回 CPU/内存，需单独请求 /containers/list/stats 后合并
export async function fetchContainerStats() {
  const id = monitorStore.id;
  if (!id) return;
  if (!Array.isArray(monitorStore.containers) || !monitorStore.containers.length) return;
  try {
    const data = await api(`/api/panels/${id}/containers/stats`);
    const list = Array.isArray(data) ? data : [];
    const map = new Map(list.map((s) => [s.containerID, s]));
    if (Array.isArray(monitorStore.containers) && monitorStore.containers.length) {
      monitorStore.containers = monitorStore.containers.map((c) => {
        const key = c.containerID || c.containerId || c.id;
        const s = key && map.get(key);
        return s ? { ...c, ...s } : c;
      });
    }
  } catch (e) {
    // 统计获取失败不影响容器列表展示
  }
}

// 容器批量操作：start / stop / restart / remove / unpause
export async function operateContainers(containers, operation) {
  const labels = { start: '启动', stop: '停止', restart: '重启', remove: '删除', unpause: '恢复', kill: '强制停止', pause: '暂停' };
  const label = labels[operation] || operation;
  const list = (Array.isArray(containers) ? containers : [containers]).filter(Boolean);
  const names = list.map((c) => c.name || c.id).filter(Boolean);
  if (!names.length) return;
  const desc = names.length === 1 ? `「${names[0]}」` : `${names.length} 个容器`;
  const danger = operation === 'remove'
    ? '\n\n删除容器将一并移除其容器层数据（挂载卷与网络除外），且无法恢复，请谨慎操作！'
    : '';
  if (!confirm(`确定要对 ${desc} 执行「${label}」操作吗？${danger}`)) return;
  const key = names.length === 1 ? names[0] : `batch:${names.join('|')}`;
  if (monitorStore.containerOps[key]) return;
  monitorStore.containerOps[key] = true;
  try {
    const r = await api(`/api/panels/${monitorStore.id}/containers/op`, {
      method: 'POST',
      body: { names, operation },
    });
    toast(r && r.message ? r.message : `「${label}」操作已下发`, 'success');
    // 稍等片刻再刷新列表，让状态有时间更新
    setTimeout(fetchContainers, 1500);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    monitorStore.containerOps[key] = false;
  }
}

// ---- Docker 服务 / 镜像 ----
// Docker 服务状态
export async function fetchDockerStatus() {
  const id = monitorStore.id;
  if (!id) return;
  try {
    monitorStore.dockerStatus = await api(`/api/panels/${id}/docker/status`);
  } catch (e) {
    monitorStore.dockerStatus = null;
    toast(e.message, 'error');
  }
}

// Docker 服务操作（start / restart / stop）
export async function operateDocker(operation) {
  const labels = { start: '启动', restart: '重启', stop: '停止' };
  const label = labels[operation] || operation;
  if (!confirm(`确定要「${label}」Docker 服务吗？`)) return;
  if (monitorStore.dockerOps[operation]) return;
  monitorStore.dockerOps[operation] = true;
  try {
    const r = await api(`/api/panels/${monitorStore.id}/docker/op`, {
      method: 'POST',
      body: { operation },
    });
    toast(r && r.message ? r.message : `Docker「${label}」指令已下发`, 'success');
    setTimeout(() => { fetchDockerStatus(); fetchContainers(); }, 1500);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    monitorStore.dockerOps[operation] = false;
  }
}

// 清理 Docker（pruneType: container | image）
export async function pruneContainers(pruneType) {
  const labels = { container: '清理未使用容器', image: '清理悬空镜像' };
  const label = labels[pruneType] || pruneType;
  if (!confirm(`确定要执行「${label}」吗？\n\n该操作会删除未使用/悬空的资源，且无法恢复，请谨慎操作！`)) return;
  if (monitorStore.pruneOps[pruneType]) return;
  monitorStore.pruneOps[pruneType] = true;
  try {
    const r = await api(`/api/panels/${monitorStore.id}/containers/prune`, {
      method: 'POST',
      body: { pruneType },
    });
    toast(r && r.message ? r.message : `「${label}」指令已下发`, 'success');
    setTimeout(() => { fetchContainers(); if (monitorStore.showImages) fetchImages(); }, 2500);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    monitorStore.pruneOps[pruneType] = false;
  }
}

// 镜像列表
export async function fetchImages() {
  const id = monitorStore.id;
  if (!id) return;
  if (monitorStore.imagesLoading) return;
  monitorStore.imagesLoading = true;
  try {
    const data = await api(`/api/panels/${id}/images`);
    monitorStore.images = Array.isArray(data) ? data : [];
    monitorStore.imageSelected = {};
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    monitorStore.imagesLoading = false;
  }
}

// 删除镜像
export async function removeImages(list) {
  const arr = (Array.isArray(list) ? list : [list]).filter(Boolean);
  // 使用中的镜像禁止删除，直接跳过
  const used = arr.filter((im) => im && im.isUsed);
  if (used.length) toast(`已跳过 ${used.length} 个使用中的镜像`, 'warning');
  const names = arr
    .filter((im) => im && !im.isUsed)
    .map((im) => im.id || im.imageId || im.imageID || (Array.isArray(im.tags) && im.tags[0] ? im.tags[0] : null))
    .filter(Boolean);
  if (!names.length) {
    toast(used.length ? '没有可删除的镜像' : '无法获取镜像标识', 'error');
    return;
  }
  const desc = names.length === 1 ? `「${names[0]}」` : `${names.length} 个镜像`;
  if (!confirm(`确定要删除 ${desc} 吗？\n\n删除镜像后依赖它的容器将无法启动，请谨慎操作！`)) return;
  const key = names.length === 1 ? names[0] : `batch:${names.join('|')}`;
  if (monitorStore.imageOps[key]) return;
  monitorStore.imageOps[key] = true;
  try {
    const r = await api(`/api/panels/${monitorStore.id}/images/remove`, {
      method: 'POST',
      body: { names, force: true },
    });
    toast(r && r.message ? r.message : '删除镜像指令已下发', 'success');
    setTimeout(fetchImages, 1500);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    monitorStore.imageOps[key] = false;
  }
}
