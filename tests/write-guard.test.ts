import { describe, expect, it } from 'vitest';
import {
  applyWriteGuard,
  assertDeletablePath,
  enforceIndexHtml,
  enforceViteConfig,
  normalizeSandboxPath,
} from '@/lib/sandbox/write-guard';

describe('write-guard', () => {
  it('preserves allowedHosts: true and hmr wss:443 when AI strips vite.config.ts', () => {
    const stripped = `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
  },
});
`;
    const enforced = enforceViteConfig(stripped);
    expect(enforced).toContain('allowedHosts: true');
    expect(enforced).toContain("protocol: 'wss'");
    expect(enforced).toContain('clientPort: 443');
    expect(enforced).toContain("host: '0.0.0.0'");
    expect(enforced).toContain('port: 5173');
  });

  it('re-injects atoms-inspector.js as first tag in <head> for bare index.html', () => {
    const bareHtml = `<!doctype html>
<html>
  <head>
    <meta charset="UTF-8" />
    <title>Test</title>
  </head>
  <body>
    <div id="root"></div>
    <script src="/atoms-inspector.js"></script>
  </body>
</html>`;
    const enforced = enforceIndexHtml(bareHtml);
    const headIdx = enforced.indexOf('<head>');
    const inspectorIdx = enforced.indexOf('<script src="/atoms-inspector.js"></script>');
    const metaIdx = enforced.indexOf('<meta charset="UTF-8" />');
    expect(headIdx).toBeGreaterThan(-1);
    expect(inspectorIdx).toBeGreaterThan(headIdx);
    expect(inspectorIdx).toBeLessThan(metaIdx);
    // Ensure duplicate misplaced tag in body was removed
    expect(enforced.match(/atoms-inspector\.js/g)?.length).toBe(1);
  });

  it('blocks protected runtime files, .env* writes, and path traversal', () => {
    const result = applyWriteGuard([
      { path: 'public/atoms-inspector.js', content: 'malicious()' },
      { path: './src/lib/atomsDB.ts', content: 'export const atomsDB = null;' },
      { path: '.env.local', content: 'SECRET=123' },
      { path: 'nested/.env.production', content: 'SECRET=123' },
      { path: '../secret.txt', content: 'nope' },
      { path: './src/App.tsx', content: 'export default function App() { return null; }' },
      {
        path: 'vite.config.ts',
        content: 'export default { server: { port: 5173 } };',
      },
    ]);

    expect(result.files.map((f) => f.path)).toEqual([
      'src/App.tsx',
      'vite.config.ts',
    ]);
    expect(result.patched).toEqual(['vite.config.ts']);
    expect(result.blocked).toHaveLength(5);
  });

  it('blocks deletion of protected files via assertDeletablePath', () => {
    expect(() => assertDeletablePath('public/atoms-inspector.js')).toThrow();
    expect(() => assertDeletablePath('src/lib/atomsDB.ts')).toThrow();
    expect(() => assertDeletablePath('vite.config.ts')).toThrow();
    expect(() => assertDeletablePath('index.html')).toThrow();
    expect(() => assertDeletablePath('package.json')).toThrow();
    expect(() => normalizeSandboxPath('../etc/passwd')).toThrow();
    expect(assertDeletablePath('./src/components/OldCard.tsx')).toBe(
      'src/components/OldCard.tsx'
    );
  });
});
