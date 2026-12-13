import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { settingsStore } = vi.hoisted(() => ({ settingsStore: new Map<string, any>() }));

vi.mock('../../src/lib/db', () => ({
  default: {
    settings: {
      get: async (key: string) => (settingsStore.has(key) ? { key, value: settingsStore.get(key) } : undefined),
      put: async (row: { key: string; value: any }) => {
        settingsStore.set(row.key, row.value);
      },
      delete: async (key: string) => {
        settingsStore.delete(key);
      }
    }
  }
}));

import { GoogleDriveAdapter } from '../../src/lib/sync/adapters/google-drive';
import { DropboxAdapter } from '../../src/lib/sync/adapters/dropbox';
import { createOAuthCredentialError } from '../../src/lib/sync/adapters/base';
import { classifyArchiveError } from '../../src/lib/archive/archive-cloud';

describe('createOAuthCredentialError', () => {
  it('OAuth 재인증이 필요한 오류 코드를 needsReauth로 표시한다', () => {
    const err: any = createOAuthCredentialError(
      'Google Drive refresh token exchange failed',
      '{"error":"invalid_grant","error_description":"Token has been expired or revoked."}'
    );
    expect(err.needsReauth).toBe(true);
    expect(err.message).toContain('invalid_grant');
    expect(err.message).toContain('Token has been expired or revoked.');
    // archive retry 계층이 백그라운드 인터랙티브 로그인을 열지 않도록 status는 붙이지 않는다
    expect(err.status).toBeUndefined();
  });

  it('일시적 서버 오류는 needsReauth로 표시하지 않는다', () => {
    const err: any = createOAuthCredentialError('Refresh failed', '{"error":"temporarily_unavailable"}');
    expect(err.needsReauth).toBeUndefined();
  });

  it('재인증 필요 오류는 archive 분류에서 auth로 되돌아가지 않는다(백그라운드 인터랙티브 로그인 방지)', () => {
    const err = createOAuthCredentialError(
      'Refresh failed',
      '{"error":"unauthorized_client","error_description":"Unauthorized"}'
    );
    expect(err.needsReauth).toBe(true);
    expect(classifyArchiveError(err)).toBe('permanent');
  });

  it('HTML/대용량 본문은 잘라내고 태그를 제거한다', () => {
    const html = `<html><body><h1>Proxy error</h1>${'x'.repeat(5000)}</body></html>`;
    const err: any = createOAuthCredentialError('Token exchange failed', html);
    expect(err.message).toContain('Proxy error');
    expect(err.message).not.toContain('<');
    expect(err.message.length).toBeLessThan(200);
    expect(err.needsReauth).toBeUndefined();
  });
});

describe('GoogleDriveAdapter refresh failure handling', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    settingsStore.clear();
    settingsStore.set('gdrive_client_id', 'client-id');
    settingsStore.set('gdrive_client_secret', 'client-secret');
    settingsStore.set('gdrive_access_token', 'expired-access-token');
    settingsStore.set('gdrive_token_expiry', '0');
    settingsStore.set('gdrive_refresh_token', 'refresh-token');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('refresh 토큰이 거부되면 needsReauth 오류로 원인을 보존해 전파한다', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      text: async () => '{"error":"invalid_grant","error_description":"Token has been expired or revoked."}'
    });

    const adapter = new GoogleDriveAdapter();
    await expect(adapter.authenticate()).rejects.toMatchObject({ needsReauth: true });
  });

  it('네트워크 오류는 needsReauth로 승격하지 않는다', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    const adapter = new GoogleDriveAdapter();
    let thrown: any = null;
    try {
      await adapter.authenticate();
    } catch (e) {
      thrown = e;
    }
    expect(thrown).not.toBeNull();
    expect(thrown?.needsReauth).toBeUndefined();
  });
});

describe('DropboxAdapter refresh failure handling', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    settingsStore.clear();
    settingsStore.set('dropbox_client_id', 'app-key');
    settingsStore.set('dropbox_client_secret', 'app-secret');
    settingsStore.set('dropbox_access_token', 'expired');
    settingsStore.set('dropbox_token_expiry', '0');
    settingsStore.set('dropbox_refresh_token', 'refresh-token');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('refresh 토큰 거부를 needsReauth로 전파한다', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      text: async () => '{"error":"invalid_grant"}'
    });

    const adapter = new DropboxAdapter();
    await expect(adapter.authenticate()).rejects.toMatchObject({ needsReauth: true });
  });
});
