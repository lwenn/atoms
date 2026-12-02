export interface AtomsRecord<T extends Record<string, unknown> = Record<string, unknown>> {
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
  return `loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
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

  const baasUrl = envUrl.trim().replace(/\/+$/, '');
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
        ? `atoms_local_${scopedProjectId}_${trimmedName}`
        : `atoms_local_${trimmedName}`;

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
              throw new Error(`Record not found in ${name}: ${id}`);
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
          throw new Error(`atomsDB error (${res.status}): ${text || res.statusText}`);
        }
        return (await res.json()) as R;
      };

      return {
        async list() {
          const res = await fetch(`${baasUrl}/${safeCollection}`, {
            method: 'GET',
            headers,
          });
          const json = await parseResponse<{ records?: Array<AtomsFlatRecord<T>> } | Array<AtomsFlatRecord<T>>>(res);
          return Array.isArray(json) ? json : (json.records ?? []);
        },
        async create(data: T) {
          const res = await fetch(`${baasUrl}/${safeCollection}`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ data }),
          });
          const json = await parseResponse<{ record?: AtomsFlatRecord<T> } & Partial<AtomsFlatRecord<T>>>(res);
          return (json.record ?? json) as AtomsFlatRecord<T>;
        },
        async update(id: string, patch: Partial<T>) {
          const res = await fetch(
            `${baasUrl}/${safeCollection}/${encodeURIComponent(id)}`,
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
            `${baasUrl}/${safeCollection}/${encodeURIComponent(id)}`,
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
