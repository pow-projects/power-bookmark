import { describe, it, expect, beforeEach, vi } from 'vitest';
import { tick } from 'svelte';
import BookmarkList from '../../src/components/management/bookmarks/BookmarkList.svelte';

vi.mock('../../src/lib/db', async () => {
  const { dbMock } = await import('../helpers/db-mock');
  return { db: dbMock.db, default: dbMock.db };
});

import { dbMock } from '../helpers/db-mock';

vi.mock('../../src/lib/bookmarks/bookmark-manager', async (importOriginal) => {
  const actual = (await importOriginal()) as any;
  return {
    ...actual,
    BookmarkManager: {
      ...actual.BookmarkManager,
      getFolders: vi.fn(async () => [
        {
          id: 'f-dev',
          title: 'Development',
          path: 'Bookmarks bar/Development',
          depth: 1,
          displayName: 'Development'
        }
      ]),
      openBookmark: vi.fn(),
      updateBookmark: vi.fn(),
      ensureFolderPath: vi.fn()
    }
  };
});

vi.mock('../../src/lib/archive/archive-cloud', () => ({
  getCloudArchiveIndexCache: vi.fn(async () => [])
}));

vi.stubGlobal('browser', {
  i18n: {
    getMessage: vi.fn((key: string) => key)
  },
  runtime: {
    sendMessage: vi.fn(async () => ({ ok: true }))
  },
  storage: {
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn()
    },
    local: {
      get: vi.fn(async () => ({})),
      set: vi.fn(async () => {}),
      remove: vi.fn(async () => {})
    }
  },
  bookmarks: {
    get: vi.fn(async () => [{ id: 'bm-1', title: 'Test' }]),
    move: vi.fn(async () => {}),
    remove: vi.fn(async () => {})
  }
});

describe('BookmarkList.svelte - Overcrowded Folder Banner Removal Regression', () => {
  let target: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = '';
    target = document.body;
    dbMock.reset();
  });

  it('does not render overcrowded folder banner even when a folder contains >= 50 bookmarks', async () => {
    // 52 bookmarks in "Bookmarks bar/Development"
    dbMock.stores.bookmarks = Array.from({ length: 52 }, (_, i) => ({
      id: i + 1,
      syncId: `sync-${i}`,
      bookmarkId: `bm-${i}`,
      url: `https://dev.example.com/${i}`,
      title: `Dev Bookmark ${i}`,
      description: '',
      folderPath: 'Bookmarks bar/Development',
      createdAt: Date.now() - i * 1000,
      modifiedAt: Date.now(),
      visitCount: 0
    }));

    const component = new BookmarkList({
      target,
      props: {
        folders: [
          {
            id: 'f-dev',
            title: 'Development',
            path: 'Bookmarks bar/Development',
            depth: 1,
            displayName: 'Development'
          }
        ]
      }
    });

    await component.loadBookmarks();
    await tick();

    const banner = document.querySelector('.overcrowded-folder-banner');
    expect(banner).toBeNull();
  });

  it('does not render banner when folder contains < 50 bookmarks', async () => {
    dbMock.stores.bookmarks = Array.from({ length: 49 }, (_, i) => ({
      id: i + 1,
      syncId: `sync-${i}`,
      bookmarkId: `bm-${i}`,
      url: `https://dev.example.com/${i}`,
      title: `Dev Bookmark ${i}`,
      description: '',
      folderPath: 'Bookmarks bar/Development',
      createdAt: Date.now() - i * 1000,
      modifiedAt: Date.now(),
      visitCount: 0
    }));

    const component = new BookmarkList({
      target,
      props: {
        folders: []
      }
    });

    await component.loadBookmarks();
    await tick();

    const banner = document.querySelector('.overcrowded-folder-banner');
    expect(banner).toBeNull();
  });
});

