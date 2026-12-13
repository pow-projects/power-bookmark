import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { svelte, vitePreprocess } from '@sveltejs/vite-plugin-svelte';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Regression floor for `npm run test:coverage`, set just below the measured baseline so
// a coverage drop fails the run instead of drifting silently. Re-measure with
// `npx vitest run --coverage` and lower/raise deliberately when the suite changes.
const COVERAGE_THRESHOLDS = {
  statements: 75,
  branches: 62,
  functions: 75,
  lines: 76,
};

export default defineConfig({
  plugins: [svelte({
    configFile: false,
    preprocess: [vitePreprocess()],
    compilerOptions: {
      compatibility: {
        componentApi: 4,
      },
    },
    // WXT auto-imports `i18n` (injected by @wxt-dev/i18n module at extension build time);
    // tests provide it via globalThis in tests/setup.ts. Same suppression as wxt.config.ts.
    onwarn(warning, handler) {
      if (warning.code === 'missing-declaration' && warning.message.includes("'i18n'")) return;
      handler?.(warning);
    },
  })],
  define: {
    __SYNC_COOLDOWN_MS__: 1000,
    __CHROME_EXTENSION_ID__: JSON.stringify(''),
    __FIREFOX_EXTENSION_ID__: JSON.stringify(''),
  },
  resolve: {
    alias: {
      '~': path.resolve(__dirname, './src'),
      '@': path.resolve(__dirname, './src'),
      '@@': path.resolve(__dirname, './'),
      '~~': path.resolve(__dirname, './')
    },
    // By default, Vitest resolves the 'svelte' package under SSR conditions, linking to the
    // SSR runtime (ssr.js) where onMount/onDestroy are no-ops. Under jsdom, this prevents Svelte
    // component lifecycles from executing at all, causing popup/component tests to get stuck in infinite loading.
    // Adding the 'browser' condition directs it to use the client runtime (index.js), ensuring
    // onMount and other lifecycle hooks work properly.
    conditions: ['browser']
  },
  test: {
    environment: 'jsdom',
    environmentOptions: {
      jsdom: {
        url: 'http://localhost/management.html'
      }
    },
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.ts'],
    // Vitest's default test timeout is 5000ms while hookTimeout is already 10000ms. The
    // slowest test in this suite measures ~1.5s locally (page-capture, archive-cloud retry
    // backoff), so a shared CI runner that is 2-3x slower can eat most of that headroom and
    // fail on wall-clock alone. 10s keeps real hangs detectable without racing the runner.
    testTimeout: 10000,
    // Vitest 5 defaults to the 'forks' pool and prints a performance hint suggesting
    // 'vmThreads' or isolate: false. Measured with `vitest doctor` on this suite
    // (baseline 8.48s): vmThreads/vmForks fail because vm contexts lack crypto.subtle
    // (src/lib/sync/crypto.ts), isolate: false loses the per-file Dexie mocks, and
    // maxWorkers: 5 is 42% slower on this 12-core box. 'threads' keeps every test green
    // and is the only measured faster option (~8%).
    pool: 'threads',
    coverage: {
      provider: 'v8',
      // Measure production code only: without this the v8 provider also reports
      // tests/helpers/*, which inflates the summary with test-support code. The glob is
      // limited to code extensions because `src/**` also matches locales/*.yml and
      // entrypoints/*/index.html, which the provider cannot parse (it logs a RolldownError
      // stack per asset on every run).
      include: ['src/**/*.{ts,svelte}'],
      reporter: ['text', 'html'],
      thresholds: COVERAGE_THRESHOLDS
    }
  }
});
