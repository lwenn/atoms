# Atoms Demo 项目说明文档

> 线上体验：https://atoms-demo-five.vercel.app

---

## 一、实现思路、架构设计与关键取舍

### 1. 实现思路

项目整体采用 **Spec 驱动开发（Spec-Driven Development）**：在编码前先通过 [requirements.md](./requirements.md)（需求规格）、[design.md](./design.md)（系统设计）与 [implementation-plan.md](./implementation-plan.md)（里程碑拆解）对齐产品边界与架构契约，再按 `M0 → M1 → M2` 增量交付并同步维护项目文档与约束规范，避免 AI 辅助开发过程中出现架构漂移。

在产品主链路上，围绕 **「多智能体协作 + 隔离沙箱实时构建 + 云端数据与一键发布」** 展开：

1. **多角色协作体验**：模拟真实研发团队（`Mike` 统筹、`Emma` 产品、`Bob` 架构、`Alex` 工程），根据用户意图与 `@` 点名自动决定是直接对话、生成文档、先出方案，还是接力进入应用构建。
2. **白盒开发与自愈闭环**：左侧呈现团队思考、交接与构建步骤，右侧提供实时预览、源码编辑、数据库查看与终端日志；运行报错自动捕获并支持一键交给工程师修复。
3. **即建即用与轻量化发布**：为生成的应用内置持久化数据能力，支持一键导出源码或构建为可公开访问的静态网页。

### 2. 分层架构概览

当前代码库采用 **五层解耦架构**，将声明式配置、业务编排与云底座 SDK 清晰隔离：

```mermaid
flowchart TB
  subgraph UI["1. 展示层 (Presentation)"]
    Pages["src/app/* 页面 · src/components/* 工作台/侧边栏/编辑器"]
  end

  subgraph CFG["2. 声明式配置层 (Config)"]
    AgentsCfg["src/config/agents.ts<br/>角色元数据 · 职责边界 · System Prompts"]
  end

  subgraph API["3. 接入与安全层 (API & Security)"]
    Routes["src/app/api/** (chat / stream / stop / projects / baas / sandbox / publish)"]
    Sec["src/middleware.ts (Edge Cookie) · src/lib/security/ (HMAC Token / Rate Limit)"]
  end

  subgraph DOMAIN["4. 领域编排层 (Domain & Agents)"]
    Orch["src/lib/agents/ (router · mentions · roles · engineer · model · reasoning-fetch · run-registry)"]
    SbxBiz["src/lib/sandbox/ (manager · write-guard · file-filter · template-files) · src/lib/publish/"]
  end

  subgraph INFRA["5. 基础设施适配层 (Infra & DB)"]
    Providers["src/lib/infra/{sandbox,storage,runs}/<br/>Provider 接口 + Vercel/In-Memory 默认实现"]
    DB["src/lib/db/ (Neon Serverless Postgres + Drizzle ORM)"]
  end

  UI --> API
  UI -.角色徽章/名称.-> CFG
  API --> DOMAIN
  DOMAIN --> CFG
  DOMAIN --> INFRA
```

- **配置单一真源**：`src/config/agents.ts` 集中定义四个角色的元数据、职责边界与系统提示词，前端 UI 展示与后端 Agent 编排共享同一份配置。
- **底座接口解耦**：业务层仅依赖 `src/lib/infra/{sandbox,storage,runs}/` 暴露的 `SandboxProvider`、`ArtifactStorageProvider`、`RunStoreProvider` 抽象接口；整个代码库中只有 `vercel-sandbox-provider.ts` 与 `vercel-blob-provider.ts` 直接导入 `@vercel/sandbox` / `@vercel/blob`。

### 3. 技术选型与理由

| 层次 | 选型 | 选择理由 |
| :--- | :--- | :--- |
| **全栈应用框架** | **Next.js 15 (App Router) + TypeScript** | 前后端一体化部署、内置 Edge Middleware（处理匿名 Cookie 签名）与 Node Route Handlers（SSE 流式输出与 `after()` 后台保活），减少独立服务维护成本。 |
| **AI 编排层** | **Vercel AI SDK (`ai`) + OpenAI-Compatible / Anthropic** | 原生提供统一的 `streamText` / `generateText`、Zod 强类型 Tool Calling、多步执行与 `experimental_repairToolCall` 容错能力；配合 `reasoning-fetch.ts` 拦截层透传 `reasoning_content`，无缝兼容 DeepSeek/Qwen/Kimi 等思考模式模型与普通对话模型。 |
| **沙箱执行底座** | **Vercel Sandbox (Node 22 MicroVM) + Vite 6 + React 18 + SWC** | 提供安全隔离的瞬时微虚拟机运行不可信的 AI 生成代码，原生支持公网 HTTPS 预览域名与 OIDC 鉴权；沙箱内采用 `@vitejs/plugin-react-swc` 替代 Babel 插件，摆脱上游 `@babel/*` 依赖链抖动并加快 HMR 与构建速度。 |
| **数据与快照存储** | **Neon Serverless Postgres + Drizzle ORM** | 适配 Serverless 连接池与事务能力（用于生成锁、唤醒锁、原子落盘快照与消息）；JSONB 天然适合存储全量文件快照与动态 BaaS 文档，Drizzle 类型推导轻量直观。 |
| **静态托管发布** | **Vercel Blob** | 与现有部署生态零配置打通，天然带全球 CDN，适合低成本承载静态构建产物并按版本路径管理与清理。 |
| **工作台 UI** | **Tailwind CSS + Monaco Editor + `react-markdown`** | Tailwind 快速构建暗色 IDE 风格界面；Monaco 提供接近 VS Code 的 TSX/CSS 语法诊断与编辑体验；`react-markdown` + `remark-gfm` 统一支撑对话与文档预览。 |
| **质量保障** | **Vitest + Zod** | Vitest 启动极快，已覆盖 15 个测试文件 / 50 个单测（状态机、思考模式兼容、写保护、限流、Cookie/Token 鉴权、任务注册表等）；Zod 贯穿环境变量校验、API 入参校验与 LLM Tool Schema 约束。 |

### 4. 关键取舍

#### 产品与功能取舍

| 取舍方向 | 当前选择 | 暂缓 / 放弃 | 考量 |
| :--- | :--- | :--- | :--- |
| **用户准入** | 免登录匿名工作区（按浏览器隔离） | 注册登录、多端同步与团队权限 | 优先消除试用门槛、快速验证核心闭环，账号与配额管控后置。 |
| **交互与编辑方式** | 对话驱动 + 白盒代码编辑器 | Design 可视化点选修改与主题配置器 | 先保证“一句话生成可运行应用”的稳定性，再叠加精细化视觉微调。 |
| **文档与版本入口** | 文档与代码统一工作区展示；底层落库快照 | 独立知识库面板、前端版本 Diff 与回滚抽屉 | 避免功能入口过重，文档直接复用为研发上下文，版本 UI 按需补齐。 |
| **分发与生态** | 单人工作台 + 少量内置模板 + 公开分享链接 | 社区广场（Discover）与 Remix 二创 | 早期核心价值在于单项目生成质量，社区分发留作下一阶段增长杠杆。 |

#### 技术方案取舍

| 取舍方向 | 当前选择 | 暂缓 / 放弃 | 思考与权衡 |
| :--- | :--- | :--- | :--- |
| **多智能体编排** | 结构化 Tool 分诊 + 角色原生工具的有界状态机 | 固定写死的角色流水线，或关键词正则路由 | 规则路由面对复合自然语言极易误判；改为模型结构化分诊 + 角色通过 `handoffTo` / `writeDocument` 自主流转，并在工具层物理隔离非程序员的编码权限，以跳数与已访问集合防止死循环。 |
| **模型协议兼容** | `reasoning-fetch.ts` 零延迟缓存回传 `reasoning_content` + 可配置 `LLM_MAX_TOKENS` | 写死厂商私有开关参数或限定单一非思考模型 | 既对非思考模型零侵入透传，又能完整兼容 Thinking 模式下的多步 Tool Calling，避免硬编码厂商私有字段导致网关 400。 |
| **任务生命周期** | 后台异步解耦 + 事件回放重连 + 显式 Stop（`RunStoreProvider`） | 将 LLM 与沙箱生命周期直接绑定 HTTP 连接 | 避免切换对话即中断生成；当前默认使用进程内事件总线实现，多实例 Serverless 下自动降级 DB 轮询，后续可沿 `RunStoreProvider` 接口平滑替换为分布式队列。 |
| **沙箱与资源协同** | 文档/代码统一快照 + 沙箱按需并行预热 + SWC 模板 | 进入工作台即无条件常驻沙箱 | 纯讨论与写文档零沙箱开销，仅在进入编码阶段并行预热；模板采用 SWC 并对存量项目自动迁移，兼顾冷启动稳定性与算力成本。 |
| **发布与安全隔离** | 静态构建托管 + Opaque-Origin iframe + 项目级 HMAC BaaS | 为每个已发布应用长期维持沙箱容器或独立后端 | 静态产物部署至对象存储并剥离开发期探针脚本，配合无同源权限的隔离 iframe 与按项目签名的 BaaS 接口，以极低成本兼顾访问速度、跨应用安全隔离与基础持久化。 |

---

## 二、当前完成程度

### 已完成（主链路闭环 + 分层重构 + 稳定性加固）

- **多智能体协作与协议兼容**：支持 `Team`（多角色接力）与 `Engineer`（工程师直出）双模式、`@` 点名与自动纠偏转派、方案审批卡片、文档直接落盘、后台持续运行与切回重连；已打通 Thinking 模式多步 Tool Calling（`reasoning_content` 回传）与单次输出超长自动单文件拆分重试。
- **实时构建与白盒工作台**：隔离沙箱实时预览（桌面/平板/移动端视口）、目录树源码浏览与在线编辑保存（热更新）、Markdown 文档预览/下载、在线数据表增删改查、终端日志与控制台报错一键修复；沙箱模板已切换至 `@vitejs/plugin-react-swc` 并支持存量项目自动迁移。
- **交付能力**：内置云端/本地双模数据持久化（`atomsDB`）、一键导出 ZIP、一键静态发布与独立隔离访问页（`/p/[id]`），已完成 Vercel 生产部署。
- **配置与基础架构分层**：已完成角色配置声明式抽离（`src/config/agents.ts`）以及基础设施 Provider 接口抽象（`src/lib/infra/{sandbox,storage,runs}`），业务层与 API 路由零直接引用云厂商 SDK。

### 尚未完成与架构不足

1. **多云适配器与持久化运行时尚未落地**
   - 虽然已完成 `SandboxProvider`、`ArtifactStorageProvider`、`RunStoreProvider` 接口分层与 Vercel/In-Memory 默认实现，但尚未落地替代底座适配器（如 E2B / Daytona / S3 / R2 / Redis 分布式任务总线），数据库层（Neon + Drizzle）亦保持轻量化直连。
2. **长对话上下文压缩（Context Compaction）未做**
   - 目前跨轮次历史采用 `buildBoundedHistory` 硬截断滑动窗口（保留最近 8 条 / 10,000 字符），超长多轮对话容易丢失早期约束；后续需引入基于摘要的增量压缩机制。
3. **版本管理与回滚缺失**
   - 底层虽已保存历史快照，但尚未提供版本时间线查看、差异对比与一键回滚功能。
4. **可视化 Design 面板未做**
   - 暂不支持在预览中点选元素直接定向修改，以及可视化切换主题色与圆角。
5. **账号体系与多端同步未做**
   - 当前依赖匿名 Cookie，清理缓存或换设备后无法找回项目，也缺少用户级用量限制。
6. **社区广场（Discover）与 Remix 未做**
   - 尚未提供公开作品展示与一键克隆二创能力。
7. **生产级冷启动与分布式事件流未补齐**
   - 线上尚未配置基于最新 SWC 模板的预构建 `VERCEL_SANDBOX_SNAPSHOT_ID`（首次冷启动仍需 `npm install`）；多实例部署下后台任务事件流尚未接入分布式消息中间件。
8. **安全纵深防护与防滥用治理尚未完善**
   - 虽已具备路径穿越校验、受保护文件写拦截、匿名 Cookie/HMAC Token 与基础限流，但仍缺少针对 **Prompt Injection / `runCommand` 恶意命令执行** 的细粒度审计与命令白名单、**沙箱网络出站管控（防止挖矿/扫描/SSRF）**、**单用户并发沙箱与磁盘/时长硬配额**，以及公开静态页与 BaaS 接口的内容审核、单集合容量上限与严格 CSP 防护。

---

## 三、后续扩展规划与优先级判断

按 **「架构可扩展性 & 核心体验（P0） → 差异化交互 & 留存（P1） → 生态与商业化（P2）」** 排序：

### P0（最优先：补齐多底座落地、长对话稳定性与核心安全网）

1. **冷启动提速与持久化任务队列**
   - 生成并同步基于 SWC 模板的预构建基础沙箱快照（`VERCEL_SANDBOX_SNAPSHOT_ID`）实现秒级启动；沿 `RunStoreProvider` 接入分布式事件总线/工作流，支持多实例实时同步并突破单次请求超时限制。
2. **跨轮次上下文自动压缩（Context Compaction）**
   - 在 `projects` 表持久化 `contextSummary`，超过阈值时将早期对话滚雪球压缩为结构化摘要，替代硬截断滑动窗口，解决长对话失忆问题。
3. **版本历史与一键回滚（Versions & Restore）**
   - AI 改坏页面时用户最刚需的“后悔药”；底层快照数据已就绪，投入小、体验提升最直接。
4. **安全纵深防护与沙箱防滥用治理**
   - **注入与命令防护**：对用户输入与工具参数增加 Prompt Injection 检测与风险分级；为沙箱 `runCommand` 引入高危命令拦截/白名单（禁止提权、反弹 Shell、持续后台驻留等）与执行超时强杀。
   - **沙箱资源与网络隔离**：限制单客户端/单用户并发活跃沙箱数、空闲自动休眠回收、磁盘与进程数上限，并收紧沙箱出站网络策略（仅放行 npm 仓库等必要域名，防止被用于挖矿、代理或内网探测）。
   - **公开页与 BaaS 加固**：为 `/api/baas/*` 补齐单文档体积、集合条目数与存储总额度校验，为公开静态页 `/p/[id]` 增加严格 CSP 与恶意内容/钓鱼页基础审查机制。
5. **扩展多云/可替换适配器（基于现有 `src/lib/infra/` 分层）**
   - 按需补充 E2B/容器沙箱、S3/R2 对象存储等 Provider 实现，彻底解除云厂商锁定。

### P1（中期：建立核心产品差异化与留存）

6. **Design 面板（点选直改 + 语义主题切换）**
   - 补齐“对话生成 + 视觉微调”的完整体验，大幅降低局部 UI 调整的沟通成本。
7. **账号体系与资源配额**
   - 接入正式登录认证（支持认领原匿名项目），并补齐按用户的调用频次、沙箱时长与发布配额管控。

### P2（长期：生态分发与工程深化）

8. **Discover 作品广场与 Remix 二创**
   - 将优秀生成作品沉淀为可复用的公开模板库，形成内容与增长飞轮。
9. **质量评测体系与开发者工作流打通**
   - 建立自动化生成质量评测与可观测指标（编译通过率、耗时、成本），并逐步支持 GitHub 仓库导出、自定义域名及轻量后端能力扩展。
