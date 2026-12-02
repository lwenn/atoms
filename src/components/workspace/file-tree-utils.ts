export interface FileTreeNode {
  name: string;
  path: string;
  kind: 'folder' | 'file';
  children?: FileTreeNode[];
}

function sortTreeNodes(nodes: FileTreeNode[]): FileTreeNode[] {
  nodes.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'folder' ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
  for (const node of nodes) {
    if (node.children) {
      sortTreeNodes(node.children);
    }
  }
  return nodes;
}

export function buildFileTree(paths: string[]): FileTreeNode[] {
  const roots: FileTreeNode[] = [];
  const folderMap = new Map<string, FileTreeNode>();

  for (const rawPath of paths) {
    const clean = rawPath.trim().replace(/^\/+/, '');
    if (!clean) continue;
    const parts = clean.split('/').filter(Boolean);
    if (parts.length === 0) continue;

    let currentChildren = roots;
    let accumPath = '';

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      accumPath = accumPath ? `${accumPath}/${part}` : part;
      const isLast = i === parts.length - 1;

      if (isLast) {
        if (!currentChildren.some((n) => n.kind === 'file' && n.path === accumPath)) {
          currentChildren.push({
            name: part,
            path: accumPath,
            kind: 'file',
          });
        }
      } else {
        let folder = folderMap.get(accumPath);
        if (!folder) {
          folder = {
            name: part,
            path: accumPath,
            kind: 'folder',
            children: [],
          };
          folderMap.set(accumPath, folder);
          currentChildren.push(folder);
        }
        currentChildren = folder.children!;
      }
    }
  }

  return sortTreeNodes(roots);
}

export function collectFolderPaths(nodes: FileTreeNode[]): string[] {
  const out: string[] = [];
  for (const node of nodes) {
    if (node.kind === 'folder') {
      out.push(node.path);
      if (node.children) {
        out.push(...collectFolderPaths(node.children));
      }
    }
  }
  return out;
}

export function folderHasChanges(
  node: FileTreeNode,
  changedMap: Map<string, string>
): boolean {
  if (node.kind === 'file') {
    return changedMap.has(node.path);
  }
  if (!node.children) return false;
  return node.children.some((child) => folderHasChanges(child, changedMap));
}
