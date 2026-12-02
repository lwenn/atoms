export interface StarterTemplate {
  id: string;
  title: string;
  badge: string;
  summary: string;
  prompt: string;
}

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: 'todo-kanban',
    title: '个人看板与待办管理',
    badge: '效率 · BaaS',
    summary: '支持 Todo / Doing / Done 三栏看板、分类筛选、优先级标记与统计卡片。',
    prompt:
      '做一个暗黑极简风个人任务看板应用（Todo / In Progress / Done 三栏），支持新增任务、标签优先级、按状态筛选、顶部完成率统计卡片，并使用 atomsDB("todos") 持久化保存任务。',
  },
  {
    id: 'finance-tracker',
    title: '收支记账与财务看板',
    badge: '图表 · BaaS',
    summary: '录入收支流水、自动汇总月度结余与分类柱状图对比。',
    prompt:
      '做一个个人收支记账与统计看板，支持录入收入/支出类型、分类标签、金额与备注，使用 Recharts 展示收支分类对比柱状图，并使用 atomsDB("transactions") 持久化流水记录。',
  },
  {
    id: 'light-crm',
    title: '轻量客户 CRM 工作台',
    badge: '业务 · BaaS',
    summary: '管理客户线索阶段、跟进记录、金额漏斗与搜索筛选。',
    prompt:
      '做一个轻量级客户关系管理 CRM 仪表盘，包含线索统计卡、客户阶段切换（Lead / Contacted / Proposal / Won）、搜索与新增客户表单，使用 atomsDB("customers") 持久化客户数据。',
  },
  {
    id: 'voting-wall',
    title: '产品需求投票墙',
    badge: '互动 · BaaS',
    summary: '访客提交功能建议、实时点赞投票与热门排序。',
    prompt:
      '做一个暗黑现代风格的产品功能需求投票墙，支持用户提交新想法、点击点赞投票、按最新或最热排序以及状态标签筛选，并使用 atomsDB("feedbacks") 云端持久化记录。',
  },
  {
    id: 'saas-landing',
    title: 'AI 工具 SaaS 落地页',
    badge: '营销 · 展示',
    summary: '高对比 Hero 区、核心能力网格、定价方案与交互式 FAQ。',
    prompt:
      '做一个现代暗黑科技感 AI 开发助手 SaaS 落地页，包含渐变 Hero 区域、3 栏核心能力亮点卡片、月付/年付切换定价表、交互式 FAQ 折叠面板以及预约试用弹窗。',
  },
];
