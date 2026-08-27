<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme-header-dark.svg">
    <img src="docs/images/readme-header.svg" alt="1Panel Manager" width="372">
  </picture>
</p>

一个基于 **Node.js + Vue 3 + SQLite** 的 [1Panel](https://github.com/1Panel-dev/1Panel) 面板集中管理工具，通过一个页面集中管理多台 1Panel 面板（V1 / V2 混合），支持资源监控、批量状态查看、应用与容器管理、主机终端、快捷跳转，移动端自适应。

---

## 1. 前言

本项目是由于某个靓仔老是忘记面板地址，又因不是专业版，APP 不能统一管理，在闲暇时间开发的，所以代码大部分靠 AI 生成，没有做过多的优化，仅供参考。不确保后续是否会继续维护，主要是 Token 不够用了（强烈谴责程总不借我点不用还的 Token），如果有需要，可以自行 fork。

## 2. 功能特性

- **多面板集中管理**：记录并管理多台面板（名称、地址、版本、密钥、分类、备注等），V1 / V2 自动适配。
- **资源监控**：首页卡片展示 CPU / 内存 / 磁盘占用；面板管理页查看主机信息、实时指标与近 30 分钟趋势图表。
- **在线状态检测**：实时展示每台面板在线 / 离线。
- **搜索与筛选**：按名称 / IP / 备注 / 分类搜索，按版本、状态、分类组合筛选（折叠状态本地记忆）。
- **自动刷新**：首页（默认 5 秒）与面板管理页（默认 3 秒）支持自动刷新，开关与间隔本地持久化。
- **应用管理**：启动 / 停止 / 重启 / 重建 / 升级 / 卸载，支持状态筛选与升级选项；V1/V2 卸载均可勾选「同时删除关联数据库」。
- **应用商店**：搜索 / 分类筛选 / 分页浏览，支持安装应用；安装参数表单按类型自动渲染（文本 / 数字 / 密码 / 下拉 / 关联已安装应用与数据库服务），V2 支持配置 mysql / mariadb 字符集与排序规则。
- **容器管理**：Docker 状态、容器列表与批量操作、镜像管理、一键清理。
- **主机终端**：内置 Web 终端（xterm），可连接面板本机或已添加的远程主机，下拉选择主机后手动连接，支持快速命令，移动端底部输入栏便于输入；测试演示环境下自动禁用，防止恶意执行命令。
- **主机管理**：终端页内集中管理远程主机（新增 / 编辑 / 删除），支持密码与私钥认证、分组选择、连接前真实凭据校验，密码框可切换明文显示。
- **电源操作**：重启面板 / 重启系统。
- **后台鉴权**：密码登录、修改密码、会话失效自动登出、登录后路由恢复。
- **并发保护**：批量刷新限流，避免请求风暴。

---

## 3. 环境要求

- **Node.js >= 22.5.0**（内置 `node:sqlite`，无需编译原生模块）
- 面板配置保存在 `data/panels.db`；刷新与折叠等 UI 偏好保存在浏览器本地（localStorage）

---

## 4. 安装与运行

```bash
npm install
npm start          # 生产：托管 dist/，端口 3000
npm run dev        # 开发：Vite 3000 + 后端 3001（自动代理 /api）
npm run build      # 构建前端到 dist/
npm run test       # 演示模式（密钥掩码、禁止改密 / 改面板 / 使用终端）
npm run stop       # 清理占用 3000 / 3001 的残留进程
```

启动后访问：<http://localhost:3000>。生产部署可用 PM2（`npm run pm2:start`）。

环境变量见 `.env`（参考 `.env.example`）：`PORT`、`HOST`、`DEFAULT_PASSWORD`、`SESSION_TTL_HOURS`、`PANEL_TIMEOUT_MS` 等。默认后台密码 `admin123`（首次初始化生效，之后请在「设置」中修改）。

---

## 4.1 Docker / Docker Compose 部署

提供两种容器部署方式，数据库（`data/`）与日志（`logs/`）均通过挂载卷持久化。

### 方式一：Docker Compose（推荐）

仓库已包含 `docker-compose.yml`，直接使用官方镜像 `520svip/1panel-manager:latest`：

```bash
# 启动（自动拉取镜像并在后台运行）
docker compose up -d

# 停止并移除容器（数据卷保留）
docker compose down

# 查看日志
docker compose logs -f
```

如需自定义后台密码，在当前目录创建 `.env` 文件写入：

```bash
DEFAULT_PASSWORD=你的密码
```

Compose 已映射端口 `3000`、挂载 `./data` 与 `./logs`。

### 方式二：Docker 命令

```bash
docker run -d \
  --name 1panel-manager \
  --restart unless-stopped \
  -p 3000:3000 \
  -e DEFAULT_PASSWORD=admin123 \
  -e TZ=Asia/Shanghai \
  -v $(pwd)/data:/app/data \
  -v $(pwd)/logs:/app/logs \
  520svip/1panel-manager:latest
```

### 本地构建镜像

若需自行构建（不使用 Docker Hub 镜像），在仓库根目录执行：

```bash
# 用 Compose 本地构建
docker compose build
docker compose up -d

# 或用 docker 命令直接构建
docker build -t 1panel-manager:latest -f docker/Dockerfile .
docker run -d --name 1panel-manager -p 3000:3000 \
  -v $(pwd)/data:/app/data -v $(pwd)/logs:/app/logs \
  1panel-manager:latest
```

> 镜像基于多阶段构建（`node:24-alpine`），`dist/` 在前端构建阶段生成，`.dockerignore` 已排除本地 `dist` / `node_modules`，无需本地预构建。

### 自动构建与发布（GitHub Actions）

本项目配置了 CI：在 GitHub 上为仓库打 **语义化版本 tag**（如 `v1.0.0`）并推送后，会自动触发 `.github/workflows/docker-publish.yml`：

- 基于 `docker/Dockerfile` 构建 `linux/amd64` 与 `linux/arm64` 双架构镜像；
- 推送到 Docker Hub 仓库 `520svip/1panel-manager`，并自动打上以下标签：
  - `1.0.0`（版本号）、`latest`；
- 使用 GitHub Actions 缓存加速后续构建。

前置条件（仓库 Settings → Secrets and variables → Actions 中配置）：

| Secret | 说明 |
| --- | --- |
| `DOCKERHUB_USERNAME` | Docker Hub 用户名（如 `520svip`） |
| `DOCKERHUB_TOKEN` | Docker Hub 访问令牌（Account Settings → Security → New Access Token） |

打 tag 触发示例：

```bash
git tag v1.0.0
git push origin v1.0.0
```

推送后可在仓库 **Actions** 标签页查看构建进度，完成后即可在 Docker Hub 看到对应镜像。

---

## 5. 使用说明

1. 输入密码登录，点击「添加面板」填写名称、地址、版本、密钥等信息。
2. 面板卡片展示状态与占用，可「打开面板 / 管理面板 / 刷新 / 重启 / 重启系统 / 编辑 / 删除」。
3. 首页工具栏支持搜索、组合筛选、自动刷新（间隔可配，本地记忆）。
4. 面板管理页查看监控与趋势，管理应用与容器；自动刷新间隔可配，刷新后通过 URL hash 恢复视图。
5. 应用页点「＋ 安装应用」打开商店：搜索 / 按分类筛选，点卡片「安装」进入安装弹窗。选择版本后会自动加载该版本的安装参数；涉及数据库的应用（如 WordPress）需选择已安装的数据库服务，mysql / mariadb 还可配置字符集与排序规则。
6. 右上角「设置」修改密码、「退出」销毁会话。

---

## 6. 界面预览

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/images/login.png" alt="登录"><br>登录</td>
    <td align="center" width="33%"><img src="docs/images/home.png" alt="首页"><br>首页（面板列表）</td>
    <td align="center" width="33%"><img src="docs/images/dashboardHome.png" alt="面板管理-首页"><br>面板管理 · 主机监控</td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/images/dashboardApp.png" alt="面板管理-应用"><br>面板管理 · 应用</td>
    <td align="center" width="33%"><img src="docs/images/dashboardContainers.png" alt="面板管理-容器"><br>面板管理 · 容器</td>
    <td align="center" width="33%"><img src="docs/images/dashboardTerminal.png" alt="面板管理-终端"><br>面板管理 · 终端</td>
  </tr>
</table>

## 7. V1 / V2 适配说明

1Panel V1 和 V2 在 API 设计上有较大差异，本工具自动适配，无需手动配置（添加面板时选择对应版本即可）。主要差异点：

| 项目 | V1 | V2 |
| --- | --- | --- |
| **鉴权** | `md5("1panel" + API-Key + timestamp)` | `HMAC-SHA256(API-Key, "1panel:" + timestamp)` |
| **基础信息 API** | `GET /dashboard/base/:io/:net` | 同 V1 |
| **实时监控 API** | `POST /dashboard/current`，body `{ioOption, netOption, scope}` | `GET /dashboard/current/:io/:net` |
| **监控 scope** | 必须传 `"basic"` + `"ioNet"` 各一次再合并 | 无此参数 |
| **卸载支持字段** | `forceDelete` / `deleteBackup` / `deleteDB` | `forceDelete` / `deleteBackup` / `deleteDB` / `deleteImage` / `taskID` |
| **同步应用商店** | `POST /apps/sync` | `POST /apps/sync/remote` + `POST /apps/sync/local` |
| **升级检测** | `GET /apps/checkupdate` 后反向对比 | `POST /apps/installed/search` + `{update:true, sync:false}` |
| **升级选项** | `backup` / `pullImage` | `backup` / `pullImage` / `deleteImage` |
| **应用图标** | 列表自带 `icon`（base64） | `GET /apps/icon/:appKey` 代理获取 |
| **主机 IP 字段** | `ipv4Addr` | `ipV4Addr` |
| **运行时长字段** | `uptime`（秒） | `runningTime`（结构化） |
| **Docker 状态** | 字符串（`"Stopped"` / `"Running"`） | 对象（`{isExist, isActive}`） |
| **镜像大小** | 预格式化字符串 | 数字字节 |
| **容器 stats** | `GET /containers/list/stats` 按 `containerID` 合并 | 同 V1 |
| **终端 WebSocket** | `GET /terminals?id=<主机ID>`（本地主机也是主机列表中的一条） | `GET /hosts/terminal/local`（本地）/ `GET /hosts/terminal/ssh?id=<主机ID>`（远程） |
| **终端主机列表** | `POST /hosts/search`（含本地 127.0.0.1） | `POST /hosts/search`（仅远程主机，本地为独立节点） |
| **快速命令** | `GET /hosts/command/tree` | `POST /core/commands/tree`（body `{type}`） |
| **终端配置** | 无 | `POST /core/settings/terminal/search` |
| **主机增删改** | `POST /hosts`、`POST /hosts/update`、`POST /hosts/del` | 同 V1（路径一致，`password`/`privateKey`/`passPhrase` 均 base64） |
| **主机详情** | 无单独接口，由 `POST /hosts/search` 按 id 取出 | `POST /hosts/info`（body `{id}`） |
| **连接测试** | `POST /hosts/test/byinfo`（凭据 base64） | 同 V1（`data:false` 表示凭据错误，需综合判断） |

应用安装流程 V1/V2 通用，差异已自动适配：

| 项目 | V1 | V2 |
| --- | --- | --- |
| **应用概览** | `GET /apps/:key`（返回 `id` / `versions` / `type`） | 同 V1 |
| **安装参数** | `GET /apps/detail/:appId/:version/app`，`type` 固定传 `app` | 同 V1 |
| **已安装服务列表** | `GET /apps/services/:key` | 同 V1 |
| **数据库字符集/排序规则** | 不支持（不显示） | `POST /databases/format/options` |
| **安装请求** | `POST /apps/install`（`appDetailId` / `name` / `params`） | 同 V1（额外支持 `taskID` 等） |

> 注意：`/apps/detail` 的 `type` 参数必须固定传 `app`（V1/V2 均如此）。若传 `AppDTO.type`（如 `runtime` / `website`），面板会查不到安装参数（`params` 为空）。

> 若 V1 面板 CPU / 内存 / 磁盘全是 0，是因为 V1 在 `scope: "all"` 下不采集基础信息。本工具自动用 `scope: "basic"` 和 `scope: "ioNet"` 各调一次再合并，确保数据完整。

---

## 8. 项目结构

```
1PanelManager/
├── start.js                  # 启动入口（加载 .env、处理 node:sqlite 标志）
├── stop.js                   # 停止脚本：清理占用 3000/3001 端口的进程
├── server.js                 # Express 后端服务与路由
├── index.html                # Vite 前端入口 HTML
├── vite.config.js            # Vite 配置（端口 / 代理 / 分包）
├── ecosystem.config.js       # PM2 进程管理配置
├── docker-compose.yml        # Docker Compose 编排（使用 Docker Hub 镜像）
├── .env.example              # 环境变量示例（PORT / DEFAULT_PASSWORD 等）
├── .dockerignore             # 构建上下文排除（dist / node_modules 等）
├── package.json              # 依赖与脚本
├── lib/                      # 后端核心
│   ├── db.js                 # SQLite 数据访问（node:sqlite）
│   ├── auth.js               # 登录鉴权与会话管理
│   └── panelApi.js           # 1Panel API 客户端（V1/V2 适配）
├── src/                      # 前端源码（Vite + Vue 3 SFC）
│   ├── main.js / style.css / App.vue
│   ├── assets/               # 图标等资源
│   ├── router/               # vue-router（hash 路由，懒加载）
│   ├── views/                # 页面视图
│   │   ├── HomeView.vue      # 首页：面板列表
│   │   ├── DashboardView.vue # 面板管理页框架
│   │   └── dashboard/        # 面板管理页各页签
│   │       ├── HomeTab.vue   # 主机信息 / 实时指标 / 趋势
│   │       ├── AppsTab.vue   # 应用列表 / 升级 / 卸载 / 应用商店安装
│   │       ├── ContainersTab.vue # Docker / 容器 / 镜像
│   │       └── TerminalTab.vue   # 主机终端（WebSocket，xterm）
│   ├── components/           # 通用组件
│   ├── stores/               # 状态管理 + 业务操作
│   ├── api/                  # API 客户端封装
│   └── utils/                # 工具函数（格式化 / 本地缓存键名等）
├── public/                   # 静态资源（Vite 原样拷贝）
├── docker/                   # 容器构建
│   └── Dockerfile            # 多阶段构建（node:24-alpine），CI 与本地构建共用
├── dist/                     # 构建产物（npm run build）
├── docs/                     # Swagger 文档 + 界面截图
├── .github/                  # GitHub Actions 工作流
│   └── workflows/
│       └── docker-publish.yml # 打 tag 自动构建并推送镜像到 Docker Hub
└── data/                     # 运行时生成（panels.db）
```

---

## 9. API 说明

本管理后台自身的接口。除登录 / 退出外，均需携带请求头 `Authorization: Bearer <token>`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/login` | 后台登录，返回会话 token |
| POST | `/api/auth/logout` | 退出登录 |
| GET | `/api/auth/check` | 校验会话是否有效 |
| POST | `/api/settings/password` | 修改后台密码 |
| GET / POST | `/api/panels` | 面板列表 / 添加面板 |
| PUT / DELETE | `/api/panels/:id` | 更新 / 删除面板 |
| POST | `/api/panels/:id/refresh` | 检测在线状态并拉取占用概要 |
| POST | `/api/panels/:id/restart` | 重启面板 |
| POST | `/api/panels/:id/reboot` | 重启所在系统 |
| GET | `/api/panels/:id/monitor` | 主机信息 + 实时占用 + 历史趋势 |
| GET | `/api/panels/:id/apps` | 已安装应用列表（含可升级检测） |
| GET | `/api/panels/:id/apps/:installId/versions` | 可升级版本列表 |
| POST | `/api/panels/:id/apps/:installId/op` | 应用操作（start/stop/restart/rebuild/upgrade/uninstall） |
| POST | `/api/panels/:id/apps/sync` | 同步应用商店 |
| GET | `/api/panels/:id/apps/:appKey/icon` | 应用图标代理 |
| GET | `/api/panels/:id/apps/tags` | 应用商店分类标签 |
| POST | `/api/panels/:id/apps/store/search` | 应用商店搜索（关键词 / 分类 / 分页） |
| GET | `/api/panels/:id/apps/store/:key/info` | 应用概览（版本列表 `versions` / 真实 `appId`） |
| GET | `/api/panels/:id/apps/store/:appId/detail` | 应用安装参数（`params` / `dockerCompose`） |
| POST | `/api/panels/:id/apps/store/install` | 下发应用安装 |
| GET | `/api/panels/:id/apps/store/services/:key` | 已安装服务实例列表（apps/service 参数联动） |
| POST | `/api/panels/:id/apps/store/format-options` | 数据库字符集 / 排序规则选项 |
| GET | `/api/panels/:id/containers` | 容器列表 |
| POST | `/api/panels/:id/containers/op` | 容器操作（支持批量） |
| GET | `/api/panels/:id/containers/stats` | 容器实时占用 |
| GET | `/api/panels/:id/docker/status` | Docker 安装与运行状态 |
| POST | `/api/panels/:id/docker/op` | Docker 操作（start/stop/restart） |
| POST | `/api/panels/:id/containers/prune` | 清理容器 / 镜像 |
| GET | `/api/panels/:id/images` | 镜像列表 |
| POST | `/api/panels/:id/images/remove` | 删除镜像（自动过滤使用中） |
| GET | `/api/panels/:id/terminal/hosts` | 终端主机列表（本地主机 + 已添加的远程主机） |
| GET | `/api/panels/:id/terminal/commands` | 快速命令树 |
| GET | `/api/panels/:id/terminal/settings` | 终端配置（V2 字体 / 主题） |
| WS | `/api/panels/:id/terminal` | 终端 WebSocket 代理（鉴权 `?token=`，透传到 1Panel 终端） |
| GET | `/api/panels/:id/terminal/hosts/manage` | 远程主机列表（分页搜索，支持关键词 + 分组筛选） |
| POST | `/api/panels/:id/terminal/hosts/manage` | 新增主机（调用 1Panel `/hosts`，密码类字段自动 base64） |
| GET | `/api/panels/:id/terminal/hosts/manage/:hid` | 主机详情（编辑回显；V1 由列表按 id 取出，V2 走 `/hosts/info`） |
| PUT | `/api/panels/:id/terminal/hosts/manage/:hid` | 更新主机（调用 1Panel `/hosts/update`） |
| DELETE | `/api/panels/:id/terminal/hosts/manage` | 批量删除主机（body `{ ids: number[] }`） |
| POST | `/api/panels/:id/terminal/hosts/test` | 连接测试（调用 1Panel `/hosts/test/byinfo`，真实校验凭据） |

> 测试演示环境（`NODE_ENV=test`）下，终端相关接口统一返回 `403`，WebSocket 握手直接拒绝，防止恶意执行命令。

---

## 10. 1Panel API 鉴权说明

1Panel 接口通过两个请求头鉴权：

| Header | 说明 |
| --- | --- |
| `1Panel-Token` | 签名令牌 |
| `1Panel-Timestamp` | 当前 Unix 时间戳（秒） |

签名生成方式（本工具已封装，无需手动处理）：

- **V1**：`1Panel-Token = md5("1panel" + API-Key + timestamp)`。
- **V2**（推荐）：`1Panel-Token = HMAC-SHA256(API-Key, "1panel:" + timestamp)`。

> 详情见 1Panel 官方文档：[V1](https://1panel.cn/docs/v1/dev_manual/api_manual/) / [V2](https://1panel.cn/docs/v2/dev_manual/api_manual/)。

---

## 11. 注意事项

- 使用 `window.open` 打开真实地址，规避 iframe 跨站 Cookie 限制。
- 历史趋势需面板开启监控；接口密钥需具备相应权限。
- 数据备份：`data/panels.db`；UI 偏好（刷新 / 折叠）在浏览器本地，清缓存即重置。
- 端口占用执行 `npm run stop` 清理。
- 演示模式（`NODE_ENV=test`）：面板密钥以掩码返回，禁止改密 / 改面板 / 使用终端（防止恶意执行命令）；登录页会显示默认密码与项目 GitHub 地址。
