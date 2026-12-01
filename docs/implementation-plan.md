# Atoms Demo 极速主流程验证实施计划 (Implementation Plan)

> **关联文档**：[requirements.md](./requirements.md) · [design.md](./design.md)  
> **核心策略**：采用 **“Walking Skeleton（可行走骨架）优先”** 路线——**不堆砌外围 UI，先用最短路径打通「输入一句话 → 大模型写代码 → Vercel Sandbox 沙箱热更新 → 右栏 Iframe 实时渲染交互 + 数据库快照落盘」的核心大动脉**，最快速度看到真实端到端效果，再逐层挂载多角色 SOP、BaaS 面板与衍生能力。

---

## 1. 总体推进路线图

```mermaid
flowchart LR
    M0["M0: 云资源冒烟脚本<br/>(LLM + Vercel Sandbox + DB 连通)"] --> M1["M1: 最小主流程贯通 ⭐<br/>(单兵生成 -> 沙箱渲染 -> 快照持久化)"]
    M1 --> M2["M2: 完整 P0 能力闭环<br/>(四角色 SOP + BaaS + 自愈 + Publish 静态托管上线)"]
    M2 --> M3["M3: P1 衍生亮点 & 上线<br/>(Design 点选换肤 + Versions/Remix + Vercel 部署)"]
```

**最快看到主流程跑通的关键节点是完成 `M0 + M1`**。在 M1 结束时，即可在浏览器里输入需求、实时观察工具调用写文件、并在右栏操作真实运行网页。

---

## 2. 四阶段实施步骤拆解

### 阶段 M0：外部基础设施 CLI 冒烟验证（零 UI，先排雷）
**目标**：在写复杂前端组件前，用独立脚本一次性验通大模型、Vercel Sandbox 公网预览与云数据库，把环境与权限问题消灭在最前面。

1. **工程脚手架初始化**
   * 在项目根目录初始化 `Next.js 15 (App Router, TypeScript)` + `Tailwind CSS` + `shadcn/ui`。
   * 安装核心依赖：`ai`, `@ai-sdk/openai-compatible`, `@ai-sdk/react`, `drizzle-orm`, `@neondatabase/serverless`, `@vercel/sandbox`, `jszip`, `zod`。
   * 建立 `.env.example`、`.gitignore` 与带 `server-only` 保护的 `src/lib/env.server.ts`。
2. **准备沙箱标准底座与快照脚本**（`sandbox-template/` & `scripts/create-base-snapshot.ts`）
   * 编写底座文件集 `template-files/`：预置 `vite.config.ts`（`allowedHosts: true` + `hmr: { protocol: 'wss', clientPort: 443 }`）、语义化主题 `src/index.css`、双模自适应 `src/lib/atomsDB.ts`、以及 `<head>` 首部探针 `public/atoms-inspector.js`。
   * 提供 `npm run sandbox:snapshot`（`scripts/create-base-snapshot.ts`）一键创建带 `node_modules` 的持久 Base Snapshot（利用 Hobby 免费 15GB Snapshot 存储实现新沙箱秒启，大幅节省 5 CPU-hours 月度活跃 CPU 额度）。
3. **执行冒烟脚本 (`scripts/smoke-test.ts`)**
   * **Check 1 (DB)**：连接 Neon Postgres 执行 `SELECT 1`。
   * **Check 2 (LLM)**：使用 `@ai-sdk/openai-compatible` 验证流式文本 + Tool Call 正常返回。
   * **Check 3 (Vercel Sandbox)**：调用 `Sandbox.create({ ports: [5173], runtime: 'node22' })`（或从 `VERCEL_SANDBOX_SNAPSHOT_ID` 启动）→ 写入底座并启动 `:5173` Vite 服务（`detached: true`）→ 调用 `sandbox.domain(5173)` 验证公网 HTTPS URL 返回 HTTP 200 与热更新正常。
* **验收标志**：终端输出沙箱预览 URL，浏览器直接打开正常渲染底座页，无 401 或 `Blocked request` 报错。

---

### 阶段 M1：最小主流程端到端贯通（Walking Skeleton ⭐核心里程碑）
**目标**：最短路径跑通 **“Prompt 输入 → 沙箱生成代码 → 右栏实时网页交互 → 刷新页面/沙箱重启不丢状态”** 主流程。

1. **核心数据表落地**（`src/lib/db/schema.ts`）
   * 通过 `drizzle-kit push` 创建 4 张标准表（`projects`, `messages`, `snapshots`, `app_records`），并实现 `middleware.ts` 自动签发匿名 `atoms_client_id` HttpOnly Cookie。
2. **沙箱管理器与冷启动水合**（`src/lib/sandbox/`）
   * 实现 `SandboxManager`：基于 `@vercel/sandbox` 封装实例创建（默认 15 分钟超时、支持 Base Snapshot 秒启）、核心配置文件写入守卫（保护 `vite.config.ts` / `atoms-inspector.js`）、黑名单过滤文件采集（排除 `node_modules` 与 `.env*`），以及带数据库原子锁的 `POST /api/projects/[id]/sandbox/wake` 自动唤醒恢复接口。
3. **先跑通 `Engineer Mode`（`Alex` 核心编码循环）**（`src/app/api/chat/route.ts`）
   * 实现 `Alex` 的 5 个沙箱工具（`writeFiles`, `readFile`, `deleteFile`, `runCommand`, `verifyBuild`）与 SSE 事件流推送（`<200ms` 首包响应 + 后台并行唤醒沙箱 + `AbortSignal` `Stop` 中断保护 + 自动保存 `Version N` 快照）。
4. **搭建最小双栏工作台 UI**
   * **极简首页 (`/`)**：暗色输入框 + 新建项目跳转 + 左侧历史 `Projects` 列表。
   * **双栏工作台 (`/project/[id]`)**：左栏流式消息气泡、`Processed N steps` 折叠工具进度卡、`Version N` 里程碑卡、`Stop` 停止按钮；右栏 `Preview` 内嵌 Iframe（含桌面/手机视口切换、刷新、独立新窗口打开）。
* **验收标志**：输入一句话需求，左栏滚动展示写文件与构建步骤，右栏刷出可交互的真实网页；关闭重进或沙箱重置后自动恢复现场。

---

### 阶段 M2：补齐完整 P0 功能（多智能体 SOP + BaaS 持久化 + 白盒工具 + 报错自愈）
**目标**：在已跑通的 M1 骨架上挂载全部 P0 规格能力。

1. **升级完整四角色 SOP 与 `Plan` 模式**（`src/lib/agents/`）
   * 接入 `Mike (Team Leader)`、`Emma (PM)`、`Bob (Architect)` 角色接力流与分步增量落库；
   * 前端 Composer 增加 `Build / Plan` 切换（`Plan Card` 支持“提意见修订”与“确认构建”）、`Team / Engineer Mode` 切换及 `@角色` 点名直达。
2. **打通生成应用的真实云端持久化与多应用隔离（第二层持久化）**
   * 实现 `/api/baas/[projectId]/[collection]` 与 `[recordId]` 网关（含 `OPTIONS` 跨域预检、按 `projectId` 严格绑定的 HMAC 项目令牌 `VITE_ATOMS_PROJECT_TOKEN` 校验与 IP 限流，防止跨应用数据读写）；同步更新 `atomsDB` 按 `projectId` 隔离本地离线存储键名，并为工作台预览及发布 `<iframe>` 显式配置 `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"` 属性加固；
   * 右栏上线 **`Database` 面板**（查看集合记录、手动新增测试数据、删除/清空）。
3. **补齐右栏检视面板与跨源通信闭环**
   * **`Code` 面板**：文件树检索 + 变更文件高亮 + Monaco 在线改代码保存触发 HMR；
   * **`Terminal` 与 `Console` 面板**：对接 `/api/projects/[id]/sandbox/logs` 增量终端日志与 `atoms-inspector.js` 转发的浏览器控制台输出及路由地址栏同步；
   * **`Issue Report -> Resolve` 自愈条**：捕获 Vite 编译错误浮层与运行时报错，一键交由 `Alex` 自动修 Bug。
4. **交付导出与静态托管上线能力（方案 B：Vite Build + Vercel Blob）**
   * 引入 `@vercel/blob` 并开通 Vercel Blob（配置 `BLOB_READ_WRITE_TOKEN`），在 `projects` 表扩展 `published_url`、`published_version`、`published_at` 字段；
   * 实现 `POST /api/projects/[id]/publish`（`maxDuration = 180`）：在沙箱内临时写入生产态 `.env.production`（含 `VITE_ATOMS_BAAS_URL` 与 `VITE_ATOMS_PROJECT_TOKEN`），执行 `npx vite build --base=./` 构建静态产物 `dist/`，剥离开发探针 `/atoms-inspector.js` 引用后上传 `dist/**` 至 Vercel Blob（路径 `published/${projectId}/v${version}/...`），清理 `.env.production` 并落库 `published_url` / `published_version` / `published_at` / `is_published = true`；
   * 实现 `DELETE /api/projects/[id]/publish` 取消发布并清理 Blob 静态资源（`DELETE /api/projects/[id]` 同步清理）；
   * 实现独立分享页 `/p/[id]`：在全屏安全沙箱 `<iframe>` 中直接加载 Vercel Blob CDN 的 `published_url`（完全脱离 Vercel Sandbox、零冷启动、零 Sandbox CPU 配额消耗，同时业务数据继续直连 Cloud BaaS 持久化），并完成右上角 **`Export ZIP`**（本地 `localStorage` 零配置可用）及首页精选启动模板。

---

### 阶段 M3：点亮 P1 衍生能力与 Vercel 线上部署
**目标**：完成高辨识度衍生特性并上线公网。

1. **衍生能力 ①：`Design` 可视化点选微调 + 主题一键换肤**
   * 激活预览栏“点选元素”开关，通过 React Fiber `_debugSource` 提取精确 `sourceFile:sourceLine` 挂载到左栏输入框做局部修改；上线预设主题色板与圆角切换器并支持一键固化。
2. **衍生能力 ②：`Versions` 版本时光机 + `Discover` 广场一键 `Remix`**
   * 上线版本抽屉（区分只读预览旧版与 `Restore` / 消息旁 `Revert` 安全回滚）与 `/discover` 作品广场一键 `Remix`。
3. **Vercel 线上部署与全量回归**
   * 同步 Vercel 后台加密环境变量（`DATABASE_URL`、`BLOB_READ_WRITE_TOKEN`、`VERCEL_SANDBOX_SNAPSHOT_ID`、`LLM_*`、`APP_TOKEN_SECRET`、`CLIENT_COOKIE_SECRET`，其中 `VERCEL_OIDC_TOKEN` 由平台自动注入），按需绑定自定义二级域名，按 PRD Checklist 完成线上全链路验证。
