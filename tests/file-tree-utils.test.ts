import { describe, expect, it } from 'vitest';
import {
  buildFileTree,
  collectFolderPaths,
  folderHasChanges,
} from '../src/components/workspace/file-tree-utils';

describe('CodePanel hierarchical directory tree utils', () => {
  it('builds nested tree sorting folders before files alphabetically', () => {
    const tree = buildFileTree([
      'package.json',
      'src/main.tsx',
      'src/App.tsx',
      'src/components/Header.tsx',
      'public/atoms-inspector.js',
      'index.html',
    ]);

    expect(tree.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'folder:public',
      'folder:src',
      'file:index.html',
      'file:package.json',
    ]);

    const srcNode = tree.find((n) => n.path === 'src');
    expect(srcNode?.children?.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'folder:components',
      'file:App.tsx',
      'file:main.tsx',
    ]);

    expect(collectFolderPaths(tree)).toEqual([
      'public',
      'src',
      'src/components',
    ]);
  });

  it('detects whether any descendant file inside a folder has changes', () => {
    const tree = buildFileTree([
      'public/atoms-inspector.js',
      'src/components/Board.tsx',
      'src/App.tsx',
    ]);
    const changed = new Map<string, string>([
      ['src/components/Board.tsx', 'added'],
    ]);

    const publicNode = tree.find((n) => n.path === 'public')!;
    const srcNode = tree.find((n) => n.path === 'src')!;
    expect(folderHasChanges(publicNode, changed)).toBe(false);
    expect(folderHasChanges(srcNode, changed)).toBe(true);
  });
});
