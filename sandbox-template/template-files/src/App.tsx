import { Sparkles, Database, Layers } from 'lucide-react';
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
