import { describe, it, expect, beforeEach, vi } from 'vitest';
import { tick } from 'svelte';

// G-2 regression test: BookmarkList.deleteArchive must send ARCHIVE_DELETE { syncId }
// to background as fire-and-forget along with local deletion.

vi.mock('../../src/lib/db', async () => {
  const { dbMock } = await import('../helpers/db-mock');
  return { db: dbMock.db, default: dbMock.db };
});

import { dbMock } from '../helpers/db-mock';

const sendMessage = vi.fn(async () => ({ ok: true }));
vi.stubGlobal('browser', {
  runtime: { sendMessage },
  storage: {
    onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    local: { get: vi.fn(async () => ({})), set: vi.fn(async () => {}), remove: vi.fn(async () => {}) },
  },
  bookmarks: { getTree: vi.fn(async () => [{ id: '0', title: 'root', children: [] }]) },
});

// toast-store must be safe even in absence of browser. Use real module as-is,
// isolating unnecessary global access with no-ops.
vi.mock('../../src/lib/ui/toast-store', () => ({
  showToast: vi.fn(),
  __esModule: true,
}));

describe('BookmarkList.deleteArchive → ARCHIVE_DELETE 전파 (G-2)', () => {
  let target: HTMLElement;
  beforeEach(() => {
    // The shared db mock exposes one real settings object, so state written by an earlier test
    // (archive tombstones in particular) is visible here. Reset before seeding each case.
    dbMock.reset();
    vi.stubGlobal('browser', {
      runtime: { sendMessage },
      storage: {
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
        local: { get: vi.fn(async () => ({})), set: vi.fn(async () => {}), remove: vi.fn(async () => {}) },
      },
      bookmarks: {
        getTree: vi.fn(async () => [{ id: '0', title: 'root', children: [] }]),
        remove: vi.fn(async () => {})
      },
    });
    document.body.innerHTML = '<div id="mount"></div>';
    target = document.getElementById('mount') as HTMLElement;
    dbMock.stores.bookmarks = [
      { id: 1, title: 'T', url: 'https://t.com', folderPath: '', createdAt: 1, visitCount: 0, bookmarkId: 'b1', syncId: 'sync-abc' },
    ];
    dbMock.stores.archivedPages = [{ id: 10, bookmarkId: 1, url: 'https://t.com', title: 'T', htmlBlob: new Blob() }];
    sendMessage.mockClear();
  });

  it('syncId가 있는 북마크의 아카이브 삭제 → ARCHIVE_DELETE { syncId } 전송 (fire-and-forget)', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    const { default: BookmarkList } = await import('../../src/components/management/BookmarkList.svelte');
    const comp: any = new BookmarkList({ target, props: { folders: [] } });
    await comp.loadBookmarks();
    await tick();

    await comp.deleteArchive(10);
    await tick();

    expect(dbMock.spies.archivedPages.delete).toHaveBeenCalledWith(10);
    expect(dbMock.spies.bookmarks.get).toHaveBeenCalledWith(1);
    expect(sendMessage).toHaveBeenCalledWith({ type: 'ARCHIVE_DELETE', syncId: 'sync-abc' });
    vi.unstubAllGlobals();
  });

  it('동기화된 아카이브 삭제 시 cloud_archive_index 캐시에서도 제거되어야 함', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    dbMock.stores.settings.cloud_archive_index = [
      { syncId: 'sync-abc', bookmarkId: 'b1', url: 'https://t.com', title: 'T', fileName: 'sync-abc.html', fileSize: 100, format: 'html', archivedAt: 100 }
    ];
    const { default: BookmarkList } = await import('../../src/components/management/BookmarkList.svelte');
    const comp: any = new BookmarkList({ target, props: { folders: [] } });
    await comp.loadBookmarks();
    await tick();

    await comp.deleteArchive(10);
    await tick();

    expect(dbMock.stores.settings.cloud_archive_index).toEqual([]);
    expect(dbMock.spies.archivedPages.delete).toHaveBeenCalledWith(10);
    vi.unstubAllGlobals();
  });

  it('북마크에 syncId가 없으면 ARCHIVE_DELETE 미전송 (가드)', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    dbMock.stores.bookmarks[0].syncId = undefined;
    const { default: BookmarkList } = await import('../../src/components/management/BookmarkList.svelte');
    const comp: any = new BookmarkList({ target, props: { folders: [] } });
    await comp.loadBookmarks();
    await tick();

    await comp.deleteArchive(10);
    await tick();

    expect(sendMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'ARCHIVE_DELETE' }));
    vi.unstubAllGlobals();
  });

  it('사용자가 취소(confirm=false)하면 삭제·전파 모두 수행하지 않음', async () => {
    vi.stubGlobal('confirm', vi.fn(() => false));
    const { default: BookmarkList } = await import('../../src/components/management/BookmarkList.svelte');
    const comp: any = new BookmarkList({ target, props: { folders: [] } });
    await comp.loadBookmarks();
    await tick();

    await comp.deleteArchive(10);
    await tick();

    expect(dbMock.spies.archivedPages.delete).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'ARCHIVE_DELETE' }));
    vi.unstubAllGlobals();
  });

  it('BookmarkManager.removeBookmark 호출 시 북마크 삭제와 함께 ARCHIVE_DELETE { syncId } 전파', async () => {
    const { BookmarkManager } = await import('../../src/lib/bookmarks/bookmark-manager');
    await BookmarkManager.removeBookmark(1);
    expect(sendMessage).toHaveBeenCalledWith({ type: 'ARCHIVE_DELETE', syncId: 'sync-abc' });
  });
});
