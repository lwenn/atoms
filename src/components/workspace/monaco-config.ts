import type { Monaco } from '@monaco-editor/react';

export const ATOMS_AMBIENT_TYPES_DTS = `
declare global {
  interface ImportMetaEnv {
    readonly VITE_ATOMS_PROJECT_ID?: string;
    readonly VITE_ATOMS_BAAS_URL?: string;
    readonly VITE_ATOMS_PROJECT_TOKEN?: string;
    readonly [key: string]: string | undefined;
  }
  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
  namespace JSX {
    type Element = any;
    interface ElementAttributesProperty { props: {}; }
    interface ElementChildrenAttribute { children: {}; }
    interface IntrinsicAttributes { key?: string | number | null; }
    interface IntrinsicElements {
      [elemName: string]: any;
    }
  }
}

declare module 'react' {
  export type ReactNode = any;
  export type ReactElement = any;
  export type FC<P = {}> = (props: P) => any;
  export type ComponentType<P = {}> = FC<P>;
  export type ChangeEvent<T = any> = { target: T & { value: string; checked: boolean } };
  export type FormEvent<T = any> = { preventDefault(): void; currentTarget: T };
  export type KeyboardEvent<T = any> = { key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; preventDefault(): void; currentTarget: T };
  export type MouseEvent<T = any> = { preventDefault(): void; stopPropagation(): void; currentTarget: T };
  export function useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void];
  export function useEffect(effect: () => void | (() => void), deps?: readonly any[]): void;
  export function useCallback<T extends (...args: any[]) => any>(cb: T, deps: readonly any[]): T;
  export function useMemo<T>(factory: () => T, deps: readonly any[]): T;
  export function useRef<T>(initial: T): { current: T };
  export function createContext<T>(defaultValue: T): any;
  export function useContext<T>(ctx: any): T;
  export const Fragment: any;
  export const StrictMode: any;
  const React: any;
  export default React;
}

declare module 'react/jsx-runtime' {
  export const Fragment: any;
  export function jsx(type: any, props: any, key?: any): any;
  export function jsxs(type: any, props: any, key?: any): any;
}

declare module 'react-dom/client' {
  export function createRoot(container: Element | DocumentFragment): {
    render(children: any): void;
    unmount(): void;
  };
}

declare module 'lucide-react';
declare module 'recharts';

declare module 'clsx' {
  export function clsx(...inputs: any[]): string;
  export default clsx;
}

declare module 'date-fns';

declare module '*.css' {}
declare module '*.svg' { const src: string; export default src; }
declare module '*.png' { const src: string; export default src; }
`;

const TS_EXT_RE = /\.(ts|tsx|js|jsx|d\.ts)$/i;

export function syncMonacoExtraLibs(
  monaco: Monaco,
  files: Record<string, string>
): void {
  const libs: Array<{ content: string; filePath: string }> = [
    {
      content: ATOMS_AMBIENT_TYPES_DTS,
      filePath: 'file:///node_modules/@types/atoms-env/index.d.ts',
    },
  ];

  for (const [relPath, content] of Object.entries(files)) {
    const clean = relPath.replace(/^\/+/, '');
    if (!TS_EXT_RE.test(clean)) continue;
    const filePath = `file:///${clean}`;
    // Avoid colliding with an already mounted Monaco editor model at the same URI
    if (monaco.editor.getModel(monaco.Uri.parse(filePath))) continue;
    libs.push({
      content,
      filePath,
    });
  }

  monaco.languages.typescript.typescriptDefaults.setExtraLibs(libs);
  monaco.languages.typescript.javascriptDefaults.setExtraLibs(libs);
}

export function configureMonacoWorkspace(
  monaco: Monaco,
  files: Record<string, string>
): void {
  const ts = monaco.languages.typescript;

  const compilerOptions: Parameters<
    typeof ts.typescriptDefaults.setCompilerOptions
  >[0] = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    jsx: ts.JsxEmit.ReactJSX,
    allowJs: true,
    allowNonTsExtensions: true,
    allowSyntheticDefaultImports: true,
    esModuleInterop: true,
    resolveJsonModule: true,
    isolatedModules: true,
    noEmit: true,
    strict: false,
    skipLibCheck: true,
    baseUrl: 'file:///',
  };

  ts.typescriptDefaults.setCompilerOptions(compilerOptions);
  ts.javascriptDefaults.setCompilerOptions(compilerOptions);

  ts.typescriptDefaults.setEagerModelSync(true);
  ts.javascriptDefaults.setEagerModelSync(true);

  const diagnosticsOptions = {
    noSyntaxValidation: false,
    noSemanticValidation: false,
    // Ignore missing third-party sandbox node_modules or implicit JSX fallback noise
    diagnosticCodesToIgnore: [2307, 2792, 7016, 7026],
  };

  ts.typescriptDefaults.setDiagnosticsOptions(diagnosticsOptions);
  ts.javascriptDefaults.setDiagnosticsOptions(diagnosticsOptions);

  // Ignore Tailwind @tailwind / @apply directives in CSS diagnostics
  const cssDefaults = (
    monaco.languages as unknown as {
      css?: { cssDefaults?: { setOptions: (opts: unknown) => void } };
    }
  ).css?.cssDefaults;
  cssDefaults?.setOptions({
    validate: true,
    lint: {
      unknownAtRules: 'ignore',
    },
  });

  syncMonacoExtraLibs(monaco, files);
}
