# Atoms Demo

一个基于多智能体协作与隔离沙箱的 AI Web 应用构建工作台：通过自然语言与虚拟研发团队（产品、架构、工程、统筹）协作，实时生成、预览、编辑并一键发布带云端数据持久化的可交互应用。

> 线上演示：https://atoms-demo-five.vercel.app

## 核心特性

- **多智能体状态机协作**：内置 `Mike`（Team Leader）、`Emma`（Product Manager）、`Bob`（Architect）、`Alex`（Engineer）四位角色，支持 `Team SOP` / `Engineer` 双模式、`@` 点名与自动纠偏转派、方案审批卡片、文档直写（`docs/*.md`），以及切换项目后的后台持续运行与自动重连。
- **隔离沙箱实时构建**：在 Vercel Sandbox（Node 22 MicroVM）中运行真实 Vite + React + Tailwind 环境，提供实时预览（桌面 / 平板 / 移动视口）、源码目录树与 Monaco 编辑器（支持 `Cmd/Ctrl+S` 保存触发 HMR）、Markdown 文档预览/下载、终端日志以及运行报错一键修复。
- **内置 Cloud BaaS 与一键发布**：为每个生成的应用提供按项目隔离的云端/本地双模存储（`atomsDB`）与在线数据库管理面板，支持导出 ZIP 与一键静态构建发布至 Vercel Blob（`/p/[id]` 隔离访问）。

## 技术栈

- **框架与语言**：Next.js 15 (App Router)、React 19、TypeScript、Tailwind CSS v3.4
- **AI 编排**：Vercel AI SDK (`ai@^4.3`)，兼容 OpenAI-Compatible（如 DeepSeek）与 Anthropic
- **执行与存储**：Vercel Sandbox (`node22`)、Neon Serverless Postgres + Drizzle ORM、Vercel Blob
- **编辑器与测试**：Monaco Editor、`react-markdown` + `remark-gfm`、Vitest、Zod

## 快速开始

### 1. 安装依赖

需要 Node.js 22+：

```bash
npm install
```

### 2. 配置环境变量

复制 `.env.example` 为 `.env.local` 并填入必填项：

```bash
cp .env.example .env.local
```

核心环境变量：

- `DATABASE_URL`：Neon Postgres 连接串
- `LLM_PROVIDER` / `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL`：大模型服务配置
- `APP_TOKEN_SECRET` / `CLIENT_COOKIE_SECRET`：随机生成的 32 字节以上密钥
- `VERCEL_OIDC_TOKEN`（或 `VERCEL_TOKEN` + `VERCEL_TEAM_ID` + `VERCEL_PROJECT_ID`）：Vercel Sandbox 鉴权
- `BLOB_READ_WRITE_TOKEN`（可选）：启用一键静态发布所需

> 若已关联 Vercel 项目，可执行 `vercel link && vercel env pull .env.local` 自动拉取云端凭证。

### 3. 推送数据库表并启动

```bash
npm run db:push
npm run dev
```

启动后访问 `http://localhost:3000`。

## 常用命令

| 命令 | 说明 |
| :--- | :--- |
| `npm run dev` | 启动本地开发服务器 |
| `npm run build` | 执行生产构建 |
| `npm run start` | 启动本地生产服务 |
| `npm test` | 运行 Vitest 单元测试 |
| `npm run typecheck` | 执行 `tsc --noEmit` 类型检查 |
| `npm run db:push` | 将 Drizzle Schema 推送到 Postgres |
| `npm run sandbox:snapshot` | 预构建带基础依赖的 Vercel Sandbox 快照（可选，用于加速冷启动） |
| `npm run smoke` | 运行数据库、LLM 与沙箱端到端冒烟检查 |

## 目录概览

```text
src/
├── app/                 # Next.js App Router 页面与 API Route Handlers
├── components/          # 首页、侧边栏、聊天流、Preview/Code/Database/Terminal 面板
├── config/              # 声明式配置层（Agent 角色元数据、职责与 System Prompts）
├── lib/
│   ├── agents/          # 分诊路由、多角色工具执行、状态机原语、工程师循环、后台运行态注册表
│   ├── db/              # Drizzle ORM Schema 与 Neon Pool 封装
│   ├── infra/           # 基础设施端口与适配器层（Sandbox / ArtifactStorage / RunStore）
│   ├── publish/         # Option B 静态构建与发布编排
│   ├── sandbox/         # SandboxManager、写保护、文件过滤、模板镜像
│   └── security/        # Edge 匿名 Cookie、HMAC 令牌、BaaS 鉴权与限流
└── types/               # 共享前后端与 SSE 协议类型
tests/                   # Vitest 单元测试套件
docs/                    # Spec 与项目设计文档
```

## 项目文档

- [项目说明与后续规划](./docs/project-summary.md)
- [需求规格说明书 (PRD)](./docs/requirements.md)
- [系统架构设计](./docs/design.md)
- [里程碑实施计划](./docs/implementation-plan.md)
