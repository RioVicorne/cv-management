const GITHUB_AUTHORIZE = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN = 'https://github.com/login/oauth/access_token';

export function buildGithubAuthUrl(options: { clientId: string; redirectUri: string; state: string }): string {
  const params = new URLSearchParams({
    client_id: options.clientId,
    redirect_uri: options.redirectUri,
    scope: 'read:user user:email',
    state: options.state,
  });
  return `${GITHUB_AUTHORIZE}?${params}`;
}

export async function exchangeGithubCode(options: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
}): Promise<{
  subject: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  profileJson: string | null;
}> {
  const tokenResponse = await fetch(GITHUB_TOKEN, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: options.clientId,
      client_secret: options.clientSecret,
      code: options.code,
      redirect_uri: options.redirectUri,
    }),
  });
  if (!tokenResponse.ok) throw new Error(`GitHub token exchange failed (${tokenResponse.status})`);
  const token = (await tokenResponse.json()) as { access_token?: string; error?: string };
  if (!token.access_token) throw new Error(`GitHub returned no access token: ${token.error ?? 'unknown error'}`);

  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.access_token}`,
    // ASCII-only (no diacritics): non-ASCII header values throw in workers fetch.
    'User-Agent': 'Viec Nhanh AI',
    'X-GitHub-Api-Version': '2026-03-10',
  };
  const [userResponse, emailsResponse] = await Promise.all([
    fetch('https://api.github.com/user', { headers }),
    fetch('https://api.github.com/user/emails', { headers }),
  ]);
  if (!userResponse.ok || !emailsResponse.ok) throw new Error('GitHub profile request failed');

  const user = (await userResponse.json()) as {
    id?: number;
    name?: string | null;
    login?: string;
    avatar_url?: string | null;
    html_url?: string;
    blog?: string | null;
    location?: string | null;
  };
  const emails = (await emailsResponse.json()) as Array<{
    email?: string;
    primary?: boolean;
    verified?: boolean;
  }>;
  const email = emails.find((item) => item.primary && item.verified)?.email;
  if (!user.id || !email) throw new Error('GitHub account has no verified primary email');

  // Metadata công khai dùng để prefill onboarding (ADR-040) — bỏ field rỗng.
  const profile: Record<string, string> = {};
  if (user.login) profile.login = user.login;
  if (user.html_url) profile.profileUrl = user.html_url;
  if (user.blog) profile.website = user.blog;
  if (user.location) profile.location = user.location;

  return {
    subject: String(user.id),
    email,
    name: user.name || user.login || null,
    avatarUrl: user.avatar_url ?? null,
    profileJson: Object.keys(profile).length ? JSON.stringify(profile) : null,
  };
}
