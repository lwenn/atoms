import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/lib/db';
import { projects } from '@/lib/db/schema';
import { preparePublishedHtml } from '@/lib/publish/blob-helpers';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const uuidSchema = z.string().uuid();

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return new Response('Invalid project id', { status: 400 });
  }

  const db = getDb();
  const [project] = await db
    .select({
      id: projects.id,
      isPublished: projects.isPublished,
      publishedUrl: projects.publishedUrl,
    })
    .from(projects)
    .where(eq(projects.id, id))
    .limit(1);

  if (!project || !project.isPublished || !project.publishedUrl) {
    return new Response('Published app not found', { status: 404 });
  }

  const upstream = await fetch(project.publishedUrl, { cache: 'no-store' });
  if (!upstream.ok) {
    return new Response('Failed to load published bundle', { status: 502 });
  }

  const rawHtml = await upstream.text();
  const html = preparePublishedHtml(rawHtml, project.publishedUrl);

  const appOrigin = new URL(req.url).origin;
  let blobOrigin = 'https://*.public.blob.vercel-storage.com';
  try {
    blobOrigin = new URL(project.publishedUrl).origin;
  } catch {
    // keep wildcard fallback
  }

  const csp = [
    "default-src 'none'",
    `base-uri ${blobOrigin}`,
    `script-src 'unsafe-inline' 'unsafe-eval' ${blobOrigin} https:`,
    `style-src 'unsafe-inline' ${blobOrigin} https:`,
    'img-src * data: blob:',
    'font-src * data:',
    'media-src * data: blob:',
    `connect-src ${appOrigin}/api/baas/${id}/ ${blobOrigin} https:`,
    "frame-ancestors 'self'",
  ].join('; ');

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
      'Content-Security-Policy': csp,
    },
  });
}
