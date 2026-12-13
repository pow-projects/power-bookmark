import { describe, it, expect, vi, afterEach } from 'vitest';

// Mock background dependencies to ensure clean isolation
vi.mock('../../src/lib/stats/stats-tracker', () => ({
  recordVisit: vi.fn().mockResolvedValue(undefined)
}));

vi.mock('../../src/lib/bookmarks/badge-manager', () => ({
  updateActionBadge: vi.fn().mockResolvedValue(undefined),
  setTaskIndicator: vi.fn(),
  resetTaskIndicator: vi.fn().mockResolvedValue(undefined)
}));

vi.mock('../../src/lib/db', () => ({
  default: {
    bookmarks: { where: vi.fn() },
    settings: { get: vi.fn(), put: vi.fn() }
  },
  db: {
    bookmarks: { where: vi.fn() },
    settings: { get: vi.fn(), put: vi.fn() }
  }
}));

vi.mock('../../src/lib/bookmarks/bookmark-manager', () => ({
  BookmarkManager: {
    listen: vi.fn(),
    syncAll: vi.fn().mockResolvedValue(undefined),
    isSyncMuted: false,
    setSyncMuted: vi.fn()
  }
}));

vi.mock('../../src/lib/sync/sync-engine', () => ({
  SyncEngine: {
    setupBackgroundAlarms: vi.fn(),
    triggerDebouncedSync: vi.fn(),
    sync: vi.fn().mockResolvedValue(undefined)
  }
}));

vi.mock('../../src/lib/ai/ai-queue', () => ({
  initAiQueue: vi.fn().mockResolvedValue(undefined),
  enqueueAiJob: vi.fn(),
  enqueueAiJobs: vi.fn(),
  cancelBookmarkAi: vi.fn(),
  cancelAllAi: vi.fn()
}));

vi.mock('../../src/lib/archive/archive-cloud', () => ({
  syncArchiveToCloudByBookmarkId: vi.fn(),
  syncPendingArchives: vi.fn().mockResolvedValue(undefined),
  restoreArchivesFromCloud: vi.fn(),
  deleteArchiveFromCloud: vi.fn(),
  refreshCloudArchiveIndex: vi.fn().mockResolvedValue(undefined),
  downloadArchiveOnDemand: vi.fn(),
  scanOrphanCloudArchives: vi.fn(),
  deleteOrphanCloudArchives: vi.fn(),
  fetchOrphanArchiveHtml: vi.fn()
}));

vi.mock('../../src/lib/archive/archive-queue', () => ({
  enqueueArchiveJob: vi.fn()
}));

import { setupVideoEmbedHeaderRules } from '../../src/entrypoints/background';

describe('setupVideoEmbedHeaderRules', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('1. Chrome environment', () => {
    it('configures declarativeNetRequest rules with Chrome extension initiator domain', async () => {
      const mockUpdateDynamicRules = vi.fn().mockResolvedValue(undefined);
      const chromeExtensionId = 'chrome-test-id-1234567890abcdef';

      vi.stubGlobal('browser', undefined);
      vi.stubGlobal('chrome', {
        runtime: {
          getURL: vi.fn((path: string = '') => `chrome-extension://${chromeExtensionId}/${path}`),
          id: chromeExtensionId
        },
        declarativeNetRequest: {
          updateDynamicRules: mockUpdateDynamicRules
        }
      });

      await setupVideoEmbedHeaderRules();

      expect(mockUpdateDynamicRules).toHaveBeenCalledTimes(1);

      const updateArgs = mockUpdateDynamicRules.mock.calls[0][0];
      expect(updateArgs.removeRuleIds).toEqual([9001, 9002, 9003, 9004, 9005, 9006, 9007, 9008]);
      expect(updateArgs.addRules).toHaveLength(8);

      // Verify invariant properties across all rules
      for (const rule of updateArgs.addRules) {
        expect(rule.condition.initiatorDomains).toEqual([chromeExtensionId]);
        expect(rule.condition.resourceTypes).toEqual(['sub_frame']);
        expect(rule.priority).toBe(1);
        expect(rule.action.type).toBe('modifyHeaders');
      }

      // Assert specific rule configurations
      const rule9001 = updateArgs.addRules.find((r: any) => r.id === 9001);
      expect(rule9001).toBeDefined();
      expect(rule9001.condition.urlFilter).toBe('||youtube.com/');
      expect(rule9001.action.requestHeaders).toEqual([
        { header: 'Referer', operation: 'set', value: 'https://www.google.com/' }
      ]);

      const rule9006 = updateArgs.addRules.find((r: any) => r.id === 9006);
      expect(rule9006).toBeDefined();
      expect(rule9006.condition.urlFilter).toBe('||naver.com/');
      expect(rule9006.action.requestHeaders).toEqual([
        { header: 'Referer', operation: 'set', value: 'https://tv.naver.com/' }
      ]);

      const rule9007 = updateArgs.addRules.find((r: any) => r.id === 9007);
      expect(rule9007).toBeDefined();
      expect(rule9007.condition.urlFilter).toBe('||kakao.com/');
      expect(rule9007.action.requestHeaders).toEqual([
        { header: 'Referer', operation: 'set', value: 'https://tv.kakao.com/' }
      ]);
    });

    it('falls back to chrome.runtime.id if getURL throws or returns empty', async () => {
      const mockUpdateDynamicRules = vi.fn().mockResolvedValue(undefined);
      const fallbackId = 'fallback-chrome-id';

      vi.stubGlobal('browser', undefined);
      vi.stubGlobal('chrome', {
        runtime: {
          getURL: vi.fn(() => ''),
          id: fallbackId
        },
        declarativeNetRequest: {
          updateDynamicRules: mockUpdateDynamicRules
        }
      });

      await setupVideoEmbedHeaderRules();

      expect(mockUpdateDynamicRules).toHaveBeenCalledTimes(1);
      const updateArgs = mockUpdateDynamicRules.mock.calls[0][0];
      expect(updateArgs.addRules).toHaveLength(8);
      for (const rule of updateArgs.addRules) {
        expect(rule.condition.initiatorDomains).toEqual([fallbackId]);
      }
    });
  });

  describe('2. Firefox environment', () => {
    it('configures declarativeNetRequest rules with Firefox moz-extension initiator domain', async () => {
      const mockUpdateDynamicRules = vi.fn().mockResolvedValue(undefined);
      const firefoxUuid = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';

      vi.stubGlobal('chrome', undefined);
      vi.stubGlobal('browser', {
        runtime: {
          getURL: vi.fn((path: string = '') => `moz-extension://${firefoxUuid}/${path}`)
        },
        declarativeNetRequest: {
          updateDynamicRules: mockUpdateDynamicRules
        }
      });

      await setupVideoEmbedHeaderRules();

      expect(mockUpdateDynamicRules).toHaveBeenCalledTimes(1);
      const updateArgs = mockUpdateDynamicRules.mock.calls[0][0];

      expect(updateArgs.removeRuleIds).toEqual([9001, 9002, 9003, 9004, 9005, 9006, 9007, 9008]);
      expect(updateArgs.addRules).toHaveLength(8);

      for (const rule of updateArgs.addRules) {
        expect(rule.condition.initiatorDomains).toEqual([firefoxUuid]);
        expect(rule.condition.resourceTypes).toEqual(['sub_frame']);
      }
    });
  });

  describe('3. Missing initiatorDomain fail-safe', () => {
    it('cleans up existing rules without adding new ones when neither getURL nor runtime.id returns a domain', async () => {
      const mockUpdateDynamicRules = vi.fn().mockResolvedValue(undefined);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      vi.stubGlobal('browser', undefined);
      vi.stubGlobal('chrome', {
        runtime: {
          getURL: vi.fn().mockReturnValue(''),
          id: undefined
        },
        declarativeNetRequest: {
          updateDynamicRules: mockUpdateDynamicRules
        }
      });

      await expect(setupVideoEmbedHeaderRules()).resolves.toBeUndefined();

      expect(mockUpdateDynamicRules).toHaveBeenCalledTimes(1);
      const callArg = mockUpdateDynamicRules.mock.calls[0][0];
      expect(callArg.removeRuleIds).toEqual([9001, 9002, 9003, 9004, 9005, 9006, 9007, 9008]);
      expect(callArg.addRules).toBeUndefined();

      expect(warnSpy).toHaveBeenCalledWith(
        '[DNR] Missing initiator domain, cleaning up and skipping rule setup'
      );
      warnSpy.mockRestore();
    });

    it('cleans up existing rules when getURL returns an invalid URL string and runtime.id is absent', async () => {
      const mockUpdateDynamicRules = vi.fn().mockResolvedValue(undefined);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      vi.stubGlobal('browser', {
        runtime: {
          getURL: vi.fn().mockReturnValue('invalid-url-without-protocol')
        },
        declarativeNetRequest: {
          updateDynamicRules: mockUpdateDynamicRules
        }
      });
      vi.stubGlobal('chrome', undefined);

      await expect(setupVideoEmbedHeaderRules()).resolves.toBeUndefined();

      expect(mockUpdateDynamicRules).toHaveBeenCalledTimes(1);
      const callArg = mockUpdateDynamicRules.mock.calls[0][0];
      expect(callArg.removeRuleIds).toEqual([9001, 9002, 9003, 9004, 9005, 9006, 9007, 9008]);
      expect(callArg.addRules).toBeUndefined();

      warnSpy.mockRestore();
    });
  });

  describe('4. Graceful error handling', () => {
    it('catches and logs errors when updateDynamicRules rejects without throwing', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const dnrError = new Error('DNR dynamic rule quota exceeded');
      const mockUpdateDynamicRules = vi.fn().mockRejectedValue(dnrError);

      vi.stubGlobal('browser', undefined);
      vi.stubGlobal('chrome', {
        runtime: {
          getURL: vi.fn().mockReturnValue('chrome-extension://chrome-test-id-1234567890abcdef/')
        },
        declarativeNetRequest: {
          updateDynamicRules: mockUpdateDynamicRules
        }
      });

      await expect(setupVideoEmbedHeaderRules()).resolves.toBeUndefined();

      expect(warnSpy).toHaveBeenCalledWith(
        '[DNR] Failed to register video embed header rules:',
        dnrError
      );
      warnSpy.mockRestore();
    });

    it('gracefully no-ops when declarativeNetRequest API is not available', async () => {
      vi.stubGlobal('browser', {});
      vi.stubGlobal('chrome', {});

      await expect(setupVideoEmbedHeaderRules()).resolves.toBeUndefined();
    });
  });
});
