import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { tick } from 'svelte';

vi.mock('chart.js', () => {
  class Chart {
    static register = vi.fn();
    data: { labels: any[]; datasets: any[] };
    constructor() {
      this.data = { labels: [], datasets: [] };
    }
    update() {}
    destroy() {}
  }
  return { Chart, registerables: [], register: vi.fn(), default: { Chart, registerables: [], register: vi.fn() } };
});

vi.mock('../../src/lib/db', async () => {
  const { dbMock } = await import('../helpers/db-mock');
  return { db: dbMock.db, default: dbMock.db };
});

import { dbMock } from '../helpers/db-mock';

vi.mock('../../src/lib/sync/sync-conflict-store', () => ({
  hasPendingConflicts: vi.fn().mockResolvedValue(false)
}));

import App from '../../src/entrypoints/management/App.svelte';

describe('Sidebar Responsive Collapse & Instant Tooltip', () => {
  let target: HTMLElement;
  let mediaQueryListeners: ((e: any) => void)[] = [];
  let currentMatches = false;

  beforeEach(() => {
    target = document.createElement('div');
    document.body.appendChild(target);
    mediaQueryListeners = [];
    currentMatches = false;

    // Mock matchMedia
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: currentMatches,
      media: query,
      onchange: null,
      addListener: vi.fn((fn: any) => mediaQueryListeners.push(fn)),
      removeListener: vi.fn((fn: any) => {
        mediaQueryListeners = mediaQueryListeners.filter(l => l !== fn);
      }),
      addEventListener: vi.fn((event: string, fn: any) => {
        if (event === 'change') mediaQueryListeners.push(fn);
      }),
      removeEventListener: vi.fn((event: string, fn: any) => {
        if (event === 'change') {
          mediaQueryListeners = mediaQueryListeners.filter(l => l !== fn);
        }
      }),
      dispatchEvent: vi.fn()
    }));
  });

  afterEach(() => {
    if (target && target.parentNode) {
      target.parentNode.removeChild(target);
    }
  });

  describe('1. Responsive Sidebar Collapse', () => {
    it('initializes as expanded when window is wide (> 1024px)', async () => {
      currentMatches = false;
      const app = new App({ target });
      await tick();

      const sidebar = target.querySelector('aside.sidebar');
      expect(sidebar).not.toBeNull();
      expect(sidebar?.classList.contains('collapsed')).toBe(false);

      const title = target.querySelector('.sidebar-header h1');
      expect(title).not.toBeNull();

      app.$destroy();
    });

    it('initializes as collapsed when window is narrow (<= 1024px)', async () => {
      currentMatches = true;
      const app = new App({ target });
      await tick();

      const sidebar = target.querySelector('aside.sidebar');
      expect(sidebar).not.toBeNull();
      expect(sidebar?.classList.contains('collapsed')).toBe(true);

      const title = target.querySelector('.sidebar-header h1');
      expect(title).toBeNull();

      app.$destroy();
    });

    it('dynamically updates collapse state when viewport media query triggers', async () => {
      currentMatches = false;
      const app = new App({ target });
      await tick();

      const sidebar = target.querySelector('aside.sidebar');
      expect(sidebar?.classList.contains('collapsed')).toBe(false);

      // Trigger viewport resize to narrow
      for (const listener of mediaQueryListeners) {
        listener({ matches: true } as any);
      }
      await tick();

      expect(sidebar?.classList.contains('collapsed')).toBe(true);

      // Trigger viewport resize back to wide
      for (const listener of mediaQueryListeners) {
        listener({ matches: false } as any);
      }
      await tick();

      expect(sidebar?.classList.contains('collapsed')).toBe(false);

      app.$destroy();
    });

    it('allows user to manually toggle collapse state via collapse button', async () => {
      currentMatches = false;
      const app = new App({ target });
      await tick();

      const sidebar = target.querySelector('aside.sidebar');
      const toggleBtn = target.querySelector('.collapse-toggle') as HTMLButtonElement;
      expect(sidebar?.classList.contains('collapsed')).toBe(false);

      // Click to collapse
      toggleBtn.click();
      await tick();
      expect(sidebar?.classList.contains('collapsed')).toBe(true);

      // Click to expand
      toggleBtn.click();
      await tick();
      expect(sidebar?.classList.contains('collapsed')).toBe(false);

      app.$destroy();
    });

    it('cleans up media query listener on unmount', async () => {
      const removeEventListenerSpy = vi.fn();
      window.matchMedia = vi.fn().mockReturnValue({
        matches: false,
        media: '(max-width: 1024px)',
        addEventListener: vi.fn(),
        removeEventListener: removeEventListenerSpy
      });

      const app = new App({ target });
      await tick();
      app.$destroy();

      expect(removeEventListenerSpy).toHaveBeenCalled();
    });
  });

  describe('2. Instant Hover Tooltip for Sidebar Buttons', () => {
    it('sets data-tooltip and aria-label on nav buttons and theme toggle when collapsed', async () => {
      currentMatches = true;
      const app = new App({ target });
      await tick();

      const navButtons = target.querySelectorAll<HTMLButtonElement>('.nav-item');
      expect(navButtons.length).toBe(3);

      // Dashboard
      expect(navButtons[0].getAttribute('data-tooltip')).toBe(i18n.t('nav.dashboard'));
      expect(navButtons[0].getAttribute('aria-label')).toBe(i18n.t('nav.dashboard'));
      expect(navButtons[0].hasAttribute('title')).toBe(false);

      // Bookmarks
      expect(navButtons[1].getAttribute('data-tooltip')).toBe(i18n.t('nav.bookmarks'));
      expect(navButtons[1].getAttribute('aria-label')).toBe(i18n.t('nav.bookmarks'));
      expect(navButtons[1].hasAttribute('title')).toBe(false);

      // Settings
      expect(navButtons[2].getAttribute('data-tooltip')).toBe(i18n.t('nav.settings'));
      expect(navButtons[2].getAttribute('aria-label')).toBe(i18n.t('nav.settings'));
      expect(navButtons[2].hasAttribute('title')).toBe(false);

      // Collapse toggle
      const collapseBtn = target.querySelector<HTMLButtonElement>('.collapse-toggle');
      expect(collapseBtn?.getAttribute('data-tooltip')).toBe(i18n.t('nav.sidebarExpand'));
      expect(collapseBtn?.getAttribute('aria-label')).toBe(i18n.t('nav.sidebarExpand'));
      expect(collapseBtn?.hasAttribute('title')).toBe(false);

      // Theme toggle
      const themeBtn = target.querySelector<HTMLButtonElement>('.theme-btn');
      expect(themeBtn?.getAttribute('data-tooltip')).toBeTruthy();
      expect(themeBtn?.getAttribute('aria-label')).toBeTruthy();
      expect(themeBtn?.hasAttribute('title')).toBe(false);

      app.$destroy();
    });

    it('removes data-tooltip from nav items when sidebar is expanded', async () => {
      currentMatches = false;
      const app = new App({ target });
      await tick();

      const navButtons = target.querySelectorAll<HTMLButtonElement>('.nav-item');
      expect(navButtons[0].getAttribute('data-tooltip')).toBeNull();
      expect(navButtons[1].getAttribute('data-tooltip')).toBeNull();
      expect(navButtons[2].getAttribute('data-tooltip')).toBeNull();

      // But retains aria-label for accessibility
      expect(navButtons[0].getAttribute('aria-label')).toBe(i18n.t('nav.dashboard'));

      // Collapse button has collapse tooltip
      const collapseBtn = target.querySelector<HTMLButtonElement>('.collapse-toggle');
      expect(collapseBtn?.getAttribute('data-tooltip')).toBe(i18n.t('nav.sidebarCollapse'));
      expect(collapseBtn?.getAttribute('aria-label')).toBe(i18n.t('nav.sidebarCollapse'));

      app.$destroy();
    });

    it('ensures no delayed title attributes exist on collapsed interactive elements', async () => {
      currentMatches = true;
      const app = new App({ target });
      await tick();

      const interactiveElements = target.querySelectorAll('aside.sidebar button[title]');
      expect(interactiveElements.length).toBe(0);

      app.$destroy();
    });
  });
});
