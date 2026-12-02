import { WorkspaceClient } from '@/components/workspace/WorkspaceClient';

export default async function ProjectWorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <WorkspaceClient key={id} projectId={id} />;
}
