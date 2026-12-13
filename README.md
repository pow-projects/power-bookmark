<p align="center">
  <img src="src/assets/icons/app-icon-128.png" alt="PowerBookmark" width="96" height="96" />
</p>

# PowerBookmark

A bookmark extension for Chrome (MV3) and Firefox that handles organizing, summarizing, offline archiving, and cloud sync of your bookmarks.

## Features

- **AI categorization & summaries** — reads the saved page's content, suggests the best folder from your existing hierarchy, and fills in tags plus a short summary on the bookmark.
- **Dashboard** — collection stats, frequently visited sites, and dead-link detection for batch cleanup.
- **Offline archive** — saves a full page as a single HTML file with inlined CSS, fonts, and images (ad/tracking scripts stripped), stored gzipped. View snapshots offline via the built-in viewer.
- **Cloud sync** — two-way merge across Google Drive, OneDrive, Dropbox, and WebDAV, with conflict resolution. Credentials are encrypted with AES-256.

## Development

```bash
npm install

# Dev server (extension auto-reload)
npm run dev:chrome
npm run dev:firefox

# Type check / tests
npm run compile
npm test

# Production build & store zip
npm run build:chrome && npm run zip:chrome
npm run build:firefox && npm run zip:firefox
```

Build output lands in `.output/chrome-mv3` and `.output/firefox-mv2` (zips: `.output/*.zip`).

### Development runner options

You can configure the Chrome runner port, persistent profile, and browser launch flags using environment variables (or in `.env`):

| Variable | Default | Description |
|---|---|---|
| `CHROMIUM_REMOTE_DEBUGGING_PORT` | `9222` | Remote debugging port for Chrome DevTools / MCP testing. |
| `CHROMIUM_PROFILE` | *(disposable)* | Path to a persistent Chrome user data directory (e.g. `./.chrome-profile`). Keeps logins, cookies, and extension storage across runs instead of discarding them on exit. |
| `CHROMIUM_RESTORE_SESSION` | `1` | Restores previous session cookies (e.g. Naver login `NID_AUT`/`NID_SES`) on startup when `CHROMIUM_PROFILE` is set. Set `0` to opt out. |
| `WXT_RUNNER_OPEN` | `true` | Set to `false` to start the dev server without automatically opening the browser. |
| `CHROMIUM_BIN` | *(auto-detected)* | Custom path to the Chrome or Chromium executable. |
| `CHROMIUM_NO_SANDBOX` | *(unset)* | Set to `1` to pass `--no-sandbox` (useful for unprivileged containers or WSL1). |

**Examples:**

```bash
# Run with a custom debugging port
CHROMIUM_REMOTE_DEBUGGING_PORT=9333 npm run dev:chrome

# Run with a persistent profile to keep logins between restarts
CHROMIUM_PROFILE=~/.pb-dev-profile npm run dev:chrome

# Both can also be set in your local .env file
echo "CHROMIUM_REMOTE_DEBUGGING_PORT=9222" >> .env
echo "CHROMIUM_PROFILE=./.chrome-profile" >> .env
```

## Tech stack

- [WXT](https://wxt.dev) — extension scaffolding (Chrome MV3 / Firefox)
- Svelte + TypeScript, `@wxt-dev/i18n` (en/ko)
- Dexie (IndexedDB) — bookmarks, archives, and AI queue storage
- Vercel AI SDK — Anthropic / OpenAI / Google providers

## License

[MIT](LICENSE)
