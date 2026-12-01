# Starter Template, `atomsDB` & Inspector Protocol

## Mandatory Mirror Rule

Every starter file under `sandbox-template/template-files/` MUST match its string entry in `BASE_TEMPLATE_FILES` inside `src/lib/sandbox/template-files.ts`. Updating only one breaks either local sandbox creation or DB-free template hydration.

## Starter Files Overview (`sandbox-template/template-files/`)

- `package.json`: Vite `^6.1.0`, React `^18.3.1`, `@types/react-dom@^18.3.7` (valid npm version), Tailwind CSS `^3.4.17`, `lucide-react`, `recharts`, `clsx`, `date-fns`.
- `vite.config.ts`: React plugin (emits React 18 Fiber `_debugSource` in dev mode) + `server: { host: '0.0.0.0', port: 5173, allowedHosts: true, hmr: { protocol: 'wss', clientPort: 443 } }`.
- `index.html`: `<script src="/atoms-inspector.js"></script>` first inside `<head>`.
- `src/index.css` & `tailwind.config.js`: HSL CSS variables (`--background`, `--foreground`, `--primary`, `--primary-foreground`, `--card`, `--secondary`, `--muted`, `--border`, `--radius`, etc.) mapped to semantic Tailwind classes (`bg-background`, `bg-primary`, `rounded-lg`, etc.).
- `src/main.tsx` & `src/App.tsx`: Clean dark starter placeholder.

## Dual-Mode Client SDK (`src/lib/atomsDB.ts`)

- `createAtomsDB(config?)` returns `{ mode: 'cloud' | 'local', collection(name) }` with async `list()`, `create(data)`, `update(id, patch)`, `remove(id)`.
- **Cloud mode** (when `VITE_ATOMS_BAAS_URL` and `VITE_ATOMS_PROJECT_TOKEN` exist): sends `X-Atoms-App-Token` to `/api/baas/[projectId]/[collection]`. *(M2 wires env injection on sandbox hydration & production build.)*
- **Local fallback mode** (`Export ZIP` offline runs or no env vars): uses `window.localStorage` (or in-memory fallback in SSR/tests) under `atoms_local_${collection}` *(Planned M2 hardening: namespace by `projectId` to avoid collisions when multiple exported/local apps share an origin)*.

## Cross-Origin Inspector Probe (`public/atoms-inspector.js`)

Runs inside generated Vite app (`<iframe>`) and communicates via `window.parent.postMessage({ source: 'atoms-inspector', type, payload }, '*')`:

- **Implemented in template script (child -> parent)**:
  - `ATOMS_CONSOLE_LOG`: wraps `console.log / info / warn / error` with circular-safe serialization.
  - `ATOMS_RUNTIME_ERROR`: captures `window` errors (capture phase), `unhandledrejection`, and `<vite-error-overlay>` Shadow DOM compile errors via `MutationObserver`.
  - `ATOMS_ROUTE_CHANGE`: wraps `history.pushState` / `replaceState` and `popstate` / `hashchange`.
  - `ATOMS_ELEMENT_SELECTED`: extracts tag, textSnippet, className, DOM path, and React 18 Fiber `_debugSource` (`sourceFile`, `sourceLine`).
- **Implemented in template script (parent -> child listeners)**:
  - `ATOMS_SET_INSPECT_MODE`, `ATOMS_PREVIEW_THEME`, `ATOMS_NAVIGATE`, `ATOMS_RELOAD`.
- **UI Integration Status**: Ready in template; parent-side listeners in `WorkspaceClient` will be wired in M2 (`Console`, route bar, `Issue Report -> Resolve`) and M3 (`Design` tab).
