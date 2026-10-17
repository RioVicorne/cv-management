// Helpers truy cập Cloudflare bindings/vars từ locals — chuẩn hóa một chỗ
// vì @astrojs/cloudflare 12.x expose `locals.runtime.env` (xem src/env.d.ts).

export function getEnv(locals: App.Locals): CloudflareEnv {
  return locals.runtime.env;
}

export function isLocal(env: CloudflareEnv): boolean {
  return (env.ENVIRONMENT ?? 'local') === 'local';
}
