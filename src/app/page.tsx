import { CheckCircle2, CircleDashed, Sparkles } from 'lucide-react';

const MILESTONES = [
  {
    id: 'M0',
    title: '基础设施与核心守卫就绪',
    status: 'ready',
    detail: 'Next.js 15 脚手架、写入守卫、快照过滤器、HMAC 验签、沙箱底座与冒烟测试',
  },
  {
    id: 'M1',
    title: '最小主流程贯通 (Walking Skeleton)',
    status: 'pending',
    detail: '单兵 Engineer 模式编码 + Vercel Sandbox 实时渲染 + 快照持久化',
  },
  {
    id: 'M2',
    title: '完整 P0 能力闭环',
    status: 'pending',
    detail: '四角色 SOP、Plan 审批、BaaS Database、Code/Terminal、自愈与 ZIP 导出',
  },
  {
    id: 'M3',
    title: 'P1 衍生亮点 & Vercel 线上部署',
    status: 'pending',
    detail: 'Design 点选微调 + 主题换肤 + Versions 时光机 + Discover Remix',
  },
] as const;

export default function HomePage() {
  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-2xl w-full rounded-2xl border border-zinc-800 bg-[#1f1f23] p-8 shadow-2xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-2 rounded-full bg-blue-500/15 px-3 py-1 text-xs font-medium text-blue-400">
            <Sparkles className="w-3.5 h-3.5" />
            Atoms Demo · Stage M0
          </div>
          <span className="text-xs text-zinc-400">Next.js 15 + Vercel Sandbox</span>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Turn ideas into products that sell
          </h1>
          <p className="text-sm text-zinc-400">
            M0 阶段已完成工程骨架、双模沙箱底座、安全守卫与测试套件构建。请配置{' '}
            <code className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-200">
              .env.local
            </code>{' '}
            后执行{' '}
            <code className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-200">
              npm run smoke
            </code>{' '}
            验证云资源连通性。
          </p>
        </div>

        <div className="space-y-3">
          {MILESTONES.map((item) => (
            <div
              key={item.id}
              className="flex items-start gap-3 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4"
            >
              {item.status === 'ready' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <CircleDashed className="w-5 h-5 text-zinc-500 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="text-sm font-medium text-zinc-100">
                  {item.id} · {item.title}
                </div>
                <div className="text-xs text-zinc-400 mt-1">{item.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
