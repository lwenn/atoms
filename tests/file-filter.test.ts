import { describe, expect, it } from 'vitest';
import {
  MAX_FILE_BYTES,
  filterSnapshotFiles,
  shouldIncludeInSnapshot,
} from '@/lib/sandbox/file-filter';

describe('file-filter', () => {
  it('excludes node_modules, .git, dist, .vite, .env*, binaries, and oversized files', () => {
    expect(shouldIncludeInSnapshot('node_modules/react/index.js')).toBe(false);
    expect(shouldIncludeInSnapshot('.git/HEAD')).toBe(false);
    expect(shouldIncludeInSnapshot('dist/index.js')).toBe(false);
    expect(shouldIncludeInSnapshot('.vite/deps/chunk.js')).toBe(false);
    expect(shouldIncludeInSnapshot('.env')).toBe(false);
    expect(shouldIncludeInSnapshot('.env.local')).toBe(false);
    expect(shouldIncludeInSnapshot('apps/web/.env.production')).toBe(false);
    expect(shouldIncludeInSnapshot('public/logo.png')).toBe(false);
    expect(shouldIncludeInSnapshot('public/font.woff2')).toBe(false);
    expect(shouldIncludeInSnapshot('src/huge.ts', MAX_FILE_BYTES + 1)).toBe(false);
  });

  it('includes valid source files and .env.example', () => {
    expect(shouldIncludeInSnapshot('src/App.tsx')).toBe(true);
    expect(shouldIncludeInSnapshot('src/index.css')).toBe(true);
    expect(shouldIncludeInSnapshot('package.json')).toBe(true);
    expect(shouldIncludeInSnapshot('vite.config.ts')).toBe(true);
    expect(shouldIncludeInSnapshot('.env.example')).toBe(true);
  });

  it('enforces maxTotalBytes cap cleanly and skips excluded entries', () => {
    const { files, skipped, totalBytes } = filterSnapshotFiles(
      {
        'src/a.ts': 'a'.repeat(100),
        'src/b.ts': 'b'.repeat(100),
        'src/c.ts': 'c'.repeat(100),
        '.env.local': 'VITE_ATOMS_PROJECT_TOKEN=secret',
        'node_modules/pkg/index.js': 'module.exports = {}',
      },
      220
    );

    expect(Object.keys(files)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(totalBytes).toBe(200);
    expect(skipped.map((s) => s.path)).toEqual([
      '.env.local',
      'node_modules/pkg/index.js',
      'src/c.ts',
    ]);
  });
});
