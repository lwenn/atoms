import { describe, expect, it } from 'vitest';
import { createAtomsDB } from '../sandbox-template/template-files/src/lib/atomsDB';

function createMockStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('atomsDB offline localStorage fallback', () => {
  it('performs full async create -> list -> update -> remove cycle offline', async () => {
    const storage = createMockStorage();
    const db = createAtomsDB({
      baasUrl: '',
      projectToken: '',
      storage,
    });

    expect(db.mode).toBe('local');

    const todos = db.collection<{ title: string; done: boolean }>('todos');
    expect(await todos.list()).toEqual([]);

    const created = await todos.create({ title: 'Verify M0', done: false });
    expect(created.id).toBeTruthy();
    expect(created.title).toBe('Verify M0');
    expect(created.done).toBe(false);
    expect(created.createdAt).toBeTruthy();
    expect(created.updatedAt).toBeTruthy();

    const listAfterCreate = await todos.list();
    expect(listAfterCreate).toHaveLength(1);
    expect(listAfterCreate[0].id).toBe(created.id);

    const updated = await todos.update(created.id, { done: true });
    expect(updated.id).toBe(created.id);
    expect(updated.title).toBe('Verify M0');
    expect(updated.done).toBe(true);

    const removed = await todos.remove(created.id);
    expect(removed).toEqual({ deleted: true, id: created.id });
    expect(await todos.list()).toEqual([]);
  });

  it('namespaces localStorage keys by projectId to isolate apps sharing an origin', async () => {
    const storage = createMockStorage();
    const appA = createAtomsDB({
      baasUrl: '',
      projectToken: '',
      projectId: 'proj_a',
      storage,
    });
    const appB = createAtomsDB({
      baasUrl: '',
      projectToken: '',
      projectId: 'proj_b',
      storage,
    });

    await appA.collection<{ name: string }>('items').create({ name: 'From A' });
    await appB.collection<{ name: string }>('items').create({ name: 'From B' });

    const listA = await appA.collection<{ name: string }>('items').list();
    const listB = await appB.collection<{ name: string }>('items').list();

    expect(listA).toHaveLength(1);
    expect(listA[0].name).toBe('From A');
    expect(listB).toHaveLength(1);
    expect(listB[0].name).toBe('From B');
    expect(storage.getItem('atoms_local_proj_a_items')).toBeTruthy();
    expect(storage.getItem('atoms_local_proj_b_items')).toBeTruthy();
  });
});
