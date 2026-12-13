import { describe, it, expect } from 'vitest';
import { createDbMock } from '../helpers/db-mock';

/**
 * Contract tests for the shared Dexie mock. They exist so a future edit to tests/helpers/db-mock.ts
 * cannot silently change id assignment or settings shape while every consumer suite stays green.
 */
describe('shared db mock helper', () => {
  it('autoIds assigns and returns ids from stores.nextBookmarkId, storing a copy', async () => {
    const handle = createDbMock(undefined, { autoIds: true, mapSettings: true });
    const source = { syncId: 'a', title: 'A' };

    const first = await handle.db.bookmarks.add(source);
    const second = await handle.db.bookmarks.add({ syncId: 'b', title: 'B' });

    expect(first).toBe(1);
    expect(second).toBe(2);
    expect(handle.stores.bookmarks).toEqual([
      { syncId: 'a', title: 'A', id: 1 },
      { syncId: 'b', title: 'B', id: 2 }
    ]);
    expect(source).not.toHaveProperty('id');
    expect(handle.stores.nextBookmarkId).toBe(3);
  });

  it('keeps an explicit id and does not consume the cursor (UUID rows)', async () => {
    const handle = createDbMock(undefined, { autoIds: true, mapSettings: true });
    const id = await handle.db.aiJobs.add({ id: 'job-uuid', status: 'queued' });

    expect(id).toBe('job-uuid');
    expect(handle.stores.aiJobs).toEqual([{ id: 'job-uuid', status: 'queued' }]);
    expect(handle.stores.nextBookmarkId).toBe(1);

    const numeric = await handle.db.bookmarks.add({ id: 5, syncId: 'x' });
    expect(numeric).toBe(5);
    expect(handle.stores.nextBookmarkId).toBe(6);
  });

  it('generates above a hand-seeded row id', async () => {
    const handle = createDbMock(undefined, { autoIds: true });
    handle.stores.bookmarks = [{ id: 50, syncId: 'seeded' }];
    const id = await handle.db.bookmarks.add({ syncId: 'new' });
    expect(id).toBe(51);
    expect(handle.stores.nextBookmarkId).toBe(52);
  });

  it('put append also starts above a hand-seeded row id', async () => {
    const handle = createDbMock(undefined, { autoIds: true });
    handle.stores.bookmarks = [{ id: 50, syncId: 'seeded' }];
    const id = await handle.db.bookmarks.put({ syncId: 'new' });
    expect(id).toBe(51);
    expect(handle.stores.bookmarks).toHaveLength(2);
  });

  it('keeps row-provided ids when autoIds is off', async () => {
    const handle = createDbMock();
    const id = await handle.db.bookmarks.add({ id: 7, syncId: 'a' });
    expect(id).toBe(7);
    expect(handle.stores.bookmarks).toHaveLength(1);
  });

  it('put replaces the matched record (Dexie semantics) and cannot move the primary key', async () => {
    const handle = createDbMock(undefined, { autoIds: true, mapSettings: true });
    handle.stores.bookmarks = [{ id: 1, syncId: 'a', title: 'old', stale: true }];

    const id = await handle.db.bookmarks.put({ id: 1, syncId: 'a', title: 'new' });

    expect(id).toBe(1);
    expect(handle.stores.bookmarks[0]).toEqual({ id: 1, syncId: 'a', title: 'new' });
    expect(handle.stores.bookmarks[0]).not.toHaveProperty('stale');
  });

  it('put appends and allocates an id when the row has none, without skipping the cursor', async () => {
    const handle = createDbMock(undefined, { autoIds: true, mapSettings: true });
    await handle.db.syncState.put({ id: 1, status: 'idle' });
    expect(handle.stores.nextBookmarkId).toBe(2);
    const id = await handle.db.bookmarks.put({ syncId: 'a' });
    expect(id).toBe(2);
    expect(handle.stores.nextBookmarkId).toBe(3);
  });

  it('orderBy sorts by the field, so last() is the highest value rather than the newest insert', async () => {
    const handle = createDbMock();
    handle.stores.syncState = [{ id: 3 }, { id: 1 }, { id: 2 }];
    expect(await handle.db.syncState.orderBy('id').last()).toEqual({ id: 3 });
    expect(await handle.db.syncState.orderBy('id').first()).toEqual({ id: 1 });
    expect(await handle.db.syncState.orderBy('id').toArray()).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
  });

  it('where().startsWith filters by string prefix', async () => {
    const handle = createDbMock();
    handle.stores.bookmarks = [
      { id: 1, url: 'https://example.com/a' },
      { id: 2, url: 'https://example.com/b' },
      { id: 3, url: 'http://other.test/' }
    ];
    const rows = await handle.db.bookmarks.where('url').startsWith('https://example.com').toArray();
    expect(rows.map((row: any) => row.id)).toEqual([1, 2]);
  });

  it('where().anyOf accepts variadic keys as well as an array', async () => {
    const handle = createDbMock();
    handle.stores.aiJobs = [{ id: 1, status: 'queued' }, { id: 2, status: 'running' }, { id: 3, status: 'error' }];
    const variadic = await handle.db.aiJobs.where('status').anyOf('queued', 'running').toArray();
    const array = await handle.db.aiJobs.where('status').anyOf(['queued', 'running']).toArray();
    expect(variadic.map((row: any) => row.id)).toEqual([1, 2]);
    expect(array.map((row: any) => row.id)).toEqual([1, 2]);
  });

  it('where().equals().filter narrows an indexed match', async () => {
    const handle = createDbMock();
    handle.stores.aiJobs = [
      { id: 1, status: 'queued', bookmarkId: 10 },
      { id: 2, status: 'queued', bookmarkId: 11 },
      { id: 3, status: 'running', bookmarkId: 10 }
    ];
    const rows = await handle.db.aiJobs.where('status').equals('queued').filter((row: any) => row.bookmarkId === 10).toArray();
    expect(rows.map((row: any) => row.id)).toEqual([1]);
  });

  it('bulkDelete removes the given keys', async () => {
    const handle = createDbMock();
    handle.stores.bookmarks = [{ id: 1 }, { id: 2 }, { id: 3 }];
    await handle.db.bookmarks.bulkDelete([1, 3]);
    expect(handle.stores.bookmarks).toEqual([{ id: 2 }]);
  });

  it('toCollection().modify mutates live rows and merges an object patch', async () => {
    const handle = createDbMock();
    handle.stores.bookmarks = [{ id: 1, modifiedAt: 1 }, { id: 2, modifiedAt: 2 }];

    await handle.db.bookmarks.toCollection().modify((row: any) => {
      row.syncedAt = row.modifiedAt * 10;
    });
    expect(handle.stores.bookmarks).toEqual([
      { id: 1, modifiedAt: 1, syncedAt: 10 },
      { id: 2, modifiedAt: 2, syncedAt: 20 }
    ]);

    await handle.db.bookmarks.toCollection().modify({ syncedAt: 0 });
    expect(handle.stores.bookmarks.every((row: any) => row.syncedAt === 0)).toBe(true);
  });

  it('stats is a table so dashboards that read it do not crash', async () => {
    const handle = createDbMock(undefined, { autoIds: true });
    const id = await handle.db.stats.add({ url: 'https://example.com', host: 'example.com', visitedAt: 1 });
    expect(id).toBe(1);
    expect(handle.stores.stats).toHaveLength(1);
    expect(await handle.db.stats.toArray()).toHaveLength(1);
  });

  it('map settings expose get/put/delete/clear/toArray and return undefined for a missing key', async () => {
    const handle = createDbMock(undefined, { mapSettings: true });
    const settings = handle.stores.settings as Map<string, any>;

    expect(await handle.db.settings.get('missing')).toBeUndefined();
    await handle.db.settings.put({ key: 'a', value: 1 });
    await handle.db.settings.put({ key: 'b', value: 2 });
    expect(settings.get('a')).toBe(1);
    expect(await handle.db.settings.get('a')).toEqual({ value: 1 });
    expect(await handle.db.settings.toArray()).toEqual([
      { key: 'a', value: 1 },
      { key: 'b', value: 2 }
    ]);

    await handle.db.settings.delete('a');
    expect(settings.has('a')).toBe(false);

    await handle.db.settings.clear();
    expect(settings.size).toBe(0);
  });

  it('plain settings keep the legacy { key, value } shape and offer the same façade', async () => {
    const handle = createDbMock();
    expect(await handle.db.settings.get('missing')).toBeUndefined();
    await handle.db.settings.put({ key: 'a', value: 1 });
    expect(await handle.db.settings.get('a')).toEqual({ key: 'a', value: 1 });
    expect(await handle.db.settings.toArray()).toEqual([{ key: 'a', value: 1 }]);
    await handle.db.settings.delete('a');
    expect(await handle.db.settings.get('a')).toBeUndefined();
  });

  it('reset clears rows, settings, stats and the id cursor', async () => {
    const handle = createDbMock(undefined, { autoIds: true, mapSettings: true });
    await handle.db.bookmarks.add({ syncId: 'a' });
    await handle.db.settings.put({ key: 'a', value: 1 });
    handle.stores.stats = [{ id: 1 }];

    handle.reset();

    expect(handle.stores.bookmarks).toEqual([]);
    expect(handle.stores.stats).toEqual([]);
    expect(handle.stores.nextBookmarkId).toBe(1);
    expect((handle.stores.settings as Map<string, any>).size).toBe(0);
  });

  it('onTransaction hook wraps the call-through without replacing the spy', async () => {
    const handle = createDbMock();
    const seen: boolean[] = [];
    handle.hooks.onTransaction = (active: boolean) => seen.push(active);

    await handle.db.transaction('rw', handle.db.bookmarks, async () => 42);

    expect(seen).toEqual([true, false]);
    expect(handle.spies.bookmarks.toArray).toBeDefined();
    expect(handle.db.transaction).toBeDefined();
  });
});
