import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildGithubAuthUrl, exchangeGithubCode } from './github';

// Test HTTP boundary GitHub OAuth: token exchange + /user + /user/emails (mock fetch).

const OPTIONS = {
  clientId: 'gh-client',
  clientSecret: 'gh-secret',
  code: 'gh-code',
  redirectUri: 'https://app.example.com/api/auth/github/callback',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

/** fetch mock: call 1 = token, call 2 = /user, call 3 = /user/emails. */
function stubGithubFlow(token: unknown, user: unknown, emails: unknown): ReturnType<typeof vi.fn> {
  return vi
    .fn()
    .mockResolvedValueOnce(jsonResponse(token))
    .mockResolvedValueOnce(jsonResponse(user))
    .mockResolvedValueOnce(jsonResponse(emails));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildGithubAuthUrl', () => {
  it('sinh URL consent GitHub đúng tham số', () => {
    const url = new URL(buildGithubAuthUrl({ clientId: 'gh', redirectUri: 'https://app/cb', state: 's.t' }));
    expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(url.searchParams.get('scope')).toBe('read:user user:email');
    expect(url.searchParams.get('state')).toBe('s.t');
  });
});

describe('exchangeGithubCode', () => {
  it('happy path: lấy email primary+verified, subject là user id, lưu metadata profile (ADR-040)', async () => {
    const fetchMock = stubGithubFlow(
      { access_token: 'tok' },
      {
        id: 42,
        login: 'anhnv',
        name: 'Anh Nguyễn',
        avatar_url: 'https://avatars.example.com/42',
        html_url: 'https://github.com/anhnv',
        blog: 'https://anhnv.dev',
        location: 'Hà Nội',
      },
      [
        { email: 'private@example.com', primary: false, verified: true },
        { email: 'a@example.com', primary: true, verified: true },
      ]
    );
    vi.stubGlobal('fetch', fetchMock);

    const profile = await exchangeGithubCode(OPTIONS);
    expect(profile).toEqual({
      subject: '42',
      email: 'a@example.com',
      name: 'Anh Nguyễn',
      avatarUrl: 'https://avatars.example.com/42',
      profileJson: JSON.stringify({
        login: 'anhnv',
        profileUrl: 'https://github.com/anhnv',
        website: 'https://anhnv.dev',
        location: 'Hà Nội',
      }),
    });
    // Authorization header dùng access_token vừa exchange
    const userInit = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect((userInit.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('profile thiếu html_url/blog/location → profileJson chỉ còn login, không field rỗng', async () => {
    vi.stubGlobal(
      'fetch',
      stubGithubFlow({ access_token: 'tok' }, { id: 42, login: 'anhnv', blog: '' }, [
        { email: 'a@example.com', primary: true, verified: true },
      ])
    );

    const profile = await exchangeGithubCode(OPTIONS);
    expect(JSON.parse(profile.profileJson ?? '{}')).toEqual({ login: 'anhnv' });
  });

  it('token response không có access_token → throw kèm error của GitHub', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'bad_verification_code' })));
    await expect(exchangeGithubCode(OPTIONS)).rejects.toThrow(/bad_verification_code/);
  });

  it('token endpoint 5xx → throw kèm status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 503)));
    await expect(exchangeGithubCode(OPTIONS)).rejects.toThrow(/503/);
  });

  it('không có email primary verified → từ chối (ADR-016: chỉ liên kết email đã xác minh)', async () => {
    vi.stubGlobal(
      'fetch',
      stubGithubFlow({ access_token: 'tok' }, { id: 42, login: 'anhnv' }, [
        { email: 'a@example.com', primary: true, verified: false },
      ])
    );
    await expect(exchangeGithubCode(OPTIONS)).rejects.toThrow(/verified primary email/);
  });

  it('API profile lỗi → throw', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ access_token: 'tok' }))
        .mockResolvedValueOnce(jsonResponse({}, 401))
        .mockResolvedValueOnce(jsonResponse([], 401))
    );
    await expect(exchangeGithubCode(OPTIONS)).rejects.toThrow(/profile request failed/);
  });
});
