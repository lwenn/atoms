# Atoms Demo 系统架构与技术设计文档

> **关联文档**：[requirements.md](./requirements.md)  
> **架构定位**：基于 Next.js 15 全栈同构 + Vercel AI SDK 多智能体编排 + Neon Serverless Postgres 双层持久化 + **Vercel Sandbox (`@vercel/sandbox`)** 安全沙箱的全免费云原生 Web 应用生成平台

---

## 1. 总体架构设计 (System Architecture)

系统遵循 **“控制面与执行面物理隔离、状态落库与计算沙箱解耦”** 的设计原则，划分为四层架构：
1. **前端交互工作台层（Workspace UI）**：暗色双栏交互界面，左栏承载多智能体流式对话、方案审批卡与折叠工具步骤卡；右栏承载跨源预览 Iframe、点选与换肤设计器、Monaco 代码编辑器、内置数据库管理面板、沙箱终端与版本时光机。
2. **控制面与多智能体编排层（Control Plane & Multi-Agent Orchestrator）**：运行在 Next.js Node.js Runtime（与沙箱及 Neon Postgres 同区部署）中，负责匿名工作区隔离、调度 Mike/Emma/Bob/Alex 四角色有向 SOP 流水线、全链路中断与增量落盘、沙箱并发互斥唤醒及子应用 BaaS 网关代理。
3. **沙箱隔离执行面（Execution Data Plane - Vercel Sandbox）**：基于 Vercel 托管的 Firecracker MicroVM 安全隔离环境（`node22` 运行时），通过 `@vercel/sandbox` SDK 执行文件写入、后台服务进程管理与原生快照秒启，并通过 `sandbox.domain(5173)` 直接暴露免密 HTTPS 预览域名（`*.vercel.run`）。
4. **双层持久化存储层（Dual-Layer Persistence - Neon Serverless Postgres）**：基于连接池支持完整 ACID 事务，同时持久化主控平台状态（项目、角色消息、纯净源码快照 `snapshots`）与生成应用自身的业务集合记录（`app_records`）。

### 1.1 系统拓扑架构图

```mermaid
flowchart TB
    subgraph Browser ["浏览器客户端 (Split-Pane Web UI + HttpOnly atoms_client_id)"]
        ChatUI["左栏：多角色消息流 / Plan 审批卡 / 折叠步骤卡 / Stop"]
        RightTabs["右栏：Preview / Design / Code / Database / Terminal / Versions"]
        PreviewIframe["跨源预览 Iframe (sandbox 属性隔离 + head 首部注入 atoms-inspector.js)"]
        PublicIframe["已发布独立分享页 /p/[id] (sandboxed Iframe 直连 Blob CDN)"]
        RightTabs --> PreviewIframe
    end

    subgraph Vercel ["主控服务端 — Next.js 15 App Router (Vercel Functions)"]
        ChatAPI["/api/chat (SSE 流式编排, maxDuration=300s, 260s 软截止保护)"]
        Orchestrator["Multi-Agent SOP 编排器 (Mike -> Emma -> Bob -> Alex)"]
        SandboxMgr["SandboxManager (OIDC 鉴权 / Base Snapshot 秒启 / 原子锁唤醒 / 写入守卫)"]
        ProjectAPI["/api/projects/* (CRUD / Publish 打包发布 / 版本回滚 / Remix / 日志)"]
        BaaSAPI["/api/baas/[projectId]/[collection](/[recordId])<br/>(CORS OPTIONS + HMAC 验签 + IP 限流)"]

        ChatAPI --> Orchestrator
        Orchestrator --> SandboxMgr
    end

    subgraph External ["外部基础设施与存储服务"]
        LLM["大模型 API 服务<br/>(@ai-sdk/openai-compatible / Anthropic)"]
        Postgres[("Neon Serverless Postgres (WebSocket Pool)<br/>projects / messages / snapshots / app_records")]
        BlobCDN[("Vercel Blob CDN<br/>published/{projectId}/v{version}/* (脱离沙箱静态托管)")]
        subgraph VercelSandbox ["Vercel Sandbox (Firecracker MicroVM / node22)"]
            SbxControl["@vercel/sandbox 管控与文件/命令接口"]
            ViteApp["Vite Web 服务 (:5173, sandbox.domain(5173))<br/>预置语义化主题 + 双模 atomsDB 客户端"]
        end
    end

    ChatUI <-->|"SSE 事件流 + AbortSignal 中断"| ChatAPI
    RightTabs <-->|"REST (文件保存 / Publish / 版本恢复 / 数据调试 / 日志)"| ProjectAPI
    PreviewIframe <-->|"postMessage 双向协议 (点选源码定位 / 路由同步 / Console / 编译报错)"| RightTabs
    PreviewIframe <-->|"HTTPS + WSS(:443) 直连 (*.vercel.run)"| ViteApp
    PublicIframe -->|"HTTPS 直连静态产物 (免唤醒沙箱)"| BlobCDN
    ViteApp <-->|"X-Atoms-App-Token 读写业务数据"| BaaSAPI
    BlobCDN <-->|"X-Atoms-App-Token 读写业务数据"| BaaSAPI

    Orchestrator <-->|"Streaming + Tool Calling"| LLM
    Orchestrator <-->|"分阶段增量持久化消息与快照"| Postgres
    ProjectAPI <--> Postgres
    ProjectAPI -->|"vite build 产物上传 / 删除"| BlobCDN
    BaaSAPI <--> Postgres
    SandboxMgr <-->|"@vercel/sandbox SDK (VERCEL_OIDC_TOKEN)"| SbxControl
    SbxControl --> ViteApp
```

---

## 2. 技术选型与决策依据 (Tech Stack & Justification)

### 2.1 核心技术栈总览

| 层级 | 选型方案 | 核心用途与选型理由 |
| :--- | :--- | :--- |
| **全栈主框架** | **Next.js 15 (App Router, Node.js Runtime) + TypeScript** | 前后端单仓同构、共享类型契约，原生契合 Vercel 零配置免费部署 |
| **UI 与工作台组件** | **Tailwind CSS + shadcn/ui + Lucide Icons** | 精准还原 Atoms 暗色视觉规范（`#18181b` / `#1f1f23`）与高密度工具栏交互 |
| **双栏与代码编辑** | **`react-resizable-panels` + `@monaco-editor/react`** | 丝滑实现左右可拖拽双栏布局，以及在线源码检索、差异高亮与手动编辑保存 |
| **源码打包导出** | **`jszip` + `file-saver`** | 将当前版本纯净源码树一键打包为离线自包含可运行的标准 `.zip` 工程包 |
| **AI 编排框架** | **Vercel AI SDK (`ai`, `@ai-sdk/openai-compatible`, `@ai-sdk/anthropic`, `@ai-sdk/react`)** | 开源免费（Apache-2.0）；使用 `createOpenAICompatible` 标准对接 `/v1/chat/completions` 接口，无缝兼容 DeepSeek、混元、OpenAI 等全部模型，规避 `/v1/responses` 协议不兼容问题 |
| **沙箱运行时** | **Vercel Sandbox (`@vercel/sandbox`, `node22` MicroVM)** | Hobby 免费额度含 5 CPU-hours / 420 GB-hours / 5,000 次创建 / 15GB Snapshot；线上自动 OIDC 鉴权零密钥配置，内置 `sandbox.domain(5173)` 免密直连预览 |
| **静态发布托管** | **Vercel Blob (`@vercel/blob`)** | **方案 B 发布载体**：将 `vite build` 后的静态产物上传至 Vercel Blob CDN，使已发布应用 `/p/[id]` 完全脱离沙箱秒开运行，不消耗 Sandbox 并发与 CPU 额度 |
| **云端数据库与 ORM** | **Neon Serverless Postgres (`Pool`) + `drizzle-orm/neon-serverless`** | Vercel Marketplace 一键免费开通；采用 `@neondatabase/serverless` WebSocket `Pool` 驱动，零二进制体积负担且完整支持 `db.transaction()` ACID 交互式事务 |
| **线上部署平台** | **Vercel (Hobby 免费版，同区自动协同) + 自定义二级域名** | 0 成本上线；Next.js Functions、Vercel Sandbox 与 Neon Postgres 同区毫秒级互联；绑定自定义域名消除默认域名国内 DNS 阻断 |

### 2.2 后端语言与沙箱选型决策
* **选定 `TypeScript (Next.js 全栈)`**：`@vercel/sandbox` 官方一等公民为 TypeScript/Node.js SDK，无需拆分异构后端或处理跨域；Vercel AI SDK 在前后端流式状态同步（步骤卡、文件流）上的开发效率最高；线上部署自动通过 `VERCEL_OIDC_TOKEN` 与沙箱通信，实现零成本、零额外云厂商密钥的端到端闭环。

---

## 3. 核心模块详细设计 (Detailed Module Design)

### 3.1 多智能体 SOP 编排引擎 (`src/lib/agents/`)

采用**有向状态机流水线（Directed SOP Pipeline）**，确保首字 `< 2s` 极速响应、各角色独立增量落盘，并支持 `Plan` 修订、`@角色` 点名与中途安全中断：

```mermaid
sequenceDiagram
    actor User as 用户
    participant UI as 前端工作台
    participant Orch as SOP 编排器 (/api/chat)
    participant Mike as Mike (Team Leader)
    participant Emma as Emma (PM)
    participant Bob as Bob (Architect)
    participant Alex as Alex (Engineer)
    participant Sbx as Vercel Sandbox (node22)
    participant DB as Neon Postgres

    User->>UI: 提交指令 (Build/Plan, Team/Engineer, 可选 @角色)
    UI->>Orch: POST /api/chat (建立 SSE + 绑定 AbortSignal)
    Orch-->>UI: <200ms 立即推送 agent-start 状态帧 + 开启 15s 心跳

    alt Plan 模式 (plan_create 或 plan_revise)
        Orch->>Mike: 生成或根据反馈修订结构化方案 JSON
        Mike-->>UI: 流式推送 Plan Card (status: pending)
        Orch->>DB: 落库 Mike 方案消息，安全闭合本轮 SSE 流
    else Build 模式 / 已点击确认方案 (plan_approve) / 报错修复 (resolve_error)
        par 后台并行预热沙箱 (不阻塞前期规划流)
            Orch->>Sbx: ensureReady() (复用存活实例或原子锁水合恢复)
        and 角色接力规划 (Team Mode 且未直接 @Alex 时)
            Orch->>Mike: 输出任务拆解与交接简报
            Mike-->>UI: 推送 [Mike | Team Leader] 消息
            Orch->>DB: 增量落库 Mike 消息
            Orch->>Emma: 提炼用户故事、模块边界与交互规则
            Emma-->>UI: 推送 [Emma | Product Manager] 消息
            Orch->>DB: 增量落库 Emma 消息
            Orch->>Bob: 设计文件树、数据集合契约与语义化主题约束
            Bob-->>UI: 推送 [Bob | Architect] 架构卡
            Orch->>DB: 增量落库 Bob 消息
        end

        Orch->>Sbx: await 沙箱就绪句柄
        Orch->>Alex: 注入架构蓝图 + 源码目录摘要 + 点选/报错上下文
        loop 多步编码与构建自愈循环 (maxSteps <= 12, 监听 AbortSignal & 260s 软截止)
            Alex->>Sbx: Tool: writeFiles / readFile / deleteFile / runCommand / verifyBuild
            Sbx-->>Alex: 返回命令结果与 Vite / tsc 诊断信息
            Alex-->>UI: 实时推送 tool-step 与 terminal-chunk 事件
        end

        Orch->>Sbx: 过滤采集纯净源码树 (排除 node_modules/.env*)
        Orch->>DB: 事务写入 snapshots (Version N+1, changed_files) & Alex 消息
        Orch-->>UI: 推送 version-created 卡片 + sandbox-ready 预览刷新事件
    end
```

#### 1. 流控中断 (`Stop`)、并发互斥与软超时保护
* **项目级并发互斥**：开始执行 `/api/chat` 时通过数据库原子条件更新 `projects.generation_status = 'running'`（带过期时间戳兜底），阻止多标签页同时向同一沙箱并发写代码。
* **组合中断信号 (`AbortSignal`)**：构造 `const signal = AbortSignal.any([req.signal, AbortSignal.timeout(260_000)])` 透传至 `streamText({ abortSignal: signal })` 与每个沙箱工具内部：
  * 当用户点击前端 `Stop` 断开连接，或复杂任务运行至 **260 秒软截止线**（预留 40 秒安全窗口，避免触发 Vercel 300 秒硬强杀）时，立即中止后续大模型与工具调用；
  * `finally` 块自动从沙箱采集当前已落盘的有效代码保存为阶段性快照，将已完成的消息标记写入数据库，并释放 `generation_status = 'idle'`。
* **`@角色` 定向路由**：当解析到用户输入前缀含 `@Emma`、`@Bob` 或 `@Alex` 时，编排器跳过无关前置角色，直接路由至被点名智能体执行响应。

#### 2. `Alex` 沙箱工具集定义 (`Agent Tools`)
| 工具名 | 参数签名 | 核心行为 |
| :--- | :--- | :--- |
| `writeFiles` | `files: Array<{ path: string; content: string }>` | 经过写入守卫校验后批量写入 `/vercel/sandbox/`，单次 RPC 完成多文件更新 |
| `readFile` | `path: string` | 按需读取沙箱内指定源码文件 |
| `deleteFile` | `path: string` | 删除废弃业务组件文件（禁止删除受保护底座文件） |
| `runCommand` | `command: string` | 安装额外 npm 包或执行脚本，输出同步追加至 `/tmp/atoms-terminal.log` |
| `verifyBuild` | 无参数 | 在沙箱内执行 `npx tsc --noEmit` 并读取最新 Vite 构建状态，发现编译错误立即返回精确堆栈供当轮自愈 |

---

### 3.2 Vercel Sandbox (`@vercel/sandbox`) 沙箱集成与极速预热设计 (`src/lib/sandbox/`)

#### 1. 认证与端口暴露接入流程（零成本 Hobby 额度守卫）
1. **认证机制**：
   * **线上部署**：Vercel Functions 运行环境自动注入并轮换 `VERCEL_OIDC_TOKEN`，`@vercel/sandbox` 零配置免密认证。
   * **本地开发**：执行 `vercel link && vercel env pull` 拉取短期 OIDC Token（12 小时有效期），或在 `.env.local` 配置长期 `VERCEL_TOKEN` + `VERCEL_PROJECT_ID` + `VERCEL_TEAM_ID`。
2. **端口暴露与额度预算控制**：
   * 调用 `Sandbox.create({ ports: [5173], timeout: env.VERCEL_SANDBOX_TIMEOUT_MS, ... })` 启动 MicroVM，默认超时设为 **15 分钟（`900,000ms`）**（Hobby 上限 45 分钟 / 同时最多 10 个并发沙箱），在闲置后自动休眠释放 `420 GB-hours` 月度内存配额。
   * 调用 `sandbox.domain(5173)` 直接获取免密 HTTPS 公网预览域名（`https://*.vercel.run`），浏览器跨源 `<iframe>` 可无障碍加载 HTML、ES Module 与 `wss://` 热更新连接。

#### 2. 标准底座 `vite.config.ts` 与核心文件写入守卫 (`Write Guard`)
为解决 Vite 5.4+/6 的 DNS Rebinding 域名拦截、HTTPS 反向代理 HMR WebSocket 端口错配以及点选源码行定位需求，底座强制预置如下 `vite.config.ts`：
```typescript
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()], // 开发态默认生成 JSX Fiber _debugSource (fileName & lineNumber)
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true, // 放行 *.vercel.run 动态子域名访问
    hmr: {
      protocol: 'wss',
      clientPort: 443,  // 适配 HTTPS(:443) 反向代理网关
    },
  },
});
```
* **写入守卫 (`SandboxManager.writeFiles`)**：后端在向沙箱写入 AI 生成的文件前自动执行校验——禁止删除或覆盖 `public/atoms-inspector.js`、`src/lib/atomsDB.ts`，若 AI 修改了 `vite.config.ts` 或 `index.html`，自动合并补全上述 `server` 代理块及 `<head>` 首部的 `<script src="/atoms-inspector.js"></script>`。

#### 3. Base Snapshot 极速预热方案（节省 5 CPU-hours 月度活跃 CPU 额度）
* **预构建底座快照 (`npm run sandbox:snapshot`)**：通过 `scripts/create-base-snapshot.ts` 启动临时 `node22` 沙箱，写入 `BASE_TEMPLATE_FILES` 并执行 `npm install`，随后调用 `sandbox.snapshot({ expiration: 0 })` 生成永久底座快照 ID（`VERCEL_SANDBOX_SNAPSHOT_ID`，占用 Hobby 免费 15GB Snapshot 空间约 ~180MB）。
* **秒级创建与极低 CPU 消耗**：配置 `VERCEL_SANDBOX_SNAPSHOT_ID` 后，业务请求通过 `Sandbox.create({ source: { type: 'snapshot', snapshotId }, ports: [5173] })` 秒级拉起已带完整 `node_modules` 的实例，通过 `sandbox.runCommand({ cmd: 'sh', args: ['-c', 'npm run dev > /tmp/atoms-terminal.log 2>&1'], detached: true })` 后台启动 Vite；若未配置快照 ID 则自动回退执行 `npm install --no-audit --no-fund`。

#### 4. 纯净源码采集与并发安全水合锁（Auto-Hydration Lock）
* **黑名单过滤采集**：从沙箱采集快照时，仅收集源码与配置文件，**强制排除** `node_modules/`、`dist/`、`.git/`、`.vite/`、`/tmp/`、`**/.env*`（**严禁将沙箱内的 `VITE_ATOMS_PROJECT_TOKEN` 采入 `snapshots`，从根源杜绝 `Remix` 克隆导致跨项目篡改数据**）以及 `> 256KB` 二进制文件，单版本快照上限 `5MB`。
* **数据库原子唤醒锁**：当历史项目在工作台触发 `POST /api/projects/[id]/sandbox/wake`（仅用于工作台编辑与预览恢复；已发布页 `/p/[id]` 直接加载 Vercel Blob 静态产物，不唤醒沙箱）时，先执行原子抢锁 SQL：
  ```sql
  UPDATE projects
  SET sandbox_status = 'waking', sandbox_updated_at = NOW()
  WHERE id = $1
    AND (sandbox_status != 'waking' OR sandbox_updated_at < NOW() - INTERVAL '90 seconds')
  RETURNING *;
  ```
  仅抢锁成功的请求调用 Vercel Sandbox 创建新实例（从 Base Snapshot 秒启）并灌入最新 `Snapshot` 代码；其余并发请求轮询等待 `sandbox_status = 'ready'` 后直接复用同一 `preview_url`，彻底防止并发访问引发沙箱创建雪崩与并发配额耗尽。

#### 5. 静态构建发布与多维度隔离架构（方案 B：Vite Build + Vercel Blob）
1. **脱离沙箱的真实构建上线流程 (`POST /api/projects/[id]/publish`)**：
   * 仅项目归属 `client_id` 可调用，确保沙箱就绪并同步最新快照代码后，在沙箱内临时写入生产态 `.env.production`（仅含 `VITE_ATOMS_BAAS_URL` 与当前项目专属 `VITE_ATOMS_PROJECT_TOKEN`）；
   * 执行 `npx vite build --base=./` 构建静态产物至 `dist/`，剥离 `dist/index.html` 中开发态探针 `<script src="/atoms-inspector.js"></script>`，并将 `dist/**` 上传至 Vercel Blob（前缀 `published/${projectId}/v${version}/...`）；
   * 构建结束后立即删除沙箱内 `.env.production` 并清理 `dist/`（同时保证快照采集不泄露令牌），在事务/更新中落库 `published_url`、`published_version`、`published_at` 与 `is_published = true`。取消发布（`DELETE /api/projects/[id]/publish`）或删除项目时同步清理对应 Blob 资源。
2. **多用户、多应用运行/网络/数据四重隔离边界**：
   * **多用户访问隔离（免登录工作区）**：通过 `middleware.ts` 签发的 HMAC HttpOnly Cookie `atoms_client_id` 隔离个人项目读写权限；后续接入正式账号系统时只需将 `getRequestClientId()` 替换为登录 `userId` 即可平滑升级。
   * **计算与网络隔离**：开发期每个应用独占一个 Vercel Sandbox（Firecracker MicroVM）与独立子域名 `sb-<id>.vercel.run`，互不可见本地进程/文件（后续可按需启用 `networkPolicy` 限制非白名单公网出网）；主平台敏感密钥严禁进入沙箱与构建产物。
   * **浏览器与 `<iframe>` 隔离**：工作台预览窗与发布页 `/p/[id]` 的 `<iframe>` 统一启用 `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"`（阻断顶层页面劫持跳转）；无论 `*.vercel.run` 还是 Vercel Blob CDN 域名均与主站跨源，无法读取主站 HttpOnly Cookie，且离线 `atomsDB` 按 `projectId` 隔离 `localStorage` 存储键。
   * **多应用业务数据隔离**：`/api/baas/[projectId]/[collection]` 强制校验请求头 `X-Atoms-App-Token` 与路径 `projectId` 的 HMAC 绑定关系，配合单项目配额限制与 IP 写限流，彻底杜绝应用 A 越权读写应用 B 的 `app_records`（后续可进一步按独立 `*.vercel.app` 部署或 Neon Branch 扩展为物理分库）。

---

### 3.3 双层数据持久化与数据库 Schema 设计 (`src/lib/db/schema.ts`)

#### 1. 实体关系图 (ER Diagram)

```mermaid
erDiagram
    PROJECTS ||--o{ MESSAGES : "ON DELETE CASCADE"
    PROJECTS ||--o{ SNAPSHOTS : "ON DELETE CASCADE"
    PROJECTS ||--o{ APP_RECORDS : "ON DELETE CASCADE"
    PROJECTS |o--o{ PROJECTS : "remixed_from_id (ON DELETE SET NULL)"

    PROJECTS {
        uuid id PK
        varchar client_id "匿名访客 HttpOnly Cookie 标识 (索引)"
        varchar title "项目标题"
        text description "项目简介"
        varchar workflow_mode "build | plan"
        varchar agent_mode "team | engineer"
        jsonb theme_config "{ palette: string, radius: string }"
        varchar active_sandbox_id "当前关联的 Vercel Sandbox 实例 ID"
        text preview_url "当前免密公网预览 URL"
        varchar sandbox_status "idle | waking | ready"
        varchar generation_status "idle | running"
        timestamp sandbox_updated_at "沙箱状态锁更新时间"
        int current_version "当前生效版本号 (默认 0)"
        boolean is_published "是否公开到 Discover 与 /p/[id]"
        text published_url "Vercel Blob 静态发布入口 URL (方案 B, 可空)"
        int published_version "当前已发布版本号 (可空)"
        timestamp published_at "最近发布时间 (可空)"
        uuid remixed_from_id FK "二创来源项目 ID (可空, 一父对多子)"
        timestamp created_at
        timestamp updated_at
    }

    MESSAGES {
        uuid id PK
        uuid project_id FK
        varchar role "user | assistant | system"
        varchar agent_name "mike | emma | bob | alex | null"
        text content "Markdown 文本内容"
        jsonb plan_payload "{ status: pending|approved|revised, features, routes, collections }"
        jsonb tool_steps "折叠工具步骤数组 [{ id, tool, label, status, durationMs }]"
        int related_version "关联生成的 Version 编号 (可空)"
        timestamp created_at
    }

    SNAPSHOTS {
        uuid id PK
        uuid project_id FK "UNIQUE(project_id, version_number)"
        int version_number "递增版本号 1, 2, 3..."
        varchar summary "版本变更简述"
        jsonb changed_files "[{ path: string, type: added|modified|deleted }]"
        jsonb files "纯净源码键值映射 { 'src/App.tsx': '...' }"
        timestamp created_at
    }

    APP_RECORDS {
        uuid id PK
        uuid project_id FK "INDEX(project_id, collection, created_at)"
        varchar collection "业务集合名 (如 todos, customers, expenses)"
        jsonb data "业务实体 JSON 对象"
        timestamp created_at
        timestamp updated_at
    }
```

#### 2. 第二层持久化：`atomsDB` 云端/本地双模自适应 SDK
在子应用底座预置 `src/lib/atomsDB.ts`，统一返回扁平化实体格式 `{ id: string, ...data, createdAt: string, updatedAt: string }`：
* **在线云端模式（沙箱运行态）**：`SandboxManager` 在沙箱内部独立写入运行态 `.env.local`（包含 `VITE_ATOMS_BAAS_URL` 与由 `HMAC-SHA256(projectId, APP_TOKEN_SECRET)` 签发的 `VITE_ATOMS_PROJECT_TOKEN`）。`atomsDB` 自动携带 `X-Atoms-App-Token` 请求头访问主平台 `/api/baas/[projectId]/[collection]` 及 `/api/baas/[projectId]/[collection]/[recordId]`。
* **离线本地降级模式（`Export ZIP` 导出态）**：当用户通过 `Export ZIP` 下载源码包到本地执行 `npm install && npm run dev` 时，因本地无上述云端环境变量，`atomsDB` 自动检测并无缝切换至基于浏览器 `localStorage`（键名 `atoms_local_${collection}`，自动生成 UUID 与时间戳）的同签名异步 CRUD 驱动，确保导出的工程在本地 **100% 零配置独立可交互运行**。
* **CORS 与公开页防刷保护**：`/api/baas/...` 路由显式实现 `OPTIONS()` 预检响应（允许 `Origin: *`、`Headers: Content-Type, X-Atoms-App-Token`、`Methods: GET, POST, PATCH, DELETE, OPTIONS`），并内置基于客户端 IP 的滑动窗口写限流（`<= 30 次写操作/分钟`）及单项目配额限制（最多 `20` 个集合、合共 `1,000` 条记录、单条 `<= 64KB`）。

---

### 3.4 衍生能力与跨源通信详细方案

#### 1. 跨源 `<iframe>` 全功能探针协议 (`public/atoms-inspector.js`)
由于预览域名 `*.vercel.run` 与主控工作台跨源，`index.html` 的 `<head>` 首部第一行同步加载 `/atoms-inspector.js`（通信双方均校验消息结构与合法来源域名，且工作台侧纯文本渲染日志内容杜绝 XSS）：

| 方向 | 事件 `type` | 载荷与处理机制 |
| :--- | :--- | :--- |
| **父 -> 子** | `ATOMS_SET_INSPECT_MODE` | `{ enabled: boolean }`：开启/关闭鼠标悬停蓝色高亮框与点击拦截 |
| **父 -> 子** | `ATOMS_PREVIEW_THEME` | `{ paletteVars: Record<string, string>, radius: string }`：动态覆盖 `document.documentElement.style` 中的语义化 CSS 变量，毫秒级无刷新预览换肤 |
| **父 -> 子** | `ATOMS_NAVIGATE` | `{ path: string }`：调用 `history.pushState` 并派发 `PopStateEvent`，驱动子应用路由跳转 |
| **父 -> 子** | `ATOMS_RELOAD` | 无参数：子窗口调用 `window.location.reload()` 完成跨源强制刷新 |
| **子 -> 父** | `ATOMS_ELEMENT_SELECTED` | 提取目标 DOM 及 React 18 Fiber 节点 `__reactFiber$*._debugSource`，上报 `{ tagName, textSnippet, className, domPath, sourceFile, sourceLine }`，使 `Alex` 可一步精准定位组件文件与行号 |
| **子 -> 父** | `ATOMS_ROUTE_CHANGE` | 代理 `history.pushState / replaceState` 与 `popstate / hashchange`，实时同步当前路径至父窗口模拟地址栏 |
| **子 -> 父** | `ATOMS_CONSOLE_LOG` | 安全包装 `console.log / info / warn / error`（安全序列化防循环引用），实时流式填充右栏底部 `Console` 抽屉 |
| **子 -> 父** | `ATOMS_RUNTIME_ERROR` | 捕获阶段 `window.addEventListener('error', ..., true)` + `unhandledrejection` + `MutationObserver` 解析 `<vite-error-overlay>` Shadow DOM 编译报错，驱动左下角 **`Issue Report -> Resolve`** 自愈闭环 |

#### 2. 语义化主题换肤闭环 (`Theme Switcher`)
* **底座绑定**：脚手架 `src/index.css` 定义 `:root` 语义化变量（`--background`、`--foreground`、`--primary`、`--primary-foreground`、`--card`、`--border`、`--radius`），并在 `tailwind.config.js` 中映射为 `bg-primary`、`text-primary-foreground`、`rounded-lg` 等标准类名。
* **Prompt 强约束**：在 `Bob` 与 `Alex` 的 System Prompt 中明确规定主色调、强调按钮与卡片圆角必须使用上述语义化 Tailwind 类名，禁止硬编码具体色值类名。
* **一键固化**：点击“应用并保存主题”时，后端更新 `projects.theme_config` JSONB，同时重写 `src/index.css` 的 `:root` 变量块同步至沙箱与最新快照。

#### 3. 历史版本只读预览 vs `Restore` 回滚 vs `Remix` 二创
* **列表查询轻量化**：`GET /api/projects/[id]/versions` 仅返回 `version_number`、`summary`、`changed_files`、`created_at`（不查 `files` 大字段）；点击查看单个版本时调 `GET /api/projects/[id]/versions/[v]` 按需拉取该版本源码。
* **只读预览 vs 恢复 (`Restore` / `Revert`)**：点击“预览此版本”将目标版本代码临时同步至沙箱供预览查看（顶部展示“正在预览历史版本 Version K”提示条）；点击 `Restore` 或对话消息旁的 `Revert` 时，在事务中以 `Version K` 的 `files` 创建新快照 `Version N+1 (恢复自 Version K)` 并追加一条系统回滚消息，不物理删除任何历史记录。
* **原子 `Remix`**：在 `db.transaction()` 中新建归属当前访客 `client_id` 的新项目（记录 `remixed_from_id`），复制源项目最新纯净 `files` 快照作为新项目的 `Version 1`（可选复制源项目 `app_records` 作为初始示例数据），并自动签发全新的独立 `VITE_ATOMS_PROJECT_TOKEN`。

---

## 4. 后端 API 接口与流式协议规范 (API & Stream Contracts)

### 4.1 REST / SSE 路由总表

| 路由路径 | 方法 | 权限策略 | 核心职责说明 |
| :--- | :---: | :---: | :--- |
| `/api/projects` | `GET / POST` | 当前 `client_id` | 获取个人历史项目列表（含官方示例）/ 创建新项目 |
| `/api/projects/discover` | `GET` | 公开只读 | 获取内置模板及 `is_published = true` 的社区广场作品列表 |
| `/api/projects/[id]` | `GET / PATCH / DELETE` | 读：归属者或已公开<br/>写：仅归属 `client_id` | 获取项目详情（消息流 + 当前快照源码）/ 修改标题或发布状态 / 删除项目并销毁沙箱与发布产物 |
| `/api/projects/[id]/publish` | `POST / DELETE` | 仅归属 `client_id` | `POST` (`maxDuration=180`)：执行 `vite build` 并将静态产物上传至 Vercel Blob 持久化上线；`DELETE`：下线并清理 Blob 资源 |
| `/api/chat` | `POST (SSE)` | 仅归属 `client_id` | **多智能体 SOP 流式编排主入口**（支持 Plan 规划/修订/确认、Build、点选微调、`@角色`、报错自愈） |
| `/api/projects/[id]/sandbox/wake` | `POST` | 仅归属 `client_id`（编辑恢复） | 带数据库原子锁检测沙箱状态；若已销毁则自动从底座快照新建沙箱并水合最新源码（已发布页 `/p/[id]` 免唤醒直连 Blob CDN） |
| `/api/projects/[id]/sandbox/logs` | `GET` | 仅归属 `client_id` | 按 `?cursor=<byteOffset>` 增量读取沙箱内 `/tmp/atoms-terminal.log` 终端日志 |
| `/api/projects/[id]/files` | `PUT` | 仅归属 `client_id` | `Code` 面板手动保存文件或 `Design` 固化主题后，经写入守卫同步沙箱并生成新快照 |
| `/api/projects/[id]/versions` | `GET` | 仅归属 `client_id` | 获取项目 `Version 1..N` 历史版本摘要列表（排除 `files` 大列） |
| `/api/projects/[id]/versions/[v]` | `GET / POST` | 仅归属 `client_id` | `GET`：读取指定版本源码并支持临时加载预览；`POST`：执行 `Restore` 恢复为新版本 `Version N+1` |
| `/api/projects/[id]/remix` | `POST` | 任意访客 | 事务克隆目标公开项目（或自有项目）快照为归属当前 `client_id` 的新项目 |
| `/api/projects/[id]/records` | `GET / POST / PATCH / DELETE` | 仅归属 `client_id` | 供工作台右栏 `Database` 面板查询集合、手动新增测试数据、编辑/删除单条记录或清空集合 |
| `/api/baas/[projectId]/[collection]` | `GET / POST / OPTIONS` | `X-Atoms-App-Token` + IP 限流 | 子应用 BaaS 集合查询与新增记录接口（含完整 CORS 响应） |
| `/api/baas/[projectId]/[collection]/[recordId]` | `PATCH / DELETE / OPTIONS` | `X-Atoms-App-Token` + IP 限流 | 子应用 BaaS 单条记录更新与删除接口（含完整 CORS 响应） |

### 4.2 `/api/chat` 请求体与 SSE 事件帧契约 (`src/types/chat.ts`)

```typescript
// POST /api/chat 请求载荷
export interface ChatRequestPayload {
  projectId: string;
  prompt: string;
  workflowMode: 'build' | 'plan';
  agentMode: 'team' | 'engineer';
  action?: 'chat' | 'plan_approve' | 'plan_revise' | 'resolve_error';
  targetAgent?: 'mike' | 'emma' | 'bob' | 'alex';
  selectedElement?: {
    tagName: string;
    textSnippet: string;
    className: string;
    domPath: string;
    sourceFile?: string;
    sourceLine?: number;
  };
  errorContext?: {
    message: string;
    stack?: string;
    source?: 'vite-compile' | 'runtime';
  };
}

// SSE 服务端推送事件联合类型 (data: JSON\n\n)
export type ChatStreamEvent =
  | { type: 'agent-start'; messageId: string; agent: 'mike' | 'emma' | 'bob' | 'alex' }
  | { type: 'text-delta'; messageId: string; delta: string }
  | { type: 'plan-card'; messageId: string; plan: { features: string[]; routes: string[]; collections: string[] } }
  | { type: 'tool-step'; messageId: string; step: { id: string; tool: string; label: string; status: 'running' | 'done' | 'error'; durationMs?: number } }
  | { type: 'terminal-chunk'; chunk: string }
  | { type: 'sandbox-ready'; sandboxId: string; previewUrl: string }
  | { type: 'version-created'; versionNumber: number; summary: string; changedFilesCount: number }
  | { type: 'stopped'; savedPartialVersion?: number }
  | { type: 'error'; code: string; message: string };
```

---

## 5. 安全架构、密钥管理与线上部署规范

### 5.1 敏感凭证分层存储与安全红线

1. **服务端环境变量清单（本地存 `.env.local`，线上存 Vercel Encrypted Environment Variables，严禁提交 Git）**：
   ```env
   # 1. 云端 PostgreSQL 连接串 (Vercel Marketplace 关联 Neon 时自动注入)
   DATABASE_URL="postgresql://..."

   # 2. 大模型服务凭证 (@ai-sdk/openai-compatible 或 Anthropic)
   LLM_PROVIDER="openai-compatible"
   LLM_API_KEY="sk-..."
   LLM_BASE_URL="https://api.deepseek.com/v1"
   LLM_MODEL="deepseek-chat"

   # 3. Vercel Sandbox 凭证 (线上自动注入 OIDC; 本地运行 vercel link && vercel env pull)
   VERCEL_OIDC_TOKEN=""
   VERCEL_TOKEN=""
   VERCEL_TEAM_ID=""
   VERCEL_PROJECT_ID=""
   # 可选：通过 npm run sandbox:snapshot 生成的底座快照 ID
   VERCEL_SANDBOX_SNAPSHOT_ID=""
   VERCEL_SANDBOX_TIMEOUT_MS="900000"

   # 4. Vercel Blob 静态发布存储凭证 (Publish 方案 B 脱离沙箱静态托管)
   BLOB_READ_WRITE_TOKEN=""

   # 5. 安全签名密钥 (随机生成的 32 字节以上 Hex 字符串)
   APP_TOKEN_SECRET="replace_with_32_bytes_random_hex_1"
   CLIENT_COOKIE_SECRET="replace_with_32_bytes_random_hex_2"
   ```
2. **强制安全隔离护栏**：
   * **编译期阻断前端误引用**：所有环境变量均**不加** `NEXT_PUBLIC_` 前缀，`src/lib/env.server.ts` 首行声明 `import 'server-only'` 并用 Zod 严格校验。
   * **主平台与云沙箱物理隔离**：沙箱内部**绝不注入** `DATABASE_URL`、`LLM_API_KEY`、`VERCEL_TOKEN`、`BLOB_READ_WRITE_TOKEN` 或平台签名密钥；仅在沙箱内部 `.env.local` / 临时 `.env.production` 写入当前项目作用域的 `VITE_ATOMS_PROJECT_TOKEN`，且快照采集器强制排除 `.env*` 文件。
   * **前端 Iframe 沙箱与无感匿名归属保护**：Next.js `middleware.ts` 为首次访问的浏览器自动签发带 HMAC 签名的 HttpOnly Cookie `atoms_client_id`，所有写接口强制校验项目归属；公开路由 `/p/[id]` 强制校验 `is_published = true` 并通过带 `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"` 的 `<iframe>` 加载跨源静态产物，防止顶层跳转劫持。

### 5.2 Vercel 线上部署配置规范
1. **路由代码与 `vercel.json` 超时声明**：
   * 在 `src/app/api/chat/route.ts` 顶层显式导出 `export const maxDuration = 300; export const dynamic = 'force-dynamic';`（在 `wake/route.ts` 导出 `export const maxDuration = 120;`）。
   * 项目根目录保留默认同区配置的 `vercel.json`（与 Vercel Sandbox 及 Neon Postgres 同区毫秒级通信）：
     ```json
     {
       "$schema": "https://openapi.vercel.sh/vercel.json"
     }
     ```
2. **自定义域名绑定**：线上绑定自定义二级域名（CNAME 指向 `cname-china.vercel-dns.com`），提升国内网络访问主控工作台的稳定性。

---

## 6. 工程代码目录结构规划 (Directory Structure)

```text
atoms-demo/
├── docs/
│   ├── requirements.md              # 产品需求规格说明书 (PRD)
│   └── design.md                    # 系统架构与技术设计文档 (本文档)
├── sandbox-template/
│   └── template-files/              # 标准底座源码 (含 vite.config.ts, atoms-inspector.js, 双模 atomsDB.ts, 语义化 index.css)
├── scripts/
│   ├── create-base-snapshot.ts      # 一键构建 Vercel Sandbox 底座持久快照 (npm run sandbox:snapshot)
│   └── smoke-test.ts                # DB + LLM + Vercel Sandbox 连通性冒烟脚本 (npm run smoke)
├── tests/                           # 核心纯逻辑 Vitest 单元测试 (写入守卫 / 快照过滤 / 令牌验签 / 离线降级)
├── drizzle/                         # 数据库迁移 SQL 文件
├── src/
│   ├── middleware.ts                # 自动签发与校验 HttpOnly 匿名凭证 atoms_client_id
│   ├── types/
│   │   └── chat.ts                  # 前后端共享的请求载荷、SSE 事件流与实体类型契约
│   ├── app/
│   │   ├── page.tsx                 # 首页 (Hero Composer + Build/Plan & Team/Engineer 切换 + 精选模板)
│   │   ├── discover/page.tsx        # Discover 社区作品与模板广场页 (支持一键 Remix)
│   │   ├── project/[id]/page.tsx    # 核心双栏工作台页 (Chat + Preview/Design/Code/Database/Terminal/Versions)
│   │   ├── p/[id]/page.tsx          # Publish 独立纯净分享页 (校验 is_published + sandboxed Iframe 直连 Vercel Blob CDN)
│   │   └── api/
│   │       ├── chat/route.ts        # 多智能体 SSE 流式编排入口 (maxDuration=300, AbortSignal + 增量落库)
│   │       ├── projects/
│   │       │   ├── route.ts         # GET 个人项目列表 / POST 新建项目
│   │       │   ├── discover/route.ts
│   │       │   └── [id]/
│   │       │       ├── route.ts     # GET 详情 / PATCH 更新发布或标题 / DELETE 删除并释放沙箱与 Blob 资源
│   │       │       ├── publish/route.ts # POST vite build + 上传 Vercel Blob 静态上线 / DELETE 下线清理
│   │       │       ├── files/route.ts
│   │       │       ├── records/route.ts
│   │       │       ├── remix/route.ts
│   │       │       ├── sandbox/
│   │       │       │   ├── wake/route.ts   # 带数据库原子锁的沙箱唤醒与水合恢复 (maxDuration=120)
│   │       │       │   └── logs/route.ts   # 增量拉取 /tmp/atoms-terminal.log 终端日志
│   │       │       └── versions/
│   │       │           ├── route.ts        # GET 版本历史元数据列表 (不含大字段 files)
│   │       │           └── [v]/route.ts    # GET 单版本源码只读预览 / POST Restore 恢复为新版本
│   │       └── baas/[projectId]/[collection]/
│   │           ├── route.ts                # GET 列表 / POST 新增 / OPTIONS 预检
│   │           └── [recordId]/route.ts     # PATCH 更新 / DELETE 删除 / OPTIONS 预检
│   ├── components/
│   │   ├── home/                    # 首页 Composer、模式切换器、模板网格
│   │   ├── sidebar/                 # 全局左侧导航栏与匿名隔离的历史项目列表
│   │   ├── chat/                    # 多角色气泡、Plan 确认/修订卡、折叠步骤卡、Version 卡、Issue 自愈条
│   │   └── workspace/               # AppViewer(同步路由栏/视口切换/Console)、VisualInspector、ThemePicker、CodeEditor、DbViewer、TerminalView、VersionDrawer
│   └── lib/
│       ├── env.schema.ts            # Zod 环境变量 Schema (供服务端与 CLI 脚本共用)
│       ├── env.server.ts            # 带 server-only 保护的服务端环境变量读取模块
│       ├── db/                      # Neon Serverless Pool 连接实例与 Drizzle Schema/事务封装
│       ├── agents/                  # Mike / Emma / Bob / Alex 独立角色定义、语义化主题约束 Prompts 与 SOP 编排器
│       ├── sandbox/                 # @vercel/sandbox 封装、写入守卫、黑名单快照采集与底座文件集
│       └── security/                # 子应用 BaaS HMAC 验签、匿名 Cookie 签名与 IP 滑动窗口限流器
├── .env.example                     # 脱敏环境变量模板
├── drizzle.config.ts                # Drizzle Kit 配置
├── vercel.json                      # Vercel 部署配置
└── package.json
```
