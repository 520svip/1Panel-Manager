<template>
  <div>
    <div class="monitor-head">
      <div class="title">
        <button class="btn-back" @click="back"><span class="icon" v-html="icBack"></span>返回</button>
        <span>{{ currentMonitorName }}</span>
        <span class="badge" :class="monOnline ? 'online' : 'offline'">
          <span class="dot"></span>{{ monOnline ? '在线' : '离线' }}
        </span>
      </div>
      <div class="controls" v-if="!monError">
        <label>
          <span class="switch">
            <input type="checkbox" v-model="monitorStore.autoRefresh" />
            <span class="slider"></span>
          </span>
          自动刷新
        </label>
        <label>
          间隔
          <input type="number" min="1" v-model.number="monitorStore.interval" :disabled="!monitorStore.autoRefresh" /> 秒
        </label>
        <button class="btn btn-sm" :disabled="monitorStore.loading" @click="fetchMonitor">立即刷新</button>
      </div>
    </div>

    <div v-if="monError" class="empty" style="padding:60px 20px">
      <div class="icon">🔌</div>
      <h3>无法连接该面板</h3>
      <p>{{ monError }}</p>
    </div>

    <template v-else>
      <div class="tabs">
        <button class="tab" :class="{ active: monitorStore.activeTab === TAB.HOME }" @click="switchTab(TAB.HOME)">首页</button>
        <button class="tab" :class="{ active: monitorStore.activeTab === TAB.APPS }" @click="switchTab(TAB.APPS)">应用</button>
        <button class="tab" :class="{ active: monitorStore.activeTab === TAB.CONTAINERS }" @click="switchTab(TAB.CONTAINERS)">容器</button>
        <button class="tab" :class="{ active: monitorStore.activeTab === TAB.TERMINAL }" @click="switchTab(TAB.TERMINAL)">终端</button>
      </div>

      <HomeTab v-if="monitorStore.activeTab === TAB.HOME" />
      <AppsTab v-if="monitorStore.activeTab === TAB.APPS" />
      <ContainersTab v-if="monitorStore.activeTab === TAB.CONTAINERS" />
      <TerminalTab v-if="monitorStore.activeTab === TAB.TERMINAL" />
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import HomeTab from './dashboard/HomeTab.vue';
import AppsTab from './dashboard/AppsTab.vue';
import ContainersTab from './dashboard/ContainersTab.vue';
import TerminalTab from './dashboard/TerminalTab.vue';
import { monitorStore, panelsStore } from '@/stores';
import icBack from '@/assets/icons/chevron-left.svg?raw';
import {
  fetchMonitor, fetchApps, fetchContainerStats, fetchDockerStatus, fetchContainers,
  fetchTerminalHosts,
} from '@/stores/actions';
import { TAB, TAB_LIST } from '@/stores';

const router = useRouter();
const route = useRoute();

const props = defineProps({ id: { type: [String, Number], default: null } });

const monOnline = computed(() => monitorStore.data?.online === true);
const monError = computed(() => monitorStore.data?.error || monitorStore.error || null);
const currentMonitorName = computed(() => {
  const p = panelsStore.list.find((x) => x.id === monitorStore.id);
  return p ? p.name : '';
});

function back() {
  router.push('/');
}

// 按 tab 拉取对应数据（首页拉监控，其余页签各自请求；终端页签由 TerminalTab 自行初始化）
function loadTabData(tab) {
  switch (tab) {
    case TAB.APPS:
      fetchApps();
      break;
    case TAB.CONTAINERS:
      fetchDockerStatus();
      fetchContainers();
      break;
    case TAB.TERMINAL:
      fetchTerminalHosts();
      break;
    default: // home
      fetchMonitor();
  }
}

function switchTab(tab) {
  monitorStore.activeTab = tab;
  // 同步到 URL 参数，刷新页面可回到当前 tab
  router.replace({ query: { ...route.query, tab } });
  loadTabData(tab);
}

let monitorTimer = null;
function startMonitorRefresh() {
  stopMonitorRefresh();
  if (monitorStore.autoRefresh) {
    monitorTimer = setInterval(() => {
      if (monitorStore.activeTab === TAB.HOME) fetchMonitor();
      else if (monitorStore.activeTab === TAB.CONTAINERS) fetchContainerStats();
    }, Math.max(1, monitorStore.interval) * 1000);
  }
}
function stopMonitorRefresh() {
  if (monitorTimer) { clearInterval(monitorTimer); monitorTimer = null; }
}

watch(() => monitorStore.interval, startMonitorRefresh);
watch(() => monitorStore.autoRefresh, startMonitorRefresh);

onMounted(() => {
  const id = Number(props.id);
  monitorStore.id = id;
  monitorStore.data = null;
  monitorStore.stats = null;
  monitorStore.apps = [];
  monitorStore.containers = [];
  monitorStore.containerSelected = {};
  monitorStore.containerSearch = '';
  monitorStore.containerState = 'all';
  monitorStore.appSearch = '';
  monitorStore.appState = 'all';
  monitorStore.dockerStatus = null;
  monitorStore.images = [];
  monitorStore.showImages = false;
  // 初始化当前 tab：优先使用 URL 参数 ?tab=，否则默认首页
  monitorStore.activeTab = TAB_LIST.includes(route.query.tab) ? route.query.tab : TAB.HOME;
  monitorStore.error = null;
  // 终端状态重置（需在拉取数据前完成，避免覆盖刚获取的结果）
  monitorStore.terminalHosts = [];
  monitorStore.terminalLocal = null;
  monitorStore.terminalCommands = [];
  monitorStore.terminalSettings = null;
  // 头部「主机在线」状态依赖监控数据，任意 tab 进入都先拉一次监控
  fetchMonitor();
  // 再根据当前 tab 拉取对应内容（首页已在 fetchMonitor 中处理，避免重复请求）
  if (monitorStore.activeTab !== TAB.HOME) loadTabData(monitorStore.activeTab);
  startMonitorRefresh();
});
onUnmounted(stopMonitorRefresh);
</script>

<style scoped>
/* ---------- 监控页头部 ---------- */
.monitor-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
.monitor-head .title { font-size: 18px; font-weight: 700; display: flex; align-items: center; gap: 10px; margin-right: auto; }
.monitor-head .title .btn-back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: #fff;
  color: var(--text);
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  transition: all .15s;
}
.monitor-head .title .btn-back:hover {
  border-color: var(--primary);
  color: var(--primary);
  background: color-mix(in srgb, var(--primary) 8%, #fff);
}
.monitor-head .title .btn-back .icon {
  display: inline-flex;
  width: 14px;
  height: 14px;
  color: inherit;
  transition: transform .15s;
}
.monitor-head .title .btn-back .icon :deep(svg) {
  width: 100%;
  height: 100%;
}
.monitor-head .title .btn-back:hover .icon { transform: translateX(-2px); }

.controls { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.controls label { font-size: 13px; color: var(--muted); display: inline-flex; align-items: center; gap: 5px; }
.controls input[type="number"] {
  width: 56px; padding: 5px 8px; border: 1px solid var(--border); border-radius: 7px; font-size: 13px;
}

/* ---------- 页签导航 ---------- */
.tabs {
  display: flex;
  gap: 0;
  margin-bottom: 16px;
  border-bottom: 2px solid var(--border);
}
.tab {
  padding: 10px 20px;
  font-size: 14px;
  font-weight: 600;
  color: var(--muted);
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  margin-bottom: -2px;
  cursor: pointer;
  transition: all .15s;
  font-family: inherit;
}
.tab:hover { color: var(--text); }
.tab.active {
  color: var(--primary);
  border-bottom-color: var(--primary);
}
</style>
