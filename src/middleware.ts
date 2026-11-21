import { defineMiddleware } from 'astro:middleware';
import { getEnv } from '@/lib/env';
import { getSessionUser, SESSION_COOKIE } from '@/lib/auth/session';
import { ADMIN_SESSION_COOKIE, adminCookieOptions, createAdminSession, verifyAdminSession } from '@/lib/auth/admin-session';

// ADR-048: bộ security headers cho MỌI response động. Chỉ gắn khi build production
// (import.meta.env.DEV true dưới npm run dev) — dev toolbar + Vite HMR cần inline
// script/eval nên CSP sẽ phá trải nghiệm dev, còn prod không dùng đến chúng.
// Tradeoff CSP: script/style 'unsafe-inline' vì theme-init + astro-island runtime
// là script inline và Tailwind dùng style attribute; phần phòng XSS thật nằm ở
// auto-escape (không set:html) — CSP ở đây chống MIME-sniff/framing/data-exfil.
function withSecurityHeaders(response: Response): Response {
  if (import.meta.env.DEV) return response;
  // Response.redirect() tạo response với headers IMMUTABLE — set() trực tiếp sẽ
  // throw (TypeError) và Astro trả 500. Clone sang Headers mới + rebuild response;
  // body stream giữ nguyên, status/Location/Content-Length copy y hệt.
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  headers.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      // ADR-098: static.cloudflareinsights.com = beacon Web Analytics mà zone
      // Cloudflare tự inject vào mọi trang (không có trong code app).
      // ADR-190: marketing pixels (GA4/Meta/OpenAI) — consent-gated: các host
      // googletagmanager / facebook / openai bên dưới chỉ được gọi SAU khi visitor
      // bấm "Đồng ý" ở banner (src/components/MarketingPixels.astro).
      // ADR-193: GTM container nạp tag Google Ads conversion → googleadservices +
      // googleads.g.doubleclick.net (+ td.doubleclick.net iframe). KHÔNG có
      // 'unsafe-eval' — GTM Custom JavaScript Variables chủ ý không chạy.
      "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://www.googletagmanager.com https://connect.facebook.net https://bzrcdn.openai.com https://www.googleadservices.com https://googleads.g.doubleclick.net",
      "style-src 'self' 'unsafe-inline'",
      // ADR-198: cộng https://vietqr.app cho ảnh QR VietQR động ở trang checkout.
      "img-src 'self' https://lh3.googleusercontent.com https://avatars.githubusercontent.com https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com https://www.facebook.com https://bzr.openai.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://vietqr.app data:",
      // ADR-098: Vite inline mọi asset < 4KB thành data URI — subset woff2 nhỏ
      // của Fontsource (vd Be Vietnam Pro subset ~2KB) nằm ngay trong CSS.
      "font-src 'self' data:",
      // ADR-098: beacon Web Analytics POST số liệu RUM về cloudflareinsights.com.
      // ADR-190: endpoint thu số liệu của GA4/Meta/OpenAI Ads (consent-gated).
      "connect-src 'self' https://cloudflareinsights.com https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com https://www.facebook.com https://connect.facebook.net https://bzr.openai.com https://bzrcdn.openai.com https://pagead2.googlesyndication.com https://www.googleadservices.com https://googleads.g.doubleclick.net",
      // Form consent OAuth POST /api/oauth/authorize — liệt kê tường minh origin
      // staging: popup connector (claude.ai…) từng bị chặn form-action dù cùng
      // origin (console "violates form-action 'self'") — thêm URL tuyệt đối
      // chống biến thể origin của popup; 'self' vẫn lo phần local/dev.
      "form-action 'self' https://app.khoa.engineer https://mcp.khoa.engineer https://staging.viecnhanhai.com https://mcp-staging.viecnhanhai.com https://viecnhanhai.com https://mcp.viecnhanhai.com",
      // ADR-190: iframe phụ trợ của GA4 (googletagmanager) / Meta Pixel (facebook) — consent-gated.
      "frame-src 'self' https://www.googletagmanager.com https://www.facebook.com https://td.doubleclick.net",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "object-src 'none'",
    ].join('; ')
  );
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// Route riêng tư: chưa đăng nhập → bắt đăng nhập (ADR-006). /profile là tiền tố
// của /profiles và giờ redirect sang /wallet (ADR-041) — giữ ở lại cho link cũ
// còn hoạt động. ADR-044: /jobs (cả danh sách lẫn chi tiết) vào vùng riêng tư —
// việc làm là database ngầm, không còn trang public; danh sách redirect về /dashboard.
// /security (ADR-062): cài đặt bảo mật tách khỏi /wallet — cần đăng nhập nhưng
// KHÔNG ép onboarding (user mới có quyền thêm passkey/đổi mật khẩu trước khi lấp ví).
// /admin có nhánh riêng bên dưới (ADR-045/046) — KHÔNG nằm trong PRIVATE_PREFIXES.
// /mcp (ADR-064) = trang quản lý token MCP — riêng tư, không ép onboarding.
// /overview (ADR-071) = Tổng quan dashboard — riêng tư, không ép onboarding (empty-state dẫn về /wallet).
// ADR-198: /checkout — trang thanh toán đơn gói việc (riêng tư, KHÔNG ép onboarding
// — user có thể thanh toán khi hồ sơ chưa lấp đầy). ADR-223: /nap-viec (giờ là
// /upgrade, ADR-235) thay /checkout làm nơi mua trong app — cùng chính sách
// (riêng tư, không ép onboarding); /nap-viec cũ chỉ còn redirect 301.
// ADR-224: /credits (thống kê lượt dùng/credit) riêng tư nhưng không ép onboarding.
const PRIVATE_PREFIXES = ['/credits', '/dashboard', '/cv/', '/jobs', '/mcp', '/overview', '/profile', '/profiles', '/settings', '/wallet', '/security', '/checkout', '/upgrade'];
// Route ép onboarding (ADR-041/044, wallet-first): đã đăng nhập mà chưa onboarded thì
// đẩy về /wallet điền Hồ sơ cơ bản. KHÔNG chứa /wallet (tránh vòng lặp redirect);
// /api/* không khớp prefix nào trong cả hai danh sách nên API route tự kiểm tra
// requireUser.
const FORCE_ONBOARDING_PREFIXES = ['/dashboard', '/cv/', '/jobs', '/profile', '/profiles'];

export const onRequest = defineMiddleware(async (context, next) => {
  const env = getEnv(context.locals);
  const user = await getSessionUser(env.DB, context.cookies.get(SESSION_COOKIE)?.value);
  context.locals.user = user ?? undefined;

  const path = context.url.pathname;

  // Khu quản trị /admin* (ADR-045/046, sửa bởi ADR-047): cookie phiên quản trị
  // hợp lệ → qua. KHÔNG còn đường vào qua phiên user thường (dù email là ai) —
  // guest và user thường đều về /admin/login để đăng nhập quản trị riêng.
  if (path.startsWith('/admin')) {
    if (path === '/admin/login') return withSecurityHeaders(await next());
    const adminCookie = context.cookies.get(ADMIN_SESSION_COOKIE)?.value;
    if (adminCookie && (await verifyAdminSession(env.AUTH_SECRET ?? '', adminCookie))) {
      context.locals.adminAuthed = true;
      // ADR-305: gia hạn trượt — mỗi lần vào /admin mint lại cookie hết hạn mới
      // (stateless, không DB): dùng đều thì không bao giờ phải nhập lại OTP.
      const fresh = await createAdminSession(env.AUTH_SECRET ?? '');
      if (fresh && fresh !== adminCookie) {
        context.cookies.set(ADMIN_SESSION_COOKIE, fresh, adminCookieOptions());
      }
      return withSecurityHeaders(await next());
    }
    return withSecurityHeaders(context.redirect('/admin/login'));
  }

  const isPrivate = PRIVATE_PREFIXES.some((p) => path.startsWith(p));
  if (isPrivate && !user) {
    // Giữ nguyên query khi đẩy đi đăng nhập (ADR-089): consent OAuth ở
    // /mcp/connect cần client_id/redirect_uri/code_challenge/state sống sót
    // qua vòng đăng nhập — mất query là hỏng cả flow kết nối.
    return withSecurityHeaders(context.redirect(`/login?redirect=${encodeURIComponent(path + context.url.search)}`));
  }

  // Chưa onboarding (ADR-041/044, wallet-first) → ép về /wallet điền Hồ sơ cơ bản.
  if (user && !user.onboarded) {
    const needsOnboarding = FORCE_ONBOARDING_PREFIXES.some((p) => path.startsWith(p));
    if (needsOnboarding) {
      return withSecurityHeaders(context.redirect(`/wallet?next=${encodeURIComponent(path)}`));
    }
  }

  return withSecurityHeaders(await next());
});
