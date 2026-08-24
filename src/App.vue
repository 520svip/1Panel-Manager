<template>
  <!-- 登录 -->
  <div v-if="!isLoggedIn" class="login-wrap">
    <div class="login-card">
      <div class="logo-lg">1PM</div>
      <h1>1Panel Manager</h1>
      <p>集中管理多个 1Panel 面板</p>
      <div v-if="metaEnv?.test" class="login-hint">
        <div class="login-hint-head">
          <span class="login-hint-icon">🧪</span>
          <span class="login-hint-title">测试演示环境</span>
        </div>
        <div class="login-hint-pwd">
          <span class="login-hint-label">默认密码</span>
          <code>{{ metaEnv.defaultPassword }}</code>
        </div>
        <a class="login-hint-github" href="https://github.com/520svip/1Panel-Manager" target="_blank" rel="noopener noreferrer" title="在 GitHub 上查看项目">
          <span class="icon" v-html="icGithub"></span>
          <span>GitHub 项目地址</span>
        </a>
      </div>
      <form @submit.prevent="submitLogin">
        <div class="field">
          <label>后台密码</label>
          <input type="password" v-model="loginPassword" placeholder="请输入后台密码" autofocus />
        </div>
        <button class="btn btn-primary btn-block" type="submit">登 录</button>
      </form>
    </div>
  </div>

  <!-- 主界面 -->
  <div v-else class="app-shell">
    <div class="topbar">
      <div class="brand">
        <span class="logo">1PM</span>
        <span class="brand-text">
          <span class="brand-title">1Panel Manager</span>
          <small>集中管理多个 1Panel 面板</small>
        </span>
      </div>
      <button class="hamburger" :class="{ active: menuOpen }" aria-label="菜单" @click="menuOpen = !menuOpen">
        <span class="icon" v-html="icMenu"></span>
      </button>
      <div class="topbar-actions" :class="{ open: menuOpen }">
        <button class="btn btn-primary" :disabled="metaEnv?.test" @click="openAddPanel">
          <span class="icon" v-html="icAdd"></span>
          添加面板
        </button>
        <a class="btn" href="https://github.com/520svip/1Panel-Manager" target="_blank" rel="noopener noreferrer" title="在 GitHub 上查看">
          <span class="icon" v-html="icGithub"></span>
          GitHub
        </a>
        <button class="btn" @click="openSettings">
          <span class="icon" v-html="icSettings"></span>
          设置
        </button>
        <button class="btn" @click="submitLogout">
          <span class="icon" v-html="icLogout"></span>
          退出
        </button>
      </div>
    </div>

    <router-view
      @open-add-panel="openAddPanel"
      @open-edit-panel="openEditPanel"
      @open-settings="openSettings"
    ></router-view>

    <!-- 添加/编辑面板 -->
    <PanelForm
      v-if="showPanelForm"
      :form="panelForm"
      :editing="editingPanel"
      :categories="categories"
      :test="metaEnv?.test"
      @cancel="showPanelForm = false"
      @save="submitSavePanel"
    />

    <!-- 设置 -->
    <SettingsModal
      v-if="showSettings"
      :password-form="passwordForm"
      :test="metaEnv?.test"
      @cancel="showSettings = false"
      @save="submitChangePassword"
    />
  </div>

  <Toast />
</template>

<script setup>
import { ref, reactive, computed, onMounted, provide } from 'vue';
import { useRouter } from 'vue-router';
import { auth, isLoggedIn, panelsStore } from '@/stores';
import { api, logout as apiLogout, checkAuth, setToken } from '@/api';
import { toast } from '@/stores';
import {
  loadPanels, blankForm, savePanel, changePassword,
  openPanel,
} from '@/stores/actions';
import PanelForm from '@/components/PanelForm.vue';
import SettingsModal from '@/components/SettingsModal.vue';
import Toast from '@/components/Toast.vue';
import icMenu from '@/assets/icons/menu.svg?raw';
import icAdd from '@/assets/icons/add.svg?raw';
import icSettings from '@/assets/icons/settings.svg?raw';
import icLogout from '@/assets/icons/logout.svg?raw';
import icGithub from '@/assets/icons/github.svg?raw';

const router = useRouter();

const loginPassword = ref('');
const metaEnv = ref(null);
const showPanelForm = ref(false);
const editingPanel = ref(null);
const showSettings = ref(false);
const menuOpen = ref(false);
const panelForm = reactive(blankForm());
const passwordForm = reactive({ oldPassword: '', newPassword: '', confirm: '' });

const categories = computed(() => {
  const set = new Set();
  panelsStore.list.forEach((p) => { const c = (p.category || '').trim(); if (c) set.add(c); });
  return Array.from(set);
});

async function submitLogin() {
  if (!loginPassword.value) return;
  try {
    const data = await api('/api/auth/login', { method: 'POST', body: { password: loginPassword.value } });
    setToken(data.token);
    auth.token = data.token;
    loginPassword.value = '';
    loadPanels();
  } catch (e) {
    toast(e.message, 'error');
  }
}

async function submitLogout() {
  menuOpen.value = false;
  try { await apiLogout(); } catch { /* ignore */ }
  setToken('');
  auth.token = '';
  router.push('/');
}

async function submitSavePanel() {
  const ok = await savePanel(panelForm, editingPanel.value);
  if (ok) showPanelForm.value = false;
}

async function submitChangePassword() {
  const ok = await changePassword(passwordForm);
  if (ok) showSettings.value = false;
}

function openAddPanel() {
  menuOpen.value = false;
  Object.assign(panelForm, blankForm());
  editingPanel.value = null;
  showPanelForm.value = true;
}

function openEditPanel(p) {
  // 回填接口返回的 api_key（测试/演示环境下为掩码值，便于识别原密钥的起始段）。
  // 掩码不会误写回数据库：后端 updatePanel 会识别掩码并保留原密钥。
  Object.assign(panelForm, {
    name: p.name, protocol: p.protocol, host: p.host, port: p.port,
    entry: p.entry, version: p.version, apiKey: p.api_key, remark: p.remark, category: p.category || '',
  });
  editingPanel.value = p;
  showPanelForm.value = true;
}

function openSettings() {
  menuOpen.value = false;
  passwordForm.oldPassword = '';
  passwordForm.newPassword = '';
  passwordForm.confirm = '';
  showSettings.value = true;
}

onMounted(async () => {
  // 获取运行环境信息（测试演示环境时前端展示默认密码等提示）
  try {
    const meta = await api('/api/meta');
    metaEnv.value = meta || null;
  } catch { /* meta 获取失败不影响主流程 */ }

  // 已有 token 则尝试自动登录
  if (auth.token) {
    const ok = await checkAuth();
    if (ok) {
      loadPanels();
    } else {
      auth.token = '';
      setToken('');
    }
  }
});

// 暴露给子视图使用（reactive 包裹，使嵌套的 computed 在子组件模板中能正确解包）
provide('appExpose', reactive({ openEditPanel, openPanel, isTest: computed(() => !!metaEnv.value?.test) }));
</script>

<style scoped>
/* ---------- 应用外壳布局 ---------- */
.app-shell { max-width: 1280px; margin: 0 auto; padding: 20px 16px 60px; }

.topbar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 20px;
}
.topbar .brand {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-right: auto;
  line-height: 1.2;
}
.brand .logo {
  width: 44px; height: 44px;
  border-radius: 12px;
  background: linear-gradient(135deg, #3b82f6, #7c3aed);
  color: #fff;
  display: flex; align-items: center; justify-content: center;
  font-weight: 700; font-size: 17px;
  flex-shrink: 0;
  box-shadow: 0 4px 10px rgba(59, 130, 246, .22);
}
.brand-text {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.brand-title {
  font-size: 20px;
  font-weight: 700;
  letter-spacing: .2px;
}
.brand small {
  color: var(--muted);
  font-weight: 500;
  font-size: 12.5px;
  line-height: 1.4;
}
.topbar-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}
/* 右上角按钮内嵌图标：显式垂直居中，避免 SVG 沿文字基线偏移 */
.topbar-actions .btn .icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  line-height: 0;
  flex-shrink: 0;
}
.topbar-actions .btn .icon :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}
.hamburger {
  display: none;
  align-items: center;
  justify-content: center;
  width: 38px; height: 38px;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: #fff;
  color: var(--text);
  cursor: pointer;
  transition: all .15s;
}
.hamburger:active { transform: scale(.94); }
.hamburger.active { background: #f1f5f9; }

/* ---------- 登录 ---------- */
.login-wrap {
  min-height: 100vh;
  display: flex; align-items: center; justify-content: center;
  padding: 20px;
  background: linear-gradient(160deg, #eef2ff 0%, #f4f6fb 40%, #fdf2f8 100%);
}
.login-card {
  width: 100%; max-width: 380px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 18px;
  padding: 36px 32px;
  box-shadow: var(--shadow-lg);
}
.login-card .logo-lg {
  width: 52px; height: 52px;
  border-radius: 14px;
  background: linear-gradient(135deg, #3b82f6, #7c3aed);
  color: #fff;
  display: flex; align-items: center; justify-content: center;
  font-weight: 700; font-size: 20px;
  margin: 0 auto 16px;
}
.login-card h1 { font-size: 20px; text-align: center; margin: 0 0 4px; }
.login-card p { text-align: center; color: var(--muted); font-size: 13px; margin: 0 0 24px; }
.login-hint {
  background: linear-gradient(180deg, #fff7ed 0%, #ffedd5 100%);
  border: 1px solid #fdba74;
  border-radius: 12px;
  padding: 12px 14px;
  margin-bottom: 18px;
}
.login-hint-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
}
.login-hint-icon { font-size: 15px; line-height: 1; }
.login-hint-title {
  font-size: 13px;
  font-weight: 700;
  color: #9a3412;
  letter-spacing: .2px;
}
.login-hint-pwd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  background: #fff;
  border: 1px dashed #fdba74;
  border-radius: 8px;
  padding: 6px 10px;
  margin-bottom: 8px;
}
.login-hint-label {
  font-size: 11.5px;
  color: #9a3412;
  font-weight: 600;
  flex-shrink: 0;
}
.login-hint-pwd code {
  background: transparent;
  padding: 0;
  font-family: "SF Mono", Menlo, Consolas, monospace;
  font-size: 13px;
  font-weight: 700;
  color: #c2410c;
  letter-spacing: .5px;
}
.login-hint-github {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 10px;
  background: #fff;
  border: 1px solid #fdba74;
  border-radius: 8px;
  color: #c2410c;
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
  transition: background .15s, border-color .15s;
}
.login-hint-github:hover {
  background: #ffedd5;
  border-color: #fb923c;
  text-decoration: none;
}
.login-hint-github .icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  line-height: 0;
  flex-shrink: 0;
}
.login-hint-github .icon :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}

@media (max-width: 640px) {
  .topbar { position: relative; }
  .topbar .brand { gap: 10px; }
  .brand .logo { width: 38px; height: 38px; font-size: 17px; border-radius: 10px; }
  .brand-title { font-size: 17px; }
  .brand small { display: none; }
  /* 汉堡菜单：logo 与汉堡同行，三个按钮收进下拉 */
  .hamburger { display: inline-flex; margin-left: auto; }
  .topbar-actions {
    display: none;
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    z-index: 30;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    min-width: 180px;
    padding: 10px;
    background: #fff;
    border: 1px solid var(--border);
    border-radius: 12px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, .12);
  }
  .topbar-actions.open {
    display: flex;
    animation: menu-in .16s ease;
  }
  .topbar-actions .btn { width: 100%; justify-content: center; }
}
@keyframes menu-in {
  from { opacity: 0; transform: translateY(-6px); }
  to { opacity: 1; transform: translateY(0); }
}
</style>
