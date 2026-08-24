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
      <button class="btn btn-sm" :disabled="monitorStore.terminalHostsLoading" @click="reloadHosts" title="刷新主机列表">刷新</button>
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

// 测试演示环境下禁止使用终端（防止恶意输入命令）
const appExpose = inject('appExpose', null);
const isTest = computed(() => !!appExpose?.isTest);

const termContainer = ref(null);
const inputEl = ref(null);
const input = ref('');
const hostKey = ref('local');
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
  gap: 10px;
  flex-wrap: wrap;
}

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
</style>
