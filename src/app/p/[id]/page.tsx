import Link from 'next/link';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { ExternalLink, Globe, Sparkles } from 'lucide-react';
import { getDb } from '@/lib/db';
import { projects } from '@/lib/db/schema';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

export default async function PublishedProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ bare?: string }>;
}) {
  const { id } = await params;
  const { bare } = await searchParams;
  const isBare = bare === '1' || bare === 'true';

  if (!uuidSchema.safeParse(id).success) {
    return (
      <div className="min-h-screen bg-[#111114] text-zinc-200 flex items-center justify-center p-6">
        <div className="rounded-xl border border-zinc-800 bg-[#18181b] p-6 max-w-md text-center space-y-3">
          <h1 className="text-base font-semibold">无效的项目链接</h1>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300"
          >
            返回 Atoms 工作台
          </Link>
        </div>
      </div>
    );
  }

  const db = getDb();
  const [project] = await db
    .select({
      id: projects.id,
      title: projects.title,
      isPublished: projects.isPublished,
      publishedUrl: projects.publishedUrl,
      publishedVersion: projects.publishedVersion,
    })
    .from(projects)
    .where(eq(projects.id, id))
    .limit(1);

  if (!project || !project.isPublished || !project.publishedUrl) {
    return (
      <div className="min-h-screen bg-[#111114] text-zinc-200 flex items-center justify-center p-6">
        <div className="rounded-xl border border-zinc-800 bg-[#18181b] p-6 max-w-md text-center space-y-3">
          <Globe className="w-7 h-7 text-zinc-500 mx-auto" />
          <h1 className="text-base font-semibold">应用尚未发布或已下线</h1>
          <p className="text-xs text-zinc-400">
            请确认项目作者已在工作台点击 Publish 完成静态发布。
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 px-3.5 py-1.5 text-xs font-medium text-white"
          >
            前往 Atoms 创建应用
          </Link>
        </div>
      </div>
    );
  }

  const iframeSrc = `/api/published/${project.id}`;
  const standaloneHref = `/p/${project.id}?bare=1`;

  return (
    <div className="h-screen flex flex-col bg-[#111114] text-zinc-100">
      {!isBare && (
        <header className="h-11 shrink-0 border-b border-zinc-800 bg-[#18181b] px-4 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-white font-semibold shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-400" />
              Atoms
            </Link>
            <span className="text-zinc-600">/</span>
            <span className="font-medium text-zinc-100 truncate">
              {project.title}
            </span>
            {project.publishedVersion && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[10px] shrink-0">
                v{project.publishedVersion} · Live
              </span>
            )}
          </div>

          <a
            href={standaloneHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#1f1f23] hover:bg-zinc-800 px-2.5 py-1 text-zinc-200 transition-colors shrink-0"
          >
            <ExternalLink className="w-3 h-3" />
            独立窗口打开
          </a>
        </header>
      )}

      <main className="flex-1 min-h-0">
        <iframe
          src={iframeSrc}
          title={project.title}
          sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads"
          className="w-full h-full border-0 bg-zinc-950"
        />
      </main>
    </div>
  );
}
