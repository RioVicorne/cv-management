// Đọc cấu hình auth từ env với thông báo lỗi rõ ràng khi thiếu secrets.

/** Cookie chứa OAuth state (CSRF) trong lúc đi qua màn hình consent Google. */
export const STATE_COOKIE = 'cvm_oauth_state';

export interface GoogleAuthConfig {
  clientId: string;
  clientSecret: string;
  authSecret: string;
}

export interface ProviderAuthConfig {
  clientId: string;
  clientSecret: string;
  authSecret: string;
}

export function requireGithubConfig(env: CloudflareEnv): ProviderAuthConfig {
  const missing = (['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'AUTH_SECRET'] as const).filter(
    (k) => !env[k]
  );
  if (missing.length) throw new Error(`Auth chưa cấu hình — thiếu secrets: ${missing.join(', ')}`);
  return {
    clientId: env.GITHUB_CLIENT_ID!,
    clientSecret: env.GITHUB_CLIENT_SECRET!,
    authSecret: env.AUTH_SECRET!,
  };
}

export function requireGoogleConfig(env: CloudflareEnv): GoogleAuthConfig {
  const missing = (['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'AUTH_SECRET'] as const).filter(
    (k) => !env[k]
  );
  if (missing.length > 0) {
    throw new Error(
      `Auth chưa cấu hình — thiếu secrets: ${missing.join(', ')} (xem .dev.vars.example; ` +
        `với môi trường deploy dùng "npx wrangler secret put <TÊN> --env <env>")`
    );
  }
  return {
    clientId: env.GOOGLE_CLIENT_ID!,
    clientSecret: env.GOOGLE_CLIENT_SECRET!,
    authSecret: env.AUTH_SECRET!,
  };
}

/** Chỉ cho phép redirect về path nội bộ, chặn protocol-relative URL (//evil.com). */
export function sanitizeRedirect(value: string | null): string {
  if (value && value.startsWith('/') && !value.startsWith('//') && !/[\\\u0000-\u001f]/.test(value)) return value;
  return '/dashboard';
}
