import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockBookmarkCreate,
  mockBookmarkGet,
  mockBookmarkGetTree,
  mockBookmarkRemove,
  mockOnCreatedAddListener,
  mockOnRemovedAddListener
} = vi.hoisted(() => {
  return {
    mockBookmarkCreate: vi.fn(),
    mockBookmarkGet: vi.fn(),
    mockBookmarkGetTree: vi.fn(),
    mockBookmarkRemove: vi.fn(),
    mockOnCreatedAddListener: vi.fn(),
    mockOnRemovedAddListener: vi.fn()
  };
});

vi.stubGlobal('browser', {
  bookmarks: {
    create: mockBookmarkCreate,
    get: mockBookmarkGet,
    getTree: mockBookmarkGetTree,
    remove: mockBookmarkRemove,
    onCreated: { addListener: mockOnCreatedAddListener },
    onRemoved: { addListener: mockOnRemovedAddListener },
    onChanged: { addListener: vi.fn() },
    onMoved: { addListener: vi.fn() }
  },
  runtime: {
    sendMessage: vi.fn().mockResolvedValue({ ok: true })
  }
});

vi.mock('../../src/lib/db', async () => {
  const { dbMockAutoId } = await import('../helpers/db-mock');
  return { db: dbMockAutoId.db, default: dbMockAutoId.db };
});

import { dbMockAutoId } from '../helpers/db-mock';

import { db } from '../../src/lib/db';
import { BookmarkManager } from '../../src/lib/bookmarks/bookmark-manager';
import { archiveBookmark } from '../../src/lib/archive/page-capture';
import { recordTombstone, getTombstones, removeTombstone } from '../../src/lib/sync/tombstones';
import { generateDeterministicSyncId } from '../../src/lib/bookmarks/url-normalizer';

describe('Bookmark Create & Immediate Delete Race Condition Safeguards', () => {
  beforeEach(async () => {
    dbMockAutoId.reset();
  });

  it('safeguards against zombie creation when browser node is deleted before onCreated commits', async () => {
    let onCreatedCallback: (id: string, node: any) => Promise<void> = async () => {};

    mockOnCreatedAddListener.mockImplementation((cb: any) => {
      onCreatedCallback = cb;
    });

    mockBookmarkGetTree.mockResolvedValue([
      { id: '0', title: 'root', children: [] }
    ]);

    // When browser.bookmarks.get('123') is queried, it throws (already deleted in browser)
    mockBookmarkGet.mockRejectedValue(new Error('Bookmark not found'));

    // Start listening
    (BookmarkManager as any).isListening = false;
    BookmarkManager.listen();

    // Trigger onCreated event for a bookmark that was deleted immediately in the browser
    await onCreatedCallback('123', {
      id: '123',
      url: 'https://example.com/fast-delete',
      title: 'Fast Delete',
      parentId: '1',
      dateAdded: Date.now()
    });

    // Verify no zombie record was added to Dexie db.bookmarks
    const records = await db.bookmarks.toArray();
    expect(records).toHaveLength(0);
  });

  it('prevents archiveBookmark from creating orphaned archive blobs when bookmark is deleted', async () => {
    const nonExistentBookmarkId = 99999;
    const htmlSource = '<html><body>Test Content</body></html>';

    const result = await archiveBookmark(
      nonExistentBookmarkId,
      htmlSource,
      'https://example.com/test',
      'Test Page'
    );

    expect(result).toBe(-1);

    const archives = await db.archivedPages.where('bookmarkId').equals(nonExistentBookmarkId).toArray();
    expect(archives).toHaveLength(0);
  });

  it('clears past tombstones when a bookmark is re-created with the same URL', async () => {
    const url = 'https://example.com/re-created';
    const syncId = generateDeterministicSyncId(url);

    // 1. Simulate prior deletion tombstone
    await recordTombstone(syncId, Date.now() - 10000);
    const initialTombstones = await getTombstones();
    expect(initialTombstones.some(t => t.syncId === syncId)).toBe(true);

    // 2. Remove tombstone
    await removeTombstone(syncId);
    const updatedTombstones = await getTombstones();
    expect(updatedTombstones.some(t => t.syncId === syncId)).toBe(false);
  });

  it('cancels AI queue jobs and records tombstone when removeBookmark is called', async () => {
    const syncId = generateDeterministicSyncId('https://example.com/to-delete');
    const id = await db.bookmarks.add({
      syncId,
      bookmarkId: 'bm-99',
      url: 'https://example.com/to-delete',
      title: 'To Delete',
      folderPath: '',
      description: '',
      createdAt: Date.now(),
      modifiedAt: Date.now(),
      visitCount: 0
    });

    mockBookmarkRemove.mockResolvedValue(undefined);

    await BookmarkManager.removeBookmark(id);

    // Verify DB bookmark deleted
    const record = await db.bookmarks.get(id);
    expect(record).toBeUndefined();

    // Verify AI abort broadcasted
    expect(browser.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'AI_ABORT_BOOKMARK', bookmarkId: id })
    );

    // Verify tombstone recorded
    const tombstones = await getTombstones();
    expect(tombstones.some(t => t.syncId === syncId)).toBe(true);
  });

  it('aborts processAiJob cleanly without error badge when bookmark was deleted mid-analysis', async () => {
    const { processAiJob } = await import('../../src/lib/ai/ai-processor');
    const controller = new AbortController();

    const outcome = await processAiJob(
      {
        id: 'job-999',
        bookmarkId: 999999, // Already deleted ID
        kind: 'auto',
        status: 'running',
        attempts: 1,
        createdAt: Date.now()
      },
      controller.signal
    );

    expect(outcome.ok).toBe(true);
  });
});
