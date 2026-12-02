export const INSPECTOR_SCRIPT_TAG = '<script src="/atoms-inspector.js"></script>';

export const CANONICAL_VITE_CONFIG = `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
    hmr: {
      protocol: 'wss',
      clientPort: 443,
    },
  },
});
`;

const PACKAGE_JSON = `{
  "name": "atoms-sandbox-app",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite --host 0.0.0.0 --port 5173",
    "build": "tsc && vite build",
    "preview": "vite preview --host 0.0.0.0 --port 5173"
  },
  "dependencies": {
    "clsx": "^2.1.1",
    "date-fns": "^4.1.0",
    "lucide-react": "^0.475.0",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "recharts": "^2.15.0"
  },
  "devDependencies": {
    "@types/react": "^18.3.18",
    "@types/react-dom": "^18.3.7",
    "@vitejs/plugin-react-swc": "^3.10.2",
    "autoprefixer": "^10.4.20",
    "postcss": "^8.4.49",
    "tailwindcss": "^3.4.17",
    "typescript": "^5.7.2",
    "vite": "^6.1.0"
  }
}
`;

const TSCONFIG_JSON = `{
  "compilerOptions": {
    "target": "ES2020",
    "useDefineForClassFields": true,
    "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "jsx": "react-jsx",
    "strict": true
  },
  "include": ["src"]
}
`;

const POSTCSS_CONFIG = `export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
`;

const TAILWIND_CONFIG = `/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        border: 'hsl(var(--border))',
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
    },
  },
  plugins: [],
};
`;

const INDEX_HTML = `<!doctype html>
<html lang="en" class="dark">
  <head>
    ${INSPECTOR_SCRIPT_TAG}
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Atoms App</title>
  </head>
  <body class="bg-background text-foreground antialiased">
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;

const INDEX_CSS = `@tailwind base;
@tailwind components;
@tailwind utilities;

:root {
  --background: 240 10% 9%;
  --foreground: 0 0% 98%;
  --card: 240 6% 12%;
  --card-foreground: 0 0% 98%;
  --primary: 217 91% 60%;
  --primary-foreground: 0 0% 100%;
  --secondary: 240 5% 17%;
  --secondary-foreground: 0 0% 98%;
  --muted: 240 5% 17%;
  --muted-foreground: 240 5% 65%;
  --border: 240 4% 20%;
  --radius: 0.5rem;
}

body {
  background-color: hsl(var(--background));
  color: hsl(var(--foreground));
  font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}
`;

const ATOMS_DB_TS = `export interface AtomsRecord<T extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  createdAt: string;
  updatedAt: string;
  [key: string]: unknown;
}

export type AtomsFlatRecord<T extends Record<string, unknown>> = T & {
  id: string;
  createdAt: string;
  updatedAt: string;
};

export interface AtomsCollectionClient<T extends Record<string, unknown> = Record<string, unknown>> {
  list(): Promise<Array<AtomsFlatRecord<T>>>;
  create(data: T): Promise<AtomsFlatRecord<T>>;
  update(id: string, patch: Partial<T>): Promise<AtomsFlatRecord<T>>;
  remove(id: string): Promise<{ deleted: boolean; id: string }>;
}

export interface AtomsDBClient {
  readonly mode: 'cloud' | 'local';
  collection<T extends Record<string, unknown> = Record<string, unknown>>(
    name: string
  ): AtomsCollectionClient<T>;
}

export interface CreateAtomsDBConfig {
  baasUrl?: string;
  projectToken?: string;
  projectId?: string;
  storage?: Storage;
}

function generateLocalId(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return \`loc_\${Date.now().toString(36)}_\${Math.random().toString(36).slice(2, 10)}\`;
}

function getDefaultStorage(): Storage | undefined {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return undefined;
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

export function createAtomsDB(config?: CreateAtomsDBConfig): AtomsDBClient {
  const envUrl =
    config?.baasUrl ??
    (typeof import.meta !== 'undefined' &&
    (import.meta as { env?: Record<string, string | undefined> }).env
      ? (import.meta as { env?: Record<string, string | undefined> }).env!
          .VITE_ATOMS_BAAS_URL
      : undefined) ??
    '';

  const envToken =
    config?.projectToken ??
    (typeof import.meta !== 'undefined' &&
    (import.meta as { env?: Record<string, string | undefined> }).env
      ? (import.meta as { env?: Record<string, string | undefined> }).env!
          .VITE_ATOMS_PROJECT_TOKEN
      : undefined) ??
    '';

  const baasUrl = envUrl.trim().replace(/\\/+$/, '');
  const projectToken = envToken.trim();
  const envProjectId =
    config?.projectId ??
    (typeof import.meta !== 'undefined' &&
    (import.meta as { env?: Record<string, string | undefined> }).env
      ? (import.meta as { env?: Record<string, string | undefined> }).env!
          .VITE_ATOMS_PROJECT_ID
      : undefined) ??
    '';
  const scopedProjectId = envProjectId.trim();
  const isCloud = Boolean(baasUrl && projectToken);
  const storage = config?.storage ?? getDefaultStorage() ?? createMemoryStorage();

  return {
    mode: isCloud ? 'cloud' : 'local',
    collection<T extends Record<string, unknown> = Record<string, unknown>>(
      name: string
    ): AtomsCollectionClient<T> {
      const trimmedName = name.trim();
      const safeCollection = encodeURIComponent(trimmedName);
      const storageKey = scopedProjectId
        ? \`atoms_local_\${scopedProjectId}_\${trimmedName}\`
        : \`atoms_local_\${trimmedName}\`;

      if (!isCloud) {
        const readAll = (): Array<AtomsFlatRecord<T>> => {
          try {
            const raw = storage.getItem(storageKey);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        };

        const writeAll = (records: Array<AtomsFlatRecord<T>>) => {
          storage.setItem(storageKey, JSON.stringify(records));
        };

        return {
          async list() {
            return readAll();
          },
          async create(data: T) {
            const now = new Date().toISOString();
            const record: AtomsFlatRecord<T> = {
              ...data,
              id: generateLocalId(),
              createdAt: now,
              updatedAt: now,
            };
            const items = readAll();
            items.push(record);
            writeAll(items);
            return record;
          },
          async update(id: string, patch: Partial<T>) {
            const items = readAll();
            const idx = items.findIndex((item) => item.id === id);
            if (idx === -1) {
              throw new Error(\`Record not found in \${name}: \${id}\`);
            }
            const updated: AtomsFlatRecord<T> = {
              ...items[idx],
              ...patch,
              id,
              createdAt: items[idx].createdAt,
              updatedAt: new Date().toISOString(),
            };
            items[idx] = updated;
            writeAll(items);
            return updated;
          },
          async remove(id: string) {
            const items = readAll();
            const filtered = items.filter((item) => item.id !== id);
            writeAll(filtered);
            return { deleted: filtered.length !== items.length, id };
          },
        };
      }

      const headers = {
        'Content-Type': 'application/json',
        'X-Atoms-App-Token': projectToken,
      };

      const parseResponse = async <R>(res: Response): Promise<R> => {
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(\`atomsDB error (\${res.status}): \${text || res.statusText}\`);
        }
        return (await res.json()) as R;
      };

      return {
        async list() {
          const res = await fetch(\`\${baasUrl}/\${safeCollection}\`, {
            method: 'GET',
            headers,
          });
          const json = await parseResponse<{ records?: Array<AtomsFlatRecord<T>> } | Array<AtomsFlatRecord<T>>>(res);
          return Array.isArray(json) ? json : (json.records ?? []);
        },
        async create(data: T) {
          const res = await fetch(\`\${baasUrl}/\${safeCollection}\`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ data }),
          });
          const json = await parseResponse<{ record?: AtomsFlatRecord<T> } & Partial<AtomsFlatRecord<T>>>(res);
          return (json.record ?? json) as AtomsFlatRecord<T>;
        },
        async update(id: string, patch: Partial<T>) {
          const res = await fetch(
            \`\${baasUrl}/\${safeCollection}/\${encodeURIComponent(id)}\`,
            {
              method: 'PATCH',
              headers,
              body: JSON.stringify({ data: patch }),
            }
          );
          const json = await parseResponse<{ record?: AtomsFlatRecord<T> } & Partial<AtomsFlatRecord<T>>>(res);
          return (json.record ?? json) as AtomsFlatRecord<T>;
        },
        async remove(id: string) {
          const res = await fetch(
            \`\${baasUrl}/\${safeCollection}/\${encodeURIComponent(id)}\`,
            {
              method: 'DELETE',
              headers,
            }
          );
          return parseResponse<{ deleted: boolean; id: string }>(res);
        },
      };
    },
  };
}

export const atomsDB = createAtomsDB();
`;

const ATOMS_INSPECTOR_JS = `(function () {
  if (typeof window === 'undefined' || window.__ATOMS_INSPECTOR_INITIALIZED__) return;
  window.__ATOMS_INSPECTOR_INITIALIZED__ = true;

  var inspectMode = false;
  var hoverOverlay = null;
  var hoverLabel = null;
  var selectedOverlay = null;

  function safePostToParent(type, payload) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ source: 'atoms-inspector', type: type, payload: payload }, '*');
      }
    } catch (_err) {}
  }

  function safeSerializeArg(val, depth) {
    if (depth === void 0) depth = 0;
    if (val === null) return 'null';
    if (val === undefined) return 'undefined';
    if (typeof val === 'string') return val;
    if (typeof val === 'number' || typeof val === 'boolean') return String(val);
    if (val instanceof Error) return val.stack || val.message || String(val);
    if (depth > 2) return '[Object]';
    try {
      var seen = [];
      return JSON.stringify(val, function (_k, v) {
        if (typeof v === 'object' && v !== null) {
          if (seen.indexOf(v) !== -1) return '[Circular]';
          seen.push(v);
        }
        return v;
      });
    } catch (_e) {
      return String(val);
    }
  }

  ['log', 'info', 'warn', 'error'].forEach(function (level) {
    var orig = console[level];
    if (typeof orig !== 'function') return;
    console[level] = function () {
      var args = Array.prototype.slice.call(arguments);
      safePostToParent('ATOMS_CONSOLE_LOG', {
        level: level,
        args: args.map(function (a) {
          return safeSerializeArg(a, 0);
        }),
        timestamp: Date.now(),
      });
      return orig.apply(console, args);
    };
  });

  window.addEventListener(
    'error',
    function (event) {
      var target = event && event.target;
      if (target && target !== window && target.tagName) {
        safePostToParent('ATOMS_RUNTIME_ERROR', {
          message: 'Failed to load resource: ' + (target.src || target.href || target.tagName),
          source: 'runtime',
        });
        return;
      }
      safePostToParent('ATOMS_RUNTIME_ERROR', {
        message: (event && event.message) || 'Unknown runtime error',
        stack: event && event.error && event.error.stack ? String(event.error.stack) : undefined,
        source: 'runtime',
      });
    },
    true
  );

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event && event.reason;
    safePostToParent('ATOMS_RUNTIME_ERROR', {
      message: reason instanceof Error ? reason.message : safeSerializeArg(reason, 0),
      stack: reason instanceof Error ? reason.stack : undefined,
      source: 'runtime',
    });
  });

  function checkViteErrorOverlay(node) {
    if (!node || node.tagName !== 'VITE-ERROR-OVERLAY') return;
    try {
      var shadow = node.shadowRoot;
      var text = shadow ? shadow.textContent || '' : node.textContent || '';
      var trimmed = text.trim();
      if (trimmed) {
        safePostToParent('ATOMS_RUNTIME_ERROR', {
          message: trimmed.slice(0, 600),
          stack: trimmed,
          source: 'vite-compile',
        });
      }
    } catch (_e) {}
  }

  if (typeof MutationObserver !== 'undefined') {
    var observer = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var added = mutations[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          checkViteErrorOverlay(added[j]);
        }
      }
    });
    var startObserving = function () {
      if (document.body) observer.observe(document.body, { childList: true });
    };
    if (document.body) startObserving();
    else document.addEventListener('DOMContentLoaded', startObserving);
  }

  function notifyRoute() {
    safePostToParent('ATOMS_ROUTE_CHANGE', {
      path: window.location.pathname + window.location.search + window.location.hash,
    });
  }

  ['pushState', 'replaceState'].forEach(function (method) {
    var orig = history[method];
    if (typeof orig !== 'function') return;
    history[method] = function () {
      var res = orig.apply(history, arguments);
      notifyRoute();
      return res;
    };
  });
  window.addEventListener('popstate', notifyRoute);
  window.addEventListener('hashchange', notifyRoute);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', notifyRoute);
  } else {
    notifyRoute();
  }

  function ensureOverlays() {
    if (!document.body) return false;
    if (!hoverOverlay) {
      hoverOverlay = document.createElement('div');
      hoverOverlay.setAttribute('data-atoms-inspector', 'true');
      hoverOverlay.style.cssText =
        'position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #3b82f6;background:rgba(59,130,246,0.12);border-radius:4px;display:none;transition:all 60ms ease;';
      hoverLabel = document.createElement('div');
      hoverLabel.style.cssText =
        'position:absolute;top:-22px;left:0;background:#3b82f6;color:#fff;font:11px/16px monospace;padding:2px 6px;border-radius:3px;white-space:nowrap;';
      hoverOverlay.appendChild(hoverLabel);
      document.body.appendChild(hoverOverlay);
    }
    if (!selectedOverlay) {
      selectedOverlay = document.createElement('div');
      selectedOverlay.setAttribute('data-atoms-inspector', 'true');
      selectedOverlay.style.cssText =
        'position:fixed;pointer-events:none;z-index:2147483645;border:2px solid #60a5fa;background:rgba(96,165,250,0.08);border-radius:4px;display:none;';
      document.body.appendChild(selectedOverlay);
    }
    return true;
  }

  function hideInspectOverlays() {
    if (hoverOverlay) hoverOverlay.style.display = 'none';
    if (selectedOverlay) selectedOverlay.style.display = 'none';
  }

  function getDomPath(el) {
    var parts = [];
    var curr = el;
    while (curr && curr.nodeType === 1 && curr !== document.body) {
      var selector = curr.tagName.toLowerCase();
      if (curr.id) {
        selector += '#' + curr.id;
        parts.unshift(selector);
        break;
      }
      var parent = curr.parentElement;
      if (parent) {
        var siblings = Array.prototype.filter.call(parent.children, function (c) {
          return c.tagName === curr.tagName;
        });
        if (siblings.length > 1) {
          selector += ':nth-of-type(' + (siblings.indexOf(curr) + 1) + ')';
        }
      }
      parts.unshift(selector);
      curr = parent;
    }
    return parts.join(' > ');
  }

  function getReactSource(el) {
    try {
      var keys = Object.keys(el);
      var fiberKey = null;
      for (var i = 0; i < keys.length; i++) {
        if (keys[i].indexOf('__reactFiber$') === 0) {
          fiberKey = keys[i];
          break;
        }
      }
      if (!fiberKey) return {};
      var fiber = el[fiberKey];
      while (fiber) {
        if (fiber._debugSource && fiber._debugSource.fileName) {
          return {
            sourceFile: String(fiber._debugSource.fileName),
            sourceLine: Number(fiber._debugSource.lineNumber || 0) || undefined,
          };
        }
        fiber = fiber.return;
      }
    } catch (_e) {}
    return {};
  }

  document.addEventListener(
    'mousemove',
    function (e) {
      if (!inspectMode || !ensureOverlays()) return;
      var target = e.target;
      if (!target || target === document.documentElement || target === document.body) return;
      if (target.closest && target.closest('[data-atoms-inspector="true"]')) return;
      var rect = target.getBoundingClientRect();
      hoverOverlay.style.display = 'block';
      hoverOverlay.style.top = rect.top + 'px';
      hoverOverlay.style.left = rect.left + 'px';
      hoverOverlay.style.width = rect.width + 'px';
      hoverOverlay.style.height = rect.height + 'px';
      hoverLabel.textContent = '<' + target.tagName.toLowerCase() + '>';
    },
    true
  );

  document.addEventListener(
    'click',
    function (e) {
      if (!inspectMode) return;
      var target = e.target;
      if (!target || (target.closest && target.closest('[data-atoms-inspector="true"]'))) return;
      e.preventDefault();
      e.stopPropagation();

      if (ensureOverlays()) {
        var rect = target.getBoundingClientRect();
        selectedOverlay.style.display = 'block';
        selectedOverlay.style.top = rect.top + 'px';
        selectedOverlay.style.left = rect.left + 'px';
        selectedOverlay.style.width = rect.width + 'px';
        selectedOverlay.style.height = rect.height + 'px';
      }

      var sourceInfo = getReactSource(target);
      safePostToParent('ATOMS_ELEMENT_SELECTED', {
        tagName: target.tagName.toLowerCase(),
        textSnippet: (target.innerText || target.textContent || '').trim().slice(0, 120),
        className: typeof target.className === 'string' ? target.className : '',
        domPath: getDomPath(target),
        sourceFile: sourceInfo.sourceFile,
        sourceLine: sourceInfo.sourceLine,
      });
    },
    true
  );

  window.addEventListener('message', function (event) {
    var data = event && event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'ATOMS_SET_INSPECT_MODE') {
      inspectMode = Boolean(data.enabled);
      if (!inspectMode) hideInspectOverlays();
    } else if (data.type === 'ATOMS_PREVIEW_THEME' && data.paletteVars) {
      var root = document.documentElement;
      Object.keys(data.paletteVars).forEach(function (key) {
        root.style.setProperty(key, data.paletteVars[key]);
      });
      if (data.radius) root.style.setProperty('--radius', data.radius);
    } else if (data.type === 'ATOMS_NAVIGATE' && typeof data.path === 'string') {
      history.pushState({}, '', data.path);
      window.dispatchEvent(new PopStateEvent('popstate'));
      notifyRoute();
    } else if (data.type === 'ATOMS_RELOAD') {
      window.location.reload();
    }
  });
})();
`;

const MAIN_TSX = `import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
`;

const APP_TSX = `import { Sparkles, Database, Layers } from 'lucide-react';
import { atomsDB } from './lib/atomsDB';

export default function App() {
  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
      <div className="max-w-lg w-full rounded-lg border border-border bg-card p-8 shadow-xl space-y-5">
        <div className="inline-flex items-center gap-2 rounded-md bg-primary/15 px-3 py-1 text-xs font-medium text-primary">
          <Sparkles className="w-3.5 h-3.5" />
          Atoms Sandbox Ready
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Workspace Preview Environment
        </h1>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Vite + React + Tailwind semantic theme and dual-mode persistence are
          initialized and running inside Vercel Sandbox.
        </p>
        <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
          <div className="rounded-md border border-border bg-secondary/40 p-3 flex items-center gap-2">
            <Database className="w-4 h-4 text-primary" />
            <span>atomsDB: {atomsDB.mode}</span>
          </div>
          <div className="rounded-md border border-border bg-secondary/40 p-3 flex items-center gap-2">
            <Layers className="w-4 h-4 text-primary" />
            <span>HMR: wss:443</span>
          </div>
        </div>
      </div>
    </div>
  );
}
`;

export const BASE_TEMPLATE_FILES: Record<string, string> = {
  'package.json': PACKAGE_JSON,
  'tsconfig.json': TSCONFIG_JSON,
  'postcss.config.js': POSTCSS_CONFIG,
  'tailwind.config.js': TAILWIND_CONFIG,
  'vite.config.ts': CANONICAL_VITE_CONFIG,
  'index.html': INDEX_HTML,
  'src/index.css': INDEX_CSS,
  'src/lib/atomsDB.ts': ATOMS_DB_TS,
  'public/atoms-inspector.js': ATOMS_INSPECTOR_JS,
  'src/main.tsx': MAIN_TSX,
  'src/App.tsx': APP_TSX,
};
