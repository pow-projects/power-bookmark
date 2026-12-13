/**
 * Shared Dexie-shaped mock for unit tests.
 *
 * Why this exists: dozens of test files each declared their own `vi.hoisted()` block re-implementing
 * the same table surface (`toArray` / `get` / `update` / `where().equals()` / `filter().modify()` /
 * `transaction`), so a change to the mock contract meant editing dozens of near-copies. Extend this
 * helper instead of copying a table mock into a new file.
 *
 * Two singletons, one per store shape:
 *  - `dbMock`       — `settings` is a plain object keyed by name; ids come from the row itself.
 *  - `dbMockAutoId` — `settings` is a `Map` (`get` returns `{ value }`) and `add` / `put` assign ids
 *                     from `stores.nextBookmarkId`, matching the older hand-rolled harnesses.
 *
 * Contract (mirrors AGENTS.md "Dexie Mock Chains"):
 *  - Every table reads `stores` at CALL time, never at construction time. A test that reassigns
 *    `stores.bookmarks = [...]` between tests therefore sees the new array without re-wiring mocks.
 *  - Chainable queries return fresh objects per call so tests can assert on individual chains.
 *
 * Usage inside a test file:
 *   vi.mock('../../src/lib/db', async () => {
 *     const { dbMock } = await import('../helpers/db-mock');
 *     return { db: dbMock.db, default: dbMock.db };
 *   });
 *   import { dbMock } from '../helpers/db-mock';
 *
 * The dynamic import in the factory is required: `vi.mock` factories are hoisted above the file's
 * static imports, so a top-level import cannot be referenced from inside one.
 */
import { vi } from 'vitest';

export interface DbStores {
  bookmarks: any[];
  archivedPages: any[];
  /** Plain object by default; a `Map` when `mapSettings` is on (see `createDbMock`). */
  settings: Record<string, any> | Map<string, any>;
  aiJobs?: any[];
  syncState?: any[];
  stats: any[];
  /** Auto-increment cursor for `add` / `put` when `autoIds` is on. */
  nextBookmarkId?: number;
  [table: string]: any;
}

export interface DbMockOptions {
  /** Assign ids from `stores.nextBookmarkId` in `add` and `put`, like the hand-rolled harnesses. */
  autoIds?: boolean;
  /** Back `settings` with a `Map`; the façade is identical to the plain-object mode. */
  mapSettings?: boolean;
}

export interface DbMockHandles {
  /** The object handed to `src/lib/db` as both the default and named export. */
  db: any;
  /** Mutable backing arrays. Reassign these between tests to reset state. */
  stores: DbStores;
  /** Spies on every table method, so assertions survive a `stores` reassignment. */
  spies: Record<string, Record<string, ReturnType<typeof vi.fn>>>;
  /** Lifecycle hooks; `onTransaction` fires around each `db.transaction` call-through. */
  hooks: { onTransaction?: (active: boolean) => void };
  /** Clears rows and settings. Leaves `vi` mock history alone (Vitest 5 clears that per test). */
  reset(): void;
}

interface TableOptions {
  /** Extra rows container name; defaults to a plain array on `stores`. */
  key?: string;
}

function toArray(stores: DbStores, key: string): any[] {
  const value = stores[key];
  return Array.isArray(value) ? value : [];
}

/** Builds one table object whose methods resolve against `stores` at call time. */
function makeTable(
  stores: DbStores,
  key: string,
  spies: DbMockHandles['spies'],
  options: DbMockOptions
) {
  const recorded: Record<string, ReturnType<typeof vi.fn>> = {};
  const wrap = <T extends (...args: any[]) => any>(name: string, impl: T): T => {
    const fn = vi.fn(impl);
    recorded[name] = fn;
    return fn as unknown as T;
  };

  /** Next generated id: the cursor, but never below a hand-seeded row's id. */
  const nextId = () => {
    const cursor = stores.nextBookmarkId ?? 1;
    const maxRowId = toArray(stores, key).reduce(
      (max, row) => (typeof row?.id === 'number' && row.id > max ? row.id : max),
      0
    );
    return Math.max(cursor, maxRowId + 1);
  };

  const table: any = {
    toArray: wrap('toArray', async () => [...toArray(stores, key)]),

    get: wrap('get', async (id: number) => toArray(stores, key).find((row) => row?.id === id)),

    put: wrap('put', async (row: any) => {
      const rows = toArray(stores, key);
      const idx = row?.id === undefined ? -1 : rows.findIndex((r) => r?.id === row.id);
      if (idx !== -1) {
        // Dexie `put` replaces the whole record; the primary key cannot change.
        const id = rows[idx].id;
        rows[idx] = { ...row, id };
        return id;
      }
      if (!options.autoIds) {
        rows.push(row);
        return row?.id;
      }
      const id = row?.id ?? nextId();
      if (typeof id === 'number' && Number.isFinite(id)) {
        stores.nextBookmarkId = Math.max(stores.nextBookmarkId ?? 1, id + 1);
      }
      rows.push({ ...row, id });
      return id;
    }),

    add: wrap('add', async (row: any) => {
      const rows = toArray(stores, key);
      if (!options.autoIds) {
        rows.push(row);
        return row?.id;
      }
      // An explicit id wins (aiJobs rows carry UUID strings); only true inserts consume the cursor.
      // IndexedDB's `++id` generator still advances past an explicit numeric key — not past a string.
      if (row?.id !== undefined) {
        if (typeof row.id === 'number') {
          stores.nextBookmarkId = Math.max(stores.nextBookmarkId ?? 1, row.id + 1);
        }
        rows.push({ ...row });
        return row.id;
      }
      const id = nextId();
      stores.nextBookmarkId = id + 1;
      rows.push({ ...row, id });
      return id;
    }),

    bulkAdd: wrap('bulkAdd', async (rows: any[]) => {
      const target = toArray(stores, key);
      for (const row of rows || []) target.push(row);
      return rows?.length ?? 0;
    }),

    bulkDelete: wrap('bulkDelete', async (ids: number[]) => {
      const rows = toArray(stores, key);
      const keys = ids || [];
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (keys.includes(rows[i]?.id)) rows.splice(i, 1);
      }
    }),

    update: wrap('update', async (id: number, changes: any) => {
      const rows = toArray(stores, key);
      const idx = rows.findIndex((row) => row?.id === id);
      if (idx !== -1) rows[idx] = { ...rows[idx], ...changes };
    }),

    delete: wrap('delete', async (id: number) => {
      const rows = toArray(stores, key);
      const idx = rows.findIndex((row) => row?.id === id);
      if (idx !== -1) rows.splice(idx, 1);
    }),

    clear: wrap('clear', async () => {
      const rows = toArray(stores, key);
      rows.length = 0;
    }),

    count: wrap('count', async () => toArray(stores, key).length),

    /** `table.where('field').equals(value)` and friends, resolved against current rows. */
    where: wrap('where', (field: string) => ({
      equals: (value: any) => ({
        first: async () => toArray(stores, key).find((row) => row?.[field] === value),
        toArray: async () => toArray(stores, key).filter((row) => row?.[field] === value),
        uniqueKeys: async () =>
          toArray(stores, key)
            .filter((row) => row?.[field] === value)
            .map((row) => row?.id),
        delete: async () => {
          const rows = toArray(stores, key);
          for (let i = rows.length - 1; i >= 0; i -= 1) {
            if (rows[i]?.[field] === value) rows.splice(i, 1);
          }
        },
        /** `equals(...).filter(fn)` — used by the AI queue on unindexed criteria. */
        filter: (predicate: (row: any) => boolean) => {
          const matched = () => toArray(stores, key).filter((row) => row?.[field] === value).filter(predicate);
          return {
            toArray: async () => matched(),
            first: async () => matched()[0],
            count: async () => matched().length,
            modify: async (changes: any) => {
              for (const row of matched()) {
                const patch = typeof changes === 'function' ? changes(row) : changes;
                if (patch && typeof patch === 'object') Object.assign(row, patch);
              }
            }
          };
        },
        count: async () => toArray(stores, key).filter((row) => row?.[field] === value).length
      }),
      above: (value: any) => ({
        first: async () => toArray(stores, key).find((row) => (row?.[field] ?? 0) > value),
        toArray: async () => toArray(stores, key).filter((row) => (row?.[field] ?? 0) > value)
      }),
      /** `table.where('url').startsWith(prefix)` — used by BookmarkManager duplicate lookup. */
      startsWith: (prefix: string) => {
        const matched = () =>
          toArray(stores, key).filter(
            (row) => typeof row?.[field] === 'string' && row[field].startsWith(prefix)
          );
        return {
          toArray: async () => matched(),
          first: async () => matched()[0],
          count: async () => matched().length,
          uniqueKeys: async () => matched().map((row) => row?.id),
          delete: async () => {
            const rows = toArray(stores, key);
            for (let i = rows.length - 1; i >= 0; i -= 1) {
              const value = rows[i]?.[field];
              if (typeof value === 'string' && value.startsWith(prefix)) rows.splice(i, 1);
            }
          }
        };
      },
      /** `table.where('id').anyOf(1, 2)` — Dexie accepts variadic keys as well as an array. */
      anyOf: (...values: any[]) => {
        const list = values.length === 1 && Array.isArray(values[0]) ? values[0] : values;
        const matched = () => toArray(stores, key).filter((row) => list.includes(row?.[field]));
        return {
          toArray: async () => matched(),
          first: async () => matched()[0],
          count: async () => matched().length,
          uniqueKeys: async () => matched().map((row) => row?.id),
          filter: (predicate: (row: any) => boolean) => ({
            toArray: async () => matched().filter(predicate),
            first: async () => matched().filter(predicate)[0],
            count: async () => matched().filter(predicate).length
          })
        };
      },
      toArray: async () => toArray(stores, key)
    })),

    /** `table.filter(fn)` — the documented path for attributes with no index. */
    filter: wrap('filter', (predicate: (row: any) => boolean) => {
      const matched = () => toArray(stores, key).filter(predicate);
      return {
        toArray: async () => matched(),
        first: async () => matched()[0],
        count: async () => matched().length,
        modify: async (changes: any) => {
          for (const row of matched()) {
            // Dexie does not await the callback; a sync callback that mutates `row` returns undefined.
            const patch = typeof changes === 'function' ? changes(row) : changes;
            if (patch && typeof patch === 'object') Object.assign(row, patch);
          }
        },
        delete: async () => {
          const rows = toArray(stores, key);
          for (let i = rows.length - 1; i >= 0; i -= 1) {
            if (predicate(rows[i])) rows.splice(i, 1);
          }
        }
      };
    }),

    /** Dexie's `orderBy(field)` is ascending; `.last()` is therefore the highest value, not the newest insert. */
    orderBy: wrap('orderBy', (field: string) => {
      const sorted = () =>
        [...toArray(stores, key)].sort((a, b) => {
          const left = a?.[field];
          const right = b?.[field];
          if (left === right) return 0;
          if (left === undefined) return -1;
          if (right === undefined) return 1;
          return left < right ? -1 : 1;
        });
      return {
        uniqueKeys: async () => sorted().map((row) => row?.[field]),
        toArray: async () => sorted(),
        first: async () => sorted()[0],
        last: async () => sorted().slice(-1)[0]
      };
    }),

    toCollection: wrap('toCollection', () => ({
      each: async (cb: (row: any) => void) => {
        for (const row of toArray(stores, key)) await cb(row);
      },
      modify: async (changes: any) => {
        for (const row of toArray(stores, key)) {
          // Dexie does not await the callback here either (see `filter().modify`).
          const patch = typeof changes === 'function' ? changes(row) : changes;
          if (patch && typeof patch === 'object') Object.assign(row, patch);
        }
      }
    }))
  };

  spies[key] = recorded;
  return table;
}

/**
 * Creates an independent mock instance. Prefer one instance per test file; call `reset()` in
 * `beforeEach` instead of building a new one, so `vi.mock` factories keep a stable reference.
 */
export function createDbMock(
  initialStores?: Partial<DbStores>,
  options: DbMockOptions = {}
): DbMockHandles {
  const useMapSettings = options.mapSettings === true;
  const stores: DbStores = {
    bookmarks: [],
    archivedPages: [],
    settings: useMapSettings ? new Map<string, any>() : {},
    aiJobs: [],
    syncState: [],
    stats: [],
    ...(options.autoIds ? { nextBookmarkId: 1 } : {}),
    ...initialStores
  };

  const spies: DbMockHandles['spies'] = {};
  const tables: Record<string, any> = {};
  for (const key of ['bookmarks', 'archivedPages', 'aiJobs', 'syncState', 'stats']) {
    tables[key] = makeTable(stores, key, spies, options);
  }

  const settingsMap = () => stores.settings as Map<string, any>;
  const settingsRecord = () => stores.settings as Record<string, any>;

  const settingsSpies: Record<string, ReturnType<typeof vi.fn>> = {};
  const settingsGet = vi.fn(async (name: string) =>
    useMapSettings
      ? settingsMap().has(name)
        ? { value: settingsMap().get(name) }
        : undefined
      : settingsRecord()[name] !== undefined
        ? { key: name, value: settingsRecord()[name] }
        : undefined
  );
  const settingsPut = vi.fn(async (item: { key: string; value: any }) => {
    if (useMapSettings) settingsMap().set(item.key, item.value);
    else settingsRecord()[item.key] = item.value;
  });
  const settingsDelete = vi.fn(async (key: string) => {
    if (useMapSettings) settingsMap().delete(key);
    else delete settingsRecord()[key];
  });
  const settingsClear = vi.fn(async () => {
    if (useMapSettings) settingsMap().clear();
    else {
      for (const key of Object.keys(settingsRecord())) delete settingsRecord()[key];
    }
  });
  const settingsToArray = vi.fn(async () =>
    useMapSettings
      ? [...settingsMap()].map(([key, value]) => ({ key, value }))
      : Object.entries(settingsRecord()).map(([key, value]) => ({ key, value }))
  );
  settingsSpies.get = settingsGet;
  settingsSpies.put = settingsPut;
  settingsSpies.delete = settingsDelete;
  settingsSpies.clear = settingsClear;
  settingsSpies.toArray = settingsToArray;
  spies.settings = settingsSpies;

  const settingsApi: any = {
    get: settingsGet,
    put: settingsPut,
    delete: settingsDelete,
    clear: settingsClear,
    toArray: settingsToArray
  };

  const hooks: DbMockHandles['hooks'] = {};

  const db: any = {
    ...tables,
    settings: settingsApi,
    transaction: vi.fn(async (_mode: string, _tables: any, fn: () => any) => {
      hooks.onTransaction?.(true);
      try {
        return await fn();
      } finally {
        hooks.onTransaction?.(false);
      }
    }),
    on: vi.fn(() => undefined),
    open: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    version: 100
  };

  return {
    db,
    stores,
    spies,
    hooks,
    reset() {
      stores.bookmarks = [];
      stores.archivedPages = [];
      stores.aiJobs = [];
      stores.syncState = [];
      stores.stats = [];
      if (useMapSettings) settingsMap().clear();
      else stores.settings = {};
      stores.nextBookmarkId = 1;
    }
  };
}

/** Singleton used by test files that wire it through a hoisted `vi.mock` factory. */
export const dbMock: DbMockHandles = createDbMock();

/** Second singleton for the `Map`-settings + auto-id harness shape (see the file header). */
export const dbMockAutoId: DbMockHandles = createDbMock(undefined, {
  autoIds: true,
  mapSettings: true
});