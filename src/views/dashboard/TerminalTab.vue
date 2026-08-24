<template>
  <div class="terminal-tab">
    <!-- 测试演示环境：禁用终端 -->
    <div v-if="isTest" class="term-disabled">
      <div class="icon">🔒</div>
      <p>当前为测试演示环境，为安全起见禁止使用终端</p>
    </div>
    <template v-else>
    <!-- 连接工具栏 -->
    <div class="term-toolbar">
      <select class="state-select" v-model="hostKey" :disabled="connected">
        <option :value="localId">{{ localName }}</option>
        <option v-for="h in hosts" :key="h.id" :value="String(h.id)">
          {{ hostLabel(h) }}
        </option>
      </select>
      <button v-if="!connected" class="btn btn-sm btn-primary" :disabled="connecting || monitorStore.terminalHostsLoading" @click="connect">
        {{ connecting ? '连接中…' : '连接' }}
      </button>
      <button v-else class="btn btn-sm btn-danger" @click="disconnect">断开</button>
      <span class="badge" :class="connected ? 'online' : 'offline'"><span class="dot"></span>{{ connected ? '已连接' : '未连接' }}</span>
      <span v-if="statusText" class="count">{{ statusText }}</span>
      <button class="btn btn-sm btn-icon" :class="{ spinning: monitorStore.terminalHostsLoading }" :disabled="monitorStore.terminalHostsLoading" @click="reloadHosts" title="刷新主机列表" v-html="icRefresh"></button>
      <button class="btn btn-sm btn-outline" @click="openHostManage">主机管理</button>
    </div>

    <!-- 主机列表管理弹窗 -->
    <div v-if="monitorStore.hostManageOpen" class="hm-modal" @click.self="closeHostManage">
      <div class="hm-dialog">
        <div class="hm-head">
          <span class="hm-title">主机管理</span>
          <button class="hm-close" @click="closeHostManage">×</button>
        </div>

        <div class="hm-toolbar">
          <input v-model="hmSearch" class="hm-search" placeholder="搜索名称 / 地址 / 用户" @keyup.enter="onHmSearch" />
          <select v-model="hmGroup" class="hm-group" @change="onHmSearch">
            <option :value="0">全部分组</option>
            <option v-for="g in monitorStore.hostManageGroups" :key="g.id" :value="g.id">{{ g.name }}</option>
          </select>
          <button class="btn btn-sm btn-primary" @click="openHostForm">添加主机</button>
          <button class="btn btn-sm btn-danger" :disabled="!hasHmSelected" @click="deleteHostManage">批量删除</button>
        </div>

        <div class="hm-table-wrap">
          <table class="hm-table">
            <thead>
              <tr>
                <th style="width:36px"><input type="checkbox" :checked="allHmSelected" @change="toggleAllHm" /></th>
                <th>名称</th>
                <th>地址</th>
                <th>端口</th>
                <th>用户</th>
                <th>分组</th>
                <th>备注</th>
                <th style="width:160px">操作</th>
              </tr>
            </thead>
            <tbody v-if="monitorStore.hostManageLoading">
              <tr><td colspan="8" class="hm-empty">加载中…</td></tr>
            </tbody>
            <tbody v-else-if="!monitorStore.hostManageList.length">
              <tr><td colspan="8" class="hm-empty">暂无主机</td></tr>
            </tbody>
            <tbody v-else>
              <tr v-for="row in monitorStore.hostManageList" :key="row.id">
                <td><input type="checkbox" v-model="monitorStore.hostManageSelected[row.id]" /></td>
                <td>{{ row.name }}</td>
                <td>{{ row.addr }}</td>
                <td>{{ row.port }}</td>
                <td>{{ row.user }}</td>
                <td>{{ groupName(row.groupID) }}</td>
                <td class="hm-desc">{{ row.description }}</td>
                <td class="hm-ops">
                  <button class="btn btn-sm" @click="openHostEditForm(row)">编辑</button>
                  <button class="btn btn-sm btn-danger" @click="deleteOne(row)">删除</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="hm-foot" v-if="hmTotalPages > 1">
          <button class="btn btn-sm" :disabled="monitorStore.hostManagePage <= 1" @click="hmGoto(monitorStore.hostManagePage - 1)">上一页</button>
          <span class="hm-page">第 {{ monitorStore.hostManagePage }} / {{ hmTotalPages }} 页（共 {{ monitorStore.hostManageTotal }} 台）</span>
          <button class="btn btn-sm" :disabled="monitorStore.hostManagePage >= hmTotalPages" @click="hmGoto(monitorStore.hostManagePage + 1)">下一页</button>
        </div>
      </div>
    </div>

    <!-- 新增 / 编辑主机表单弹窗 -->
    <div v-if="monitorStore.hostManageFormOpen" class="hm-modal" @click.self="monitorStore.hostManageFormOpen = false">
      <div class="hm-dialog hm-form-dialog">
        <div class="hm-head">
          <span class="hm-title">{{ monitorStore.hostManageEditId > 0 ? '编辑主机' : '添加主机' }}</span>
          <button class="hm-close" @click="monitorStore.hostManageFormOpen = false">×</button>
        </div>
        <div class="hm-form">
          <div class="hm-row">
            <label class="hm-label">名称</label>
            <input v-model="monitorStore.hostManageForm.name" class="hm-input" placeholder="主机名称" />
          </div>
          <div class="hm-row">
            <label class="hm-label">分组</label>
            <select v-model="monitorStore.hostManageForm.groupID" class="hm-input">
              <option v-for="g in monitorStore.hostManageGroups" :key="g.id" :value="g.id">{{ g.name }}</option>
            </select>
          </div>
          <div class="hm-row">
            <label class="hm-label">地址</label>
            <input v-model="monitorStore.hostManageForm.addr" class="hm-input" placeholder="IP 或域名" @input="resetHmTest" />
          </div>
          <div class="hm-row">
            <label class="hm-label">端口</label>
            <input v-model.number="monitorStore.hostManageForm.port" class="hm-input" type="number" placeholder="22" @input="resetHmTest" />
          </div>
          <div class="hm-row">
            <label class="hm-label">用户名</label>
            <input v-model="monitorStore.hostManageForm.user" class="hm-input" placeholder="root" @input="resetHmTest" />
          </div>
          <div class="hm-row">
            <label class="hm-label">认证方式</label>
            <select v-model="monitorStore.hostManageForm.authMode" class="hm-input" @change="resetHmTest">
              <option value="password">密码</option>
              <option value="key">私钥</option>
            </select>
          </div>
          <div class="hm-row" v-if="monitorStore.hostManageForm.authMode === 'password'">
            <label class="hm-label">密码</label>
            <div class="hm-input-wrap pwd-wrap">
              <input v-model="monitorStore.hostManageForm.password" class="hm-input pwd-input" :type="monitorStore.hmShowPwd ? 'text' : 'password'" :placeholder="monitorStore.hostManageEditId > 0 && !monitorStore.hostManageForm.password ? '留空则不修改' : '登录密码'" @input="resetHmTest" />
              <button type="button" class="pwd-icon pwd-eye" :title="monitorStore.hmShowPwd ? '隐藏密码' : '显示密码'" @click="monitorStore.hmShowPwd = !monitorStore.hmShowPwd" v-html="monitorStore.hmShowPwd ? icEyeOff : icEye"></button>
            </div>
          </div>
          <div class="hm-row" v-else>
            <label class="hm-label">私钥</label>
            <textarea v-model="monitorStore.hostManageForm.privateKey" class="hm-input hm-textarea" :placeholder="monitorStore.hostManageEditId > 0 && !monitorStore.hostManageForm.privateKey ? '留空则不修改' : '私钥内容'" @input="resetHmTest"></textarea>
          </div>
          <div class="hm-row" v-if="monitorStore.hostManageForm.authMode === 'key'">
            <label class="hm-label">私钥密码</label>
            <input v-model="monitorStore.hostManageForm.passPhrase" class="hm-input" type="password" placeholder="可选" @input="resetHmTest" />
          </div>
          <div class="hm-row">
            <label class="hm-label">备注</label>
            <input v-model="monitorStore.hostManageForm.description" class="hm-input" placeholder="可选" />
          </div>
          <div class="hm-row hm-check">
            <label><input type="checkbox" v-model="monitorStore.hostManageForm.rememberPassword" /> 记住密码/私钥</label>
          </div>
        </div>
        <div class="hm-foot hm-form-foot">
          <button class="btn btn-sm" :disabled="monitorStore.hostManageTesting" @click="testHostManageConn">
            {{ monitorStore.hostManageTesting ? '测试中…' : '测试连接' }}
          </button>
          <span class="hm-test" v-if="monitorStore.hostManageTestMsg"
            :class="monitorStore.hostManageTestOk ? 'ok' : 'bad'">
            {{ monitorStore.hostManageTestOk ? '✓ ' : '✗ ' }}{{ monitorStore.hostManageTestMsg }}
          </span>
          <span class="hm-spacer"></span>
          <button class="btn btn-sm" @click="monitorStore.hostManageFormOpen = false">取消</button>
          <button class="btn btn-sm btn-primary"
            :disabled="monitorStore.hostManageSaving || !monitorStore.hostManageTestOk"
            :title="monitorStore.hostManageTestOk ? '' : '请先通过连接测试'"
            @click="saveHostManage">
            {{ monitorStore.hostManageSaving ? '保存中…' : '保存' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 快速命令 -->
    <div v-if="flatCommands.length" class="term-commands">
      <span class="term-commands-label">快速命令</span>
      <button
        v-for="(c, i) in flatCommands"
        :key="i"
        class="btn btn-sm cmd-chip"
        :disabled="!connected"
        :title="c.command"
        @click="sendCommand(c.command)"
      >{{ c.name }}</button>
    </div>

    <!-- 终端区域 -->
    <div class="term-body" @click="focusTerm">
      <div class="term-pad">
        <div ref="termContainer" class="term-container"></div>
      </div>
      <div v-if="!connected" class="term-placeholder">
        <div class="icon">🖥️</div>
        <p>{{ monitorStore.terminalHostsLoading ? '正在加载主机列表…' : '选择主机后点击「连接」打开终端' }}</p>
      </div>
    </div>

    <!-- 底部输入栏（移动端友好） -->
    <div class="term-inputbar">
      <input
        ref="inputEl"
        v-model="input"
        class="term-input"
        :placeholder="connected ? '输入命令，回车发送' : '连接后即可输入命令'"
        :disabled="!connected"
        autocomplete="off"
        autocapitalize="off"
        autocorrect="off"
        spellcheck="false"
        enterkeyhint="send"
        @keydown.enter.prevent="submitInput"
      />
      <button class="btn btn-sm btn-primary" :disabled="!connected || !input" @click="submitInput">发送</button>
      <button class="btn btn-sm" :disabled="!connected" @click="sendKey('\u001b')">Esc</button>
      <button class="btn btn-sm" :disabled="!connected" @click="sendKey('\u0003')">Ctrl+C</button>
      <button class="btn btn-sm" :disabled="!connected" @click="sendKey('\t')">Tab</button>
    </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch, inject } from 'vue';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { monitorStore, toast } from '@/stores';
import { getToken } from '@/api';
import { fetchTerminalHosts, fetchTerminalCommands, fetchTerminalSettings } from '@/stores/actions';
import {
  openHostManage, closeHostManage, fetchHostManageList, openHostForm, openHostEditForm,
  saveHostManage, deleteHostManage, testHostManageConn,
} from '@/stores/actions';
import icEye from '@/assets/icons/eye.svg?raw';
import icEyeOff from '@/assets/icons/eye-off.svg?raw';
import icDice from '@/assets/icons/dice.svg?raw';
import icRefresh from '@/assets/icons/refresh.svg?raw';

// 测试演示环境下禁止使用终端（防止恶意输入命令）
const appExpose = inject('appExpose', null);
const isTest = computed(() => !!appExpose?.isTest);

const termContainer = ref(null);
const inputEl = ref(null);
const input = ref('');
const hostKey = computed({
  get: () => monitorStore.terminalHostKey,
  set: (v) => { monitorStore.terminalHostKey = v; },
});
const connected = ref(false);
const connecting = ref(false);
const statusText = ref('');

let term = null;
let fitAddon = null;
let ws = null;
let resizeObserver = null;
let heartbeatTimer = null;

const hosts = computed(() => monitorStore.terminalHosts || []);
const localName = computed(() => monitorStore.terminalLocal?.name || '本地主机');
// 本地主机标识：V2 为 'local'，V1 为数字主机 ID（终端走 /terminals?id=<id>）
const localId = computed(() => {
  const l = monitorStore.terminalLocal;
  return l && l.id != null ? String(l.id) : 'local';
});

function hostLabel(h) {
  const parts = [];
  if (h.user) parts.push(`${h.user}@`);
  parts.push(h.addr || h.name || '');
  if (h.port) parts.push(`:${h.port}`);
  const addr = parts.join('');
  return h.name && h.name !== h.addr ? `${h.name}（${addr}）` : addr;
}

// 快速命令：将命令树拍平成 [{name, command}]
const flatCommands = computed(() => {
  const out = [];
  const walk = (node) => {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const cmd = node.command || node.cmd;
    if (cmd) out.push({ name: node.name || node.title || cmd, command: cmd });
    if (Array.isArray(node.children)) node.children.forEach(walk);
    if (Array.isArray(node.child)) node.child.forEach(walk);
    if (Array.isArray(node.commands)) node.commands.forEach(walk);
  };
  walk(monitorStore.terminalCommands);
  return out;
});

// base64 编解码（UTF-8 安全）
function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
}
function b64decode(str) {
  const bin = atob(str);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function initTerm() {
  if (term) return;
  term = new Terminal({
    cursorBlink: true,
    fontSize: 14,
    fontFamily: 'Menlo, Consolas, "DejaVu Sans Mono", "Courier New", monospace',
    scrollback: 5000,
    theme: {
      background: '#1b1e2b',
      foreground: '#d6d9e0',
      cursor: '#d6d9e0',
      selectionBackground: 'rgba(255,255,255,0.25)',
    },
  });
  fitAddon = new FitAddon();
  term.loadAddon(fitAddon);
  term.open(termContainer.value);
  applySettings();

  term.onData((data) => {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'cmd', data: b64encode(data), line: '' }));
    }
  });

  resizeObserver = new ResizeObserver(() => fit());
  resizeObserver.observe(termContainer.value);
  window.addEventListener('resize', fit);
  nextTick(() => fit());
}

function applySettings() {
  const s = monitorStore.terminalSettings;
  if (!s || !term) return;
  const opts = {};
  if (s.fontSize != null && s.fontSize !== '' && !isNaN(parseFloat(s.fontSize))) {
    opts.fontSize = parseFloat(s.fontSize);
  }
  if (s.fontFamily) opts.fontFamily = s.fontFamily;
  const theme = { ...(term.options.theme || {}) };
  if (s.backgroundColor) theme.background = s.backgroundColor;
  if (s.foregroundColor) theme.foreground = s.foregroundColor;
  if (s.backgroundColor || s.foregroundColor) opts.theme = theme;
  if (s.cursorBlink != null && s.cursorBlink !== '') {
    opts.cursorBlink = s.cursorBlink !== 'false' && s.cursorBlink !== '0';
  }
  try { term.options = { ...term.options, ...opts }; } catch { /* ignore */ }
}

function fit() {
  if (!term || !fitAddon) return;
  try {
    fitAddon.fit();
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
    }
  } catch { /* ignore */ }
}

function focusTerm() {
  if (term) term.focus();
}

// 清空终端历史输出（含回滚缓冲），断开后提示不被旧内容遮挡
function clearTerm() {
  if (term) {
    try { term.reset(); } catch { /* ignore */ }
  }
}

function connect() {
  if (isTest.value) {
    toast('当前为测试演示环境，禁止使用终端', 'error');
    return;
  }
  if (connecting.value || connected.value) return;
  connecting.value = true;
  statusText.value = '连接中…';
  clearTerm(); // 连接前清空上一次的输出
  const id = monitorStore.id;
  const token = getToken();
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const host = hostKey.value;
  const cols = term ? term.cols : 80;
  const rows = term ? term.rows : 24;
  const url = `${proto}://${location.host}/api/panels/${id}/terminal`
    + `?token=${encodeURIComponent(token)}&host=${encodeURIComponent(host)}&cols=${cols}&rows=${rows}`;

  let sock;
  try {
    sock = new WebSocket(url);
  } catch (e) {
    connecting.value = false;
    statusText.value = '';
    toast('连接失败：' + e.message, 'error');
    return;
  }
  ws = sock;

  sock.onopen = () => {
    connected.value = true;
    connecting.value = false;
    statusText.value = '';
    focusTerm();
    fit();
    heartbeatTimer = setInterval(() => {
      if (sock.readyState === 1) {
        sock.send(JSON.stringify({ type: 'heartbeat', timestamp: String(Date.now()) }));
      }
    }, 10000);
  };
  sock.onmessage = (e) => {
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    if (msg && msg.type === 'cmd' && msg.data) {
      term.write(b64decode(msg.data));
    }
  };
  sock.onerror = () => {
    if (!connected.value) statusText.value = '连接出错';
  };
  sock.onclose = () => {
    cleanupSocket();
    statusText.value = '已断开';
  };
}

function disconnect() {
  if (ws) { try { ws.close(); } catch { /* ignore */ } }
  cleanupSocket();
  statusText.value = '已断开';
}

function cleanupSocket() {
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  connected.value = false;
  connecting.value = false;
  if (ws) {
    try { ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null; } catch { /* ignore */ }
    ws = null;
  }
  clearTerm(); // 断开后清空输出，露出提示层
}

function sendRaw(str) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify({ type: 'cmd', data: b64encode(str), line: '' }));
  }
}

function sendCommand(cmd) {
  sendRaw(String(cmd || '') + '\r');
  focusTerm();
}

function sendKey(key) {
  sendRaw(key);
  focusTerm();
}

function submitInput() {
  const v = input.value;
  if (!v || !connected.value) return;
  sendRaw(v + '\r');
  input.value = '';
  nextTick(() => inputEl.value && inputEl.value.focus());
}

function reloadHosts() {
  fetchTerminalHosts();
}

// ---------- 主机列表管理 ----------
const hmSearch = computed({
  get: () => monitorStore.hostManageSearch,
  set: (v) => { monitorStore.hostManageSearch = v; },
});
const hmGroup = computed({
  get: () => monitorStore.hostManageGroup,
  set: (v) => { monitorStore.hostManageGroup = Number(v) || 0; },
});
const hmTotalPages = computed(() => {
  const size = monitorStore.hostManagePageSize || 10;
  return Math.max(1, Math.ceil((monitorStore.hostManageTotal || 0) / size));
});
const hasHmSelected = computed(() =>
  Object.keys(monitorStore.hostManageSelected).some((k) => monitorStore.hostManageSelected[k]));
const allHmSelected = computed(() => {
  const list = monitorStore.hostManageList;
  return list.length > 0 && list.every((r) => monitorStore.hostManageSelected[r.id]);
});

function groupName(id) {
  const g = monitorStore.hostManageGroups.find((x) => x.id === Number(id));
  return g ? g.name : '未分组';
}
function onHmSearch() {
  monitorStore.hostManagePage = 1;
  fetchHostManageList();
}
function hmGoto(p) {
  if (p < 1 || p > hmTotalPages.value) return;
  monitorStore.hostManagePage = p;
  fetchHostManageList();
}
function toggleAllHm(e) {
  const checked = e.target.checked;
  const sel = {};
  monitorStore.hostManageList.forEach((r) => { sel[r.id] = checked; });
  monitorStore.hostManageSelected = sel;
}
// 修改连接相关字段后，作废上一次测试结论（必须重新测试才能保存）
function resetHmTest() {
  monitorStore.hostManageTestOk = false;
  monitorStore.hostManageTestMsg = '';
}
async function deleteOne(row) {
  const id = monitorStore.id;
  if (!id || !row) return;
  if (!confirm(`确定删除主机「${row.name}」？`)) return;
  try {
    await import('@/api').then(({ api }) =>
      api(`/api/panels/${id}/terminal/hosts/manage`, {
        method: 'DELETE',
        body: JSON.stringify({ ids: [Number(row.id)] }),
      }));
    toast('删除成功', 'success');
    await fetchHostManageList();
    fetchTerminalHosts();
  } catch (e) {
    toast(e.message, 'error');
  }
}

// 终端配置异步返回后重新应用字体/主题
watch(() => monitorStore.terminalSettings, () => applySettings());

// V1 本地主机标识是数字 ID：主机列表加载完成后，把默认选中的 'local' 同步为真实 ID
watch(localId, (v) => {
  if (v && v !== 'local' && hostKey.value === 'local') {
    hostKey.value = v;
  }
});

onMounted(() => {
  if (isTest.value) return; // 测试演示环境禁用终端，不初始化连接相关资源
  initTerm();
  fetchTerminalHosts();
  fetchTerminalCommands();
  fetchTerminalSettings();
});

onBeforeUnmount(() => {
  disconnect();
  if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
  window.removeEventListener('resize', fit);
  if (term) { try { term.dispose(); } catch { /* ignore */ } term = null; }
});
</script>

<style scoped>
@import './shared.css';

.terminal-tab {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* 测试环境禁用提示 */
.term-disabled {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 64px 20px;
  border: 1px dashed var(--border);
  border-radius: 12px;
  color: var(--muted);
  background: #f8f9fb;
}
.term-disabled .icon { font-size: 40px; line-height: 1; }
.term-disabled p { margin: 0; font-size: 14px; }

/* 连接工具栏 */
.term-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: nowrap;
  min-width: 0;
}
.term-toolbar .state-select {
  flex: 1 1 auto;
  min-width: 0;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.term-toolbar .btn,
.term-toolbar .badge,
.term-toolbar .count {
  flex-shrink: 0;
  white-space: nowrap;
}
.term-toolbar .badge {
  padding: 3px 8px;
  font-size: 12px;
  gap: 4px;
}
.term-toolbar .badge .dot { width: 6px; height: 6px; }
.term-toolbar .btn-icon { padding: 5px 7px; }
.term-toolbar .btn-icon :deep(svg) { width: 15px; height: 15px; display: block; }
.term-toolbar .btn-icon.spinning :deep(svg) { animation: spin .8s linear infinite; }
@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

/* 快速命令 */
.term-commands {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 6px 0;
}
.term-commands-label {
  font-size: 12px;
  color: var(--muted);
  flex-shrink: 0;
}
.cmd-chip {
  font-family: monospace;
  font-size: 11px;
  padding: 4px 8px;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 终端区域 */
.term-body {
  position: relative;
  height: 480px;
  background: #1b1e2b;
  border: 1px solid #2a2e3d;
  border-radius: 10px;
  overflow: hidden;
}
.term-pad {
  position: absolute;
  inset: 0;
  padding: 10px 8px 8px;
}
.term-container {
  width: 100%;
  height: 100%;
}
.term-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: #8a93a6;
  pointer-events: none;
}
.term-placeholder .icon { font-size: 40px; }
.term-placeholder p { margin: 0; font-size: 13px; }

/* 底部输入栏 */
.term-inputbar {
  display: flex;
  align-items: center;
  gap: 6px;
}
.term-input {
  flex: 1;
  min-width: 0;
  padding: 9px 12px;
  border: 1px solid var(--border);
  border-radius: 9px;
  font-size: 13px;
  font-family: Menlo, Consolas, "DejaVu Sans Mono", monospace;
  background: #fbfcfe;
  color: var(--text);
  transition: border-color .15s, box-shadow .15s;
}
.term-input:focus {
  outline: none;
  border-color: var(--primary);
  box-shadow: 0 0 0 3px rgba(59, 130, 246, .12);
  background: #fff;
}
.term-input:disabled { background: #f1f3f7; color: var(--muted); cursor: not-allowed; }

/* 移动端适配 */
@media (max-width: 640px) {
  .term-body {
    height: calc(100vh - 320px);
    min-height: 240px;
  }
  .term-toolbar { gap: 6px; }
  .term-inputbar {
    position: sticky;
    bottom: 0;
    padding: 6px 0;
    background: var(--bg);
    z-index: 10;
  }
  .term-input { font-size: 16px; } /* 避免 iOS 聚焦缩放 */
}

/* 主机管理弹窗 */
.hm-modal {
  position: fixed;
  inset: 0;
  background: rgba(17, 20, 30, .55);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  padding: 24px;
}
.hm-dialog {
  width: min(900px, 100%);
  max-height: 86vh;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 14px;
  box-shadow: 0 18px 48px rgba(0, 0, 0, .22);
  overflow: hidden;
}
.hm-form-dialog { width: min(560px, 100%); }
.hm-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px;
  border-bottom: 1px solid var(--border);
}
.hm-title { font-size: 15px; font-weight: 600; color: var(--text); }
.hm-close {
  border: none;
  background: transparent;
  font-size: 22px;
  line-height: 1;
  color: var(--muted);
  cursor: pointer;
  padding: 0 4px;
}
.hm-close:hover { color: var(--text); }
.hm-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 18px;
  flex-wrap: wrap;
}
.hm-search {
  flex: 1;
  min-width: 160px;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: 9px;
  font-size: 13px;
  background: #fbfcfe;
  color: var(--text);
}
.hm-search:focus { outline: none; border-color: var(--primary); }
.hm-group {
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 9px;
  font-size: 13px;
  background: #fbfcfe;
  color: var(--text);
}
.hm-table-wrap { flex: 1; overflow: auto; padding: 0 18px; }
.hm-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.hm-table th, .hm-table td {
  text-align: left;
  padding: 9px 8px;
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}
.hm-table th { color: var(--muted); font-weight: 600; position: sticky; top: 0; background: var(--bg); }
.hm-table tbody tr:hover { background: #f6f8fb; }
.hm-desc { max-width: 200px; overflow: hidden; text-overflow: ellipsis; color: var(--muted); }
.hm-ops { display: flex; gap: 6px; }
.hm-empty { text-align: center; color: var(--muted); padding: 28px 0; }
.hm-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  padding: 12px 24px;
  border-top: 1px solid var(--border);
}
.hm-page { font-size: 13px; color: var(--muted); }
.hm-form { padding: 16px 24px; overflow: auto; display: flex; flex-direction: column; gap: 12px; }
.hm-row { display: flex; align-items: center; gap: 16px; }
.hm-label { width: 90px; flex-shrink: 0; font-size: 13px; color: var(--muted); text-align: left; }
.hm-input {
  flex: 1;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 9px;
  font-size: 13px;
  background: #fbfcfe;
  color: var(--text);
}
.hm-input:focus { outline: none; border-color: var(--primary); }
.hm-input-wrap { flex: 1; position: relative; }
.hm-input-wrap .hm-input { width: 100%; }
/* 密码框内嵌眼睛图标（与应用中一致） */
.hm-input-wrap.pwd-wrap .pwd-input { padding-right: 38px; }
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
.pwd-icon:hover { color: var(--primary, #2563eb); background: #eff6ff; }
.pwd-icon :deep(svg) { width: 16px; height: 16px; display: block; }
.hm-textarea { min-height: 80px; resize: vertical; font-family: Menlo, Consolas, monospace; }
.hm-check { padding-left: 106px; }
.hm-form-foot { justify-content: space-between; }
.hm-spacer { flex: 1; }
.hm-test { font-size: 12px; margin-left: 4px; }
.hm-test.ok { color: #16a34a; }
.hm-test.bad { color: #ef4444; }
</style>
