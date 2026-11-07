import type { APIRoute } from 'astro';

// Tombstone (ADR-186): xác minh email giờ bằng mã OTP nhập ngay trong form đăng ký,
// không còn link. Route chỉ còn GET để link cũ trong hộp thư không rơi vào 404 —
// cùng ngôn ngữ auth ADR-154 (nền gradient indigo đậm, card trắng, nút đen bo tròn).
// Inline CSS thuần vì trang không tải stylesheet app.
const retiredPage = () => new Response(
  `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Xác minh email · Việc Nhanh AI</title><style>
body{font:15px/1.65 'Be Vietnam Pro',system-ui,-apple-system,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;color:#0f172a;
background:linear-gradient(135deg,#1e1b4b 0%,#020617 55%,#1e1b4b 100%)}
body::before{content:'';position:fixed;inset:auto -20% -45% -15%;width:560px;height:560px;border-radius:50%;pointer-events:none;
background:radial-gradient(closest-side,rgba(129,140,248,.28),rgba(45,212,191,.14) 55%,transparent 78%);filter:blur(10px)}
.card{position:relative;max-width:440px;width:100%;background:#fff;border:1px solid #e2e8f0;border-radius:24px;padding:36px;box-shadow:0 24px 60px -12px rgba(2,6,23,.45)}
.brand{display:flex;align-items:center;gap:8px;font-weight:600;font-size:17px;letter-spacing:-.02em;margin-bottom:26px}
.dot{width:28px;height:28px;border-radius:9px;background:linear-gradient(135deg,#4f46e5,#7c3aed)}
h1{font-size:24px;font-weight:700;letter-spacing:-.025em;margin:0 0 8px}
p.lead{margin:0 0 24px;color:#64748b}
a.btn{display:flex;align-items:center;justify-content:center;height:48px;background:#0f172a;color:#fff;border-radius:9999px;padding:0 24px;font:600 14px/1 inherit;text-decoration:none;transition:opacity .15s}
a.btn:hover{opacity:.85}
.foot{margin:22px 0 0;font-size:12px;color:#94a3b8;text-align:center}
</style><main class="card"><p class="brand"><span class="dot" aria-hidden="true"></span>Việc Nhanh AI</p><h1>Liên kết đã ngừng sử dụng</h1><p class="lead">Xác minh email giờ dùng mã 6 số nhập ngay trong form đăng ký. Hãy đăng ký lại bằng email này để nhận mã mới.</p><a class="btn" href="/login?mode=register">Nhận mã xác minh mới</a><p class="foot">© 2026 Việc Nhanh AI · Bảo mật hồ sơ tại chỗ</p></main></html>`,
  { status: 410, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
);

export const GET: APIRoute = () => retiredPage();
