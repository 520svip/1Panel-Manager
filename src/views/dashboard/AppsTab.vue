<template>
  <div>
    <div class="section">
      <div class="app-toolbar">
        <input class="app-search" v-model="monitorStore.appSearch" placeholder="搜索应用名称 / 端口 / 路径..." />
        <div class="app-toolbar-actions">
          <select class="state-select" v-model="monitorStore.appState">
            <option value="all">全部状态</option>
            <option value="running">运行中</option>
            <option value="stopped">已停止</option>
            <option value="unhealthy">异常</option>
            <option value="transient">任务执行中</option>
            <option value="updatable">可升级</option>
          </select>
          <span class="count">{{ filteredApps.length }} / {{ monitorStore.apps.length }}</span>
          <button class="btn btn-sm" :disabled="monitorStore.appsLoading" @click="fetchApps">刷新</button>
          <button class="btn btn-sm" @click="syncApps">同步</button>
          <button class="btn btn-sm btn-primary" @click="openAppStore">＋ 安装应用</button>
        </div>
      </div>
      <div v-if="monitorStore.appsLoading" style="text-align:center;padding:40px;color:var(--muted)">加载中...</div>
      <div v-else-if="monitorStore.apps.length === 0" class="empty" style="padding:40px">
        <div class="icon">📦</div>
        <h3>暂无已安装应用</h3>
        <p>请前往 1Panel 面板的应用商店安装应用</p>
      </div>
      <div v-else-if="filteredApps.length === 0" class="empty" style="padding:40px">
        <div class="icon">🔍</div>
        <h3>没有匹配的应用</h3>
        <p>试试调整搜索关键词</p>
      </div>
      <div v-else class="app-list">
        <div v-for="app in filteredApps" :key="app.id" class="app-card" :class="{ 'has-update': app.canUpdate }">
          <img v-if="app.iconUrl && !app.iconError" :src="app.iconUrl" class="app-icon" loading="lazy" alt="" @error="iconError(app)" />
          <div v-else class="app-icon app-icon-placeholder">{{ (app.name || '?')[0] }}</div>
          <div class="app-info">
            <div class="app-name-row">
              <span class="app-name">{{ app.name }}</span>
              <span v-if="app.version" class="app-version">v{{ app.version }}</span>
              <span v-if="app.canUpdate" class="upgrade-badge">可升级</span>
            </div>
            <div class="app-meta-row">
              <span class="badge" :class="appStatusClass(app.status)"><span class="dot"></span>{{ appStatusText(app.status) }}</span>
              <span v-if="app.httpPort" class="port-tag">HTTP {{ app.httpPort }}</span>
              <span v-if="app.httpsPort" class="port-tag">HTTPS {{ app.httpsPort }}</span>
            </div>
            <div v-if="app.path" class="app-path" :title="app.path">📁 {{ app.path }}</div>
            <div class="app-footer">
              <span v-if="app.createdAt" class="app-meta-text">创建于 {{ app.createdAt.slice(0, 10) }}</span>
              <div class="app-actions">
                <button v-if="!appRunning(app) && !appTransient(app)" class="btn btn-sm" :disabled="monitorStore.appOps[app.id]" @click="operateApp(app, 'start')">启动</button>
                <button v-if="(appRunning(app) || appSt(app) === 'unhealthy') && !appTransient(app)" class="btn btn-sm" :disabled="monitorStore.appOps[app.id]" @click="operateApp(app, 'stop')">停止</button>
                <button v-if="!appTransient(app)" class="btn btn-sm" :disabled="monitorStore.appOps[app.id]" @click="operateApp(app, 'restart')">重启</button>
                <button v-if="!appTransient(app)" class="btn btn-sm" :disabled="monitorStore.appOps[app.id]" @click="operateApp(app, 'rebuild')">重建</button>
                <button v-if="app.canUpdate && !appTransient(app)" class="btn btn-sm" :disabled="monitorStore.appOps[app.id]" @click="openUpgrade(app)">升级</button>
                <button v-if="!appTransient(app)" class="btn btn-sm btn-danger" :disabled="monitorStore.appOps[app.id]" @click="operateApp(app, 'uninstall')">卸载</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 应用升级弹窗 -->
    <Modal v-if="monitorStore.upgradeApp" title="" @close="monitorStore.upgradeApp = null">
      <template #default>
        <h2>升级「{{ monitorStore.upgradeApp.name }}」</h2>
        <div class="field">
          <label>当前版本</label>
          <div class="upgrade-current">v{{ monitorStore.upgradeApp.version }}</div>
        </div>
        <div class="field">
          <label>选择目标版本</label>
          <div v-if="monitorStore.upgradeLoading" style="text-align:center;padding:20px;color:var(--muted)">加载中...</div>
          <div v-else-if="monitorStore.upgradeVersions.length === 0" class="error-msg">暂无可用升级版本</div>
          <select v-else class="upgrade-select" v-model.number="monitorStore.upgradeIndex">
            <option v-for="(ver, i) in monitorStore.upgradeVersions" :key="ver.detailId || i" :value="i">
              {{ ver.version }}{{ i === 0 ? '（最新）' : '' }}
            </option>
          </select>
        </div>
        <div class="field">
          <label class="checkbox-label">
            <input type="checkbox" v-model="monitorStore.upgradeOpts.backup" />
            <span>升级前备份应用</span>
          </label>
        </div>
        <div class="field">
          <label class="checkbox-label">
            <input type="checkbox" v-model="monitorStore.upgradeOpts.pullImage" />
            <span>拉取新版本镜像</span>
          </label>
        </div>
        <div class="field" v-if="!isV1Panel">
          <label class="checkbox-label">
            <input type="checkbox" v-model="monitorStore.upgradeOpts.deleteImage" />
            <span>升级完成后删除旧镜像</span>
          </label>
        </div>
      </template>
      <template #footer>
        <button class="btn" @click="monitorStore.upgradeApp = null">取消</button>
        <button class="btn btn-primary" :disabled="monitorStore.upgradeLoading || monitorStore.upgradeVersions.length === 0" @click="doUpgrade(monitorStore.upgradeApp, monitorStore.upgradeVersions[monitorStore.upgradeIndex])">
          确认升级
        </button>
      </template>
    </Modal>

    <!-- 卸载确认弹窗 -->
    <UninstallModal
      v-if="monitorStore.uninstallApp"
      :app="monitorStore.uninstallApp"
      :opts="monitorStore.uninstallOpts"
      :is-v1="isV1Panel"
      :busy="!!monitorStore.appOps[monitorStore.uninstallApp.id]"
      @cancel="monitorStore.uninstallApp = null"
      @confirm="doUninstall"
    />

    <!-- 应用商店弹窗 -->
    <Modal v-if="monitorStore.storeOpen" title="应用商店" wide @close="monitorStore.storeOpen = false">
      <template #default>
        <div class="store-toolbar">
          <input class="app-search" v-model="monitorStore.storeSearch" placeholder="搜索应用名称..." @keyup.enter="storeApplyFilter" />
          <button class="btn btn-sm" :disabled="monitorStore.storeLoading" @click="storeApplyFilter">搜索</button>
        </div>
        <div class="store-tags">
          <button class="tag-chip" :class="{ active: monitorStore.storeTag === 'all' }" @click="monitorStore.storeTag = 'all'; storeApplyFilter()">全部</button>
          <button
            v-for="t in monitorStore.storeTags" :key="t.key"
            class="tag-chip" :class="{ active: monitorStore.storeTag === t.key }"
            @click="monitorStore.storeTag = t.key; storeApplyFilter()"
          >{{ t.name }}</button>
          <span v-if="monitorStore.storeTagsLoading" class="store-muted">分类加载中...</span>
        </div>
        <div v-if="monitorStore.storeLoading" class="store-center">加载中...</div>
        <div v-else-if="monitorStore.storeApps.length === 0" class="store-center store-muted">没有匹配的应用</div>
        <div v-else class="store-grid">
          <div v-for="a in monitorStore.storeApps" :key="a.id" class="store-card">
            <img v-if="a.iconUrl" :src="a.iconUrl" class="store-icon" alt="" />
            <div v-else class="store-icon store-icon-ph">{{ (a.name || '?')[0] }}</div>
            <div class="store-card-info">
              <div class="store-card-name">{{ a.name }}</div>
              <div class="store-card-desc">{{ a.description || '' }}</div>
              <span v-if="a.installed && a.limit === 1" class="store-installed">已安装</span>
            </div>
            <button class="btn btn-sm btn-primary" :disabled="a.installed && a.limit === 1" @click="openStoreInstall(a)">
              {{ a.installed && a.limit === 1 ? '已安装' : (a.installed ? '再次安装' : '安装') }}
            </button>
          </div>
        </div>
        <div v-if="monitorStore.storeTotal > monitorStore.storePageSize" class="store-pager">
          <button class="btn btn-sm" :disabled="monitorStore.storePage <= 1" @click="storeChangePage(monitorStore.storePage - 1)">上一页</button>
          <span class="store-muted">第 {{ monitorStore.storePage }} 页 / 共 {{ Math.ceil(monitorStore.storeTotal / monitorStore.storePageSize) }} 页</span>
          <button class="btn btn-sm" :disabled="monitorStore.storePage * monitorStore.storePageSize >= monitorStore.storeTotal" @click="storeChangePage(monitorStore.storePage + 1)">下一页</button>
        </div>
      </template>
    </Modal>

    <!-- 安装应用弹窗 -->
    <Modal v-if="monitorStore.storeAppDetail" title="" @close="monitorStore.storeAppDetail = null">
      <template #default>
        <h2>安装「{{ monitorStore.storeAppDetail.name }}」<span v-if="(monitorStore.storeAppDetail.versions || []).length" class="store-ver-count">（{{ monitorStore.storeAppDetail.versions.length }} 个版本）</span></h2>
        <div v-if="monitorStore.storeDetailLoading" class="store-center">加载应用详情中...</div>
        <template v-else>
          <div class="field">
            <label>应用名称</label>
            <input class="upgrade-select" v-model="monitorStore.storeInstallForm.name" placeholder="请输入应用名称（小写字母/数字/-/_，用作容器名）" />
            <div class="hint" v-if="monitorStore.storeInstallForm.name && !/^[a-z0-9][a-z0-9_-]*$/.test(monitorStore.storeInstallForm.name)">应用名称仅支持小写字母、数字、中划线、下划线，且以字母或数字开头</div>
          </div>
          <div class="field">
            <label>版本</label>
            <select class="upgrade-select" v-model="monitorStore.storeInstallForm.version" @change="storeChangeVersion">
              <option v-for="v in (monitorStore.storeAppDetail.versions || [])" :key="v" :value="v">{{ v }}</option>
            </select>
          </div>
          <div class="field">
            <label class="checkbox-label">
              <input type="checkbox" v-model="monitorStore.storeInstallForm.pullImage" />
              <span>拉取镜像</span>
            </label>
          </div>
          <!-- 安装参数（按 param.type 动态匹配字段控件） -->
          <div v-if="(monitorStore.storeAppDetail.paramsSchema || []).length" class="field">
            <label>安装参数</label>
            <div v-for="p in monitorStore.storeAppDetail.paramsSchema" :key="p.key" class="param-row">
              <span class="param-label">{{ paramLabel(p) }}<span v-if="p.required" class="req">*</span></span>
              <!-- text / 默认：文本输入 -->
              <input v-if="!p.type || p.type === 'text'" class="upgrade-select" v-model="monitorStore.storeInstallForm.params[p.key]" :placeholder="paramPlaceholder(p)" />
              <!-- password：密码框（编辑框内部右侧：显示/隐藏 + 随机图标） -->
              <div v-else-if="p.type === 'password'" class="pwd-wrap">
                <input :type="showPwd[p.key] ? 'text' : 'password'" class="upgrade-select pwd-input" v-model="monitorStore.storeInstallForm.params[p.key]" :placeholder="paramPlaceholder(p)" />
                <button type="button" class="pwd-icon pwd-eye" :title="showPwd[p.key] ? '隐藏密码' : '显示密码'" @click="togglePwd(p.key)" v-html="showPwd[p.key] ? icEyeOff : icEye"></button>
                <button v-if="p.random" type="button" class="pwd-icon pwd-random" title="重新生成随机密码" @click="regeneratePassword(p)" v-html="icDice"></button>
              </div>
              <!-- number：数字输入 -->
              <input v-else-if="p.type === 'number'" type="number" class="upgrade-select" v-model="monitorStore.storeInstallForm.params[p.key]" :placeholder="paramPlaceholder(p)" />
              <!-- select：下拉选择（支持 multiple 多选） -->
              <select v-else-if="p.type === 'select'" class="upgrade-select" :multiple="p.multiple" v-model="monitorStore.storeInstallForm.params[p.key]">
                <option v-for="opt in paramOptions(p)" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
              </select>
              <!-- apps：选择已安装的应用类型（如 MySQL/MariaDB），选中后加载该类型的已安装实例 -->
              <select v-else-if="p.type === 'apps'" class="upgrade-select" v-model="monitorStore.storeInstallForm.params[p.key]" @change="onAppTypeChange(p)">
                <option v-for="opt in paramOptions(p)" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
              </select>
              <!-- service：选择已安装的服务实例（由 apps 类型联动加载） -->
              <select v-else-if="p.type === 'service'" class="upgrade-select" v-model="monitorStore.storeInstallForm.params[p.key]">
                <option v-if="serviceLoading" value="">{{ serviceLoadingMsg }}</option>
                <option v-for="opt in serviceOptions(p)" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
              </select>
              <!-- 其他类型：文本输入降级 -->
              <input v-else class="upgrade-select" v-model="monitorStore.storeInstallForm.params[p.key]" :placeholder="paramPlaceholder(p)" />
              <!-- apps 类型关联的 service 子参数（选择已安装实例），紧跟在其父参数下方 -->
              <div v-if="p.type === 'apps' && appChildren(p).length" class="sub-params">
                <div v-for="(sub, idx) in appChildren(p)" :key="sub.envKey + '_' + idx" class="sub-row">
                  <span class="param-label">{{ childLabel(p, sub) }}<span v-if="sub.required" class="req">*</span></span>
                  <select class="upgrade-select" v-model="monitorStore.storeInstallForm.params[sub.envKey]">
                    <option v-if="serviceLoading" value="">{{ serviceLoadingMsg }}</option>
                    <option v-for="opt in serviceOptions(p, sub)" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                  </select>
                </div>
                <!-- 选择 mysql/mariadb 数据库服务时：字符集 + 排序规则 -->
                <div v-if="isMysqlDb(p)" class="sub-row db-format-row">
                  <span class="param-label">字符集<span v-if="p.child?.required" class="req">*</span></span>
                  <select class="upgrade-select" v-model="monitorStore.storeInstallForm.params[p.child.envKey + '_FORMAT']" @change="onFormatChange(p)">
                    <option v-if="!formatLoading && !(dbFormats[p.child.envKey] || []).length" value="">暂无字符集选项</option>
                    <option v-for="f in dbFormats[p.child.envKey] || []" :key="f.format" :value="f.format">{{ f.format }}</option>
                  </select>
                </div>
                <div v-if="isMysqlDb(p) && dbCollations[p.child.envKey + '_' + monitorStore.storeInstallForm.params[p.child.envKey + '_FORMAT']]?.length" class="sub-row db-format-row">
                  <span class="param-label">排序规则<span v-if="p.child?.required" class="req">*</span></span>
                  <select class="upgrade-select" v-model="monitorStore.storeInstallForm.params[p.child.envKey + '_COLLATION']">
                    <option v-for="c in dbCollations[p.child.envKey + '_' + monitorStore.storeInstallForm.params[p.child.envKey + '_FORMAT']]" :key="c" :value="c">{{ c }}</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
          <div v-if="monitorStore.storeAppDetail.detail?.dockerCompose" class="field">
            <label>Docker Compose</label>
            <pre class="compose-box">{{ monitorStore.storeAppDetail.detail.dockerCompose }}</pre>
          </div>
        </template>
      </template>
      <template #footer>
        <button class="btn" @click="monitorStore.storeAppDetail = null">取消</button>
        <button class="btn btn-primary" :disabled="monitorStore.storeDetailLoading || monitorStore.storeInstalling" @click="submitStoreInstall">
          {{ monitorStore.storeInstalling ? '安装中...' : '确认安装' }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { api } from '@/api';

// 密码字段明文切换状态
const showPwd = reactive({});
function togglePwd(key) {
  showPwd[key] = !showPwd[key];
}
// 重新生成随机密码（random 字段）
function regeneratePassword(p) {
  if (!p || p.key == null) return;
  monitorStore.storeInstallForm.params[p.key] = randomPassword(p.value);
}
import Modal from '@/components/Modal.vue';
import UninstallModal from '@/components/UninstallModal.vue';
import icEye from '@/assets/icons/eye.svg?raw';
import icEyeOff from '@/assets/icons/eye-off.svg?raw';
import icDice from '@/assets/icons/dice.svg?raw';
import { monitorStore, panelsStore } from '@/stores';
import {
  fetchApps, operateApp, syncApps, openUpgrade, doUpgrade, doUninstall, iconError,
  openAppStore, storeApplyFilter, storeChangePage, openStoreInstall, submitStoreInstall,
  storeChangeVersion, randomPassword,
} from '@/stores/actions';
import { appStatusText, appStatusClass } from '@/utils/format';

// 安装参数显示名：直接用归一化后的 label（labelZh）
function paramLabel(p) {
  return p.label || p.key || '';
}
// 参数占位符：有默认值则用默认值提示
function paramPlaceholder(p) {
  if (p.value !== undefined && p.value !== null && p.value !== '') return String(p.value);
  return paramLabel(p);
}
// 必填校验：必填参数未填则返回第一个缺失的字段名
function missingRequired() {
  const schema = monitorStore.storeAppDetail?.paramsSchema || [];
  for (const p of schema) {
    if (p.required) {
      const v = monitorStore.storeInstallForm.params[p.key];
      if (v === undefined || v === null || String(v).trim() === '') return p.label || p.key;
    }
  }
  return null;
}
// select 选项：values 可能是 [{key,value,label}] 或 {key:value} 或字符串数组
function paramOptions(p) {
  const v = p.values;
  if (Array.isArray(v)) {
    return v.map((o) => {
      if (o && typeof o === 'object') return { value: o.value ?? o.key ?? '', label: o.label ?? o.value ?? o.key ?? '' };
      return { value: String(o), label: String(o) };
    });
  }
  if (v && typeof v === 'object') {
    return Object.entries(v).map(([value, label]) => ({ value, label: String(label) }));
  }
  return [];
}

// ---------- apps / service 联动（选择已安装应用实例） ----------
// 已加载的服务实例列表：key 为应用类型（如 mysql），value 为实例数组
const serviceMap = reactive({});
const serviceLoading = ref(false);
const serviceLoadingMsg = ref('加载中...');

// ---------- 数据库字符集/排序规则 ----------
// dbFormats[childEnvKey] = [{ format, collations }]
const dbFormats = reactive({});
// dbCollations[childEnvKey + '_' + format] = collations 数组
const dbCollations = reactive({});
const formatLoading = ref(false);

// 当前 apps 参数是否选择 mysql/mariadb（这些类型的服务可配置字符集）
// 字符集/排序规则是 V2 专属能力，V1 不显示
function isMysqlDb(p) {
  if (isV1Panel) return false;
  const v = monitorStore.storeInstallForm.params[p.key];
  return v === 'mysql' || v === 'mariadb';
}
// 切换字符集后，联动展示该字符集的排序规则
function onFormatChange(p) {
  const child = Array.isArray(p.child) ? p.child[0] : p.child;
  const envKey = child?.envKey || '';
  const fmt = monitorStore.storeInstallForm.params[envKey + '_FORMAT'] || '';
  const entry = (dbFormats[envKey] || []).find((f) => f.format === fmt);
  dbCollations[envKey + '_' + fmt] = Array.isArray(entry?.collations) ? entry.collations : [];
  // 切换字符集时默认选中第一个排序规则
  const cols = dbCollations[envKey + '_' + fmt] || [];
  monitorStore.storeInstallForm.params[envKey + '_COLLATION'] = cols.length ? cols[0] : '';
}
// 加载字符集选项
async function loadDbFormats(p) {
  const child = Array.isArray(p.child) ? p.child[0] : p.child;
  const envKey = child?.envKey || '';
  if (!envKey) return;
  formatLoading.value = true;
  try {
    const id = monitorStore.id;
    const name = monitorStore.storeInstallForm.params[p.key] || 'mysql';
    const r = await api(`/api/panels/${id}/apps/store/format-options`, {
      method: 'POST',
      body: { name },
    });
    const list = Array.isArray(r) ? r : (Array.isArray(r?.data) ? r.data : []);
    dbFormats[envKey] = list;
    // 默认选第一个字符集并加载其排序规则
    if (list.length && !monitorStore.storeInstallForm.params[envKey + '_FORMAT']) {
      monitorStore.storeInstallForm.params[envKey + '_FORMAT'] = list[0].format;
    }
    const fmt = monitorStore.storeInstallForm.params[envKey + '_FORMAT'] || '';
    const entry = list.find((f) => f.format === fmt);
    const cols = Array.isArray(entry?.collations) ? entry.collations : [];
    dbCollations[envKey + '_' + fmt] = cols;
    // 默认选中第一个排序规则
    monitorStore.storeInstallForm.params[envKey + '_COLLATION'] = cols.length ? cols[0] : '';
  } catch (e) {
    dbFormats[envKey] = [];
  } finally {
    formatLoading.value = false;
  }
}

// apps 类型的子参数列表（child 可能是单个对象或数组）
function appChildren(p) {
  if (!p?.child) return [];
  return Array.isArray(p.child) ? p.child : [p.child];
}
// 子参数标签
function childLabel(p, sub) {
  return sub.labelZh || sub.labelEn || sub.label || sub.envKey || '';
}
// service 类型的可选实例
function serviceOptions(p, sub) {
  // 独立 service 类型：hostKey = p.key；apps 的子参数：hostKey = sub.envKey
  const hostKey = (p.type === 'service') ? p.key : (sub?.envKey || p.child?.envKey);
  const list = hostKey ? serviceMap[hostKey] : null;
  if (Array.isArray(list) && list.length) return list;
  return [];
}
// 选中 apps 类型后，加载该类型的已安装服务实例
async function onAppTypeChange(p) {
  const key = monitorStore.storeInstallForm.params[p.key];
  const child = Array.isArray(p.child) ? p.child[0] : p.child;
  if (!key || !child?.envKey) return;
  // 切换类型时清空旧的实例选择，避免残留上一次的实例值导致误提交
  monitorStore.storeInstallForm.params[child.envKey] = '';
  serviceLoading.value = true;
  serviceLoadingMsg.value = '加载服务实例...';
  try {
    const id = monitorStore.id;
    const r = await api(`/api/panels/${id}/apps/store/services/${encodeURIComponent(key)}`);
    const list = Array.isArray(r) ? r : (Array.isArray(r?.data) ? r.data : []);
    serviceMap[child.envKey] = list.map((s) => ({ value: s.value ?? s.label ?? '', label: s.label ?? s.value ?? '' }));
    if (list.length) {
      // 默认选中第一个实例
      monitorStore.storeInstallForm.params[child.envKey] = list[0].value ?? list[0].label ?? '';
      serviceLoadingMsg.value = '';
    } else {
      // 无已安装实例：保持空值，提交时必填校验会拦截
      serviceLoadingMsg.value = '未找到已安装的 ' + (paramLabel(p) || key) + ' 实例，请先在面板安装后再选';
    }
  } catch (e) {
    serviceMap[child.envKey] = [];
    serviceLoadingMsg.value = e.message || '加载失败';
  } finally {
    serviceLoading.value = false;
  }
  // mysql/mariadb 额外加载字符集/排序规则（V2 专属，V1 不支持）
  if (!isV1Panel && (key === 'mysql' || key === 'mariadb')) {
    loadDbFormats(p);
  } else {
    // 其他类型或 V1 清空字符集状态
    delete dbFormats[child.envKey];
  }
}

// 弹窗打开 / 版本切换后：自动为已有默认值的 apps 参数加载已安装服务实例
watch(
  () => [monitorStore.storeAppDetail, monitorStore.storeDetailLoading],
  () => {
    if (!monitorStore.storeAppDetail || monitorStore.storeDetailLoading) return;
    const schema = monitorStore.storeAppDetail.paramsSchema || [];
    for (const p of schema) {
      if (p.type === 'apps' && monitorStore.storeInstallForm.params[p.key]) {
        onAppTypeChange(p);
      }
    }
  },
  { immediate: false }
);

const filteredApps = computed(() => {
  const q = (monitorStore.appSearch || '').trim().toLowerCase();
  const st = monitorStore.appState || 'all';
  return monitorStore.apps.filter((a) => {
    if (st !== 'all' && !matchAppState(a, st)) return false;
    if (!q) return true;
    return (a.name || '').toLowerCase().includes(q) ||
      (a.appName || '').toLowerCase().includes(q) ||
      (a.path || '').toLowerCase().includes(q) ||
      String(a.httpPort || '').includes(q) ||
      String(a.httpsPort || '').includes(q);
  });
});

// 应用状态筛选：stable 稳定态 / transient 过渡态（任务执行中）
function matchAppState(app, st) {
  const s = appSt(app);
  switch (st) {
    case 'running': return s === 'running' || s === 'up';
    case 'stopped': return ['stopped', 'notexist', 'uninstall'].includes(s);
    case 'unhealthy': return s === 'unhealthy' || s === 'error' || /(err|fail)/.test(s);
    case 'transient': return appTransient(app);
    case 'updatable': return !!app.canUpdate;
    default: return true;
  }
}

// 应用状态辅助：stable 稳定态 / transient 过渡态（任务执行中）
const transientAppStates = ['creating', 'installing', 'uninstalling', 'rebuilding', 'upgrading', 'restarting', 'stopping', 'starting', 'deleting'];
function appSt(app) { return (app.status || '').toLowerCase(); }
function appTransient(app) { return transientAppStates.includes(appSt(app)); }
function appRunning(app) { return appSt(app) === 'running'; }

const isV1Panel = computed(() => {
  const p = panelsStore.list.find((x) => x.id === monitorStore.id);
  return !!(p && p.version === 'v1');
});
</script>

<style scoped>
@import './shared.css';

/* ---------- 应用商店入口 / 弹窗 ---------- */
.store-toolbar { display: flex; gap: 8px; margin-bottom: 12px; }
.store-tags { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
.tag-chip {
  padding: 5px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: #fbfcfe;
  color: var(--text);
  font-size: 13px;
  cursor: pointer;
  transition: all .15s;
}
.tag-chip:hover { border-color: var(--primary); }
.tag-chip.active { background: var(--primary); border-color: var(--primary); color: #fff; }
.store-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 12px;
  max-height: 56vh;
  overflow-y: auto;
  padding: 2px;
}
.store-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: #fff;
}
.store-icon { width: 40px; height: 40px; border-radius: 8px; object-fit: contain; background: #f8fafc; border: 1px solid var(--border); padding: 2px; flex-shrink: 0; }
.store-icon-ph { display: flex; align-items: center; justify-content: center; font-weight: 800; color: var(--primary); background: #eef2ff; }
.store-card-info { flex: 1; min-width: 0; }
.store-card-name { font-weight: 600; font-size: 14px; }
.store-card-desc { font-size: 12px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.store-installed { font-size: 11px; color: #16a34a; }
.store-center { text-align: center; padding: 40px; color: var(--muted); }
.store-muted { font-size: 12px; color: var(--muted); }
.store-ver-count { font-size: 13px; font-weight: 400; color: var(--muted); }
.store-pager { display: flex; align-items: center; justify-content: center; gap: 12px; margin-top: 14px; }
.compose-box { max-height: 160px; overflow: auto; background: #0f172a; color: #e2e8f0; padding: 10px; border-radius: 8px; font-size: 12px; white-space: pre-wrap; }
.param-row { display: flex; flex-direction: column; gap: 6px; margin-bottom: 14px; }
.sub-params { display: flex; flex-direction: column; gap: 10px; margin-top: 4px; padding-top: 8px; border-top: 1px dashed var(--border); }
.sub-row { display: flex; flex-direction: column; gap: 6px; }
.param-label { font-size: 13px; color: var(--text); font-weight: 500; }
.param-row .upgrade-select { width: 100%; }
.req { color: #ef4444; margin-left: 2px; }
/* 密码框 + 明文切换 */
.pwd-wrap { position: relative; width: 100%; }
.pwd-wrap .pwd-input {
  width: 100%;
  padding-right: 38px; /* 为内部图标留出空间 */
}
.pwd-wrap:has(.pwd-random) .pwd-input { padding-right: 76px; }
.pwd-icon {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  right: 6px;
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  transition: color .15s, background .15s;
}
/* 有随机图标时，眼睛图标往左让位 */
.pwd-wrap:has(.pwd-random) .pwd-eye { right: 38px; }
.pwd-icon:hover { color: var(--primary, #2563eb); background: #eff6ff; }
/* 多选下拉高度 */
.param-row select[multiple] { min-height: 90px; }

/* ---------- 应用卡片扩展 ---------- */
.app-card.has-update {
  border-left-color: #f59e0b;
  background: #fffbeb;
  box-shadow: 0 0 0 1px rgba(245, 158, 11, .12), var(--shadow);
}
.app-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.app-version { font-size: 12px; color: var(--muted); font-weight: 500; }
.upgrade-badge {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  background: #f59e0b;
  color: #fff;
  animation: pulse-badge 2s ease-in-out infinite;
}
@keyframes pulse-badge {
  0%, 100% { opacity: 1; }
  50% { opacity: .7; }
}
.app-meta-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.app-meta-text { font-size: 12px; color: var(--muted); }
.app-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.app-icon {
  width: 56px; height: 56px;
  border-radius: 12px;
  object-fit: contain;
  flex-shrink: 0;
  background: #f8fafc;
  border: 1px solid var(--border);
  padding: 4px;
}
.app-icon-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22px;
  font-weight: 800;
  color: var(--primary);
  background: #eef2ff;
  line-height: 1;
}
.app-path {
  margin-top: 5px;
  font-size: 12px;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 280px;
}

/* ---------- 应用升级弹窗 ---------- */
.upgrade-current {
  padding: 8px 12px;
  background: #f8fafc;
  border: 1px solid var(--border);
  border-radius: 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
}
.upgrade-select {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 9px;
  font-size: 14px;
  font-family: inherit;
  background: #fbfcfe;
  color: var(--text);
  transition: border-color .15s, box-shadow .15s;
}
.upgrade-select:focus {
  outline: none;
  border-color: var(--primary);
  box-shadow: 0 0 0 3px rgba(59, 130, 246, .12);
  background: #fff;
}

@media (max-width: 640px) {
  .app-icon { position: absolute; top: 14px; right: 14px; width: 40px; height: 40px; border-radius: 8px; padding: 2px; }
  .app-icon-placeholder { font-size: 16px; }
  .app-name-row { padding-right: 54px; }
  .app-path { max-width: 100%; }
}
</style>
