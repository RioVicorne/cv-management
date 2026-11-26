import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { describe, expect, it } from 'vitest';

// Navigation feedback + prefetch micro-cache (ADR-336) — sanity source-level:
// sw.js giữ đúng hình dạng lớp micro-cache (nhận diện header, TTL, guard
// redirect, xóa khi logout, nhánh prefetch TRƯỚC nhánh HTML navigation) và
// Base.astro có đủ progress bar + idle-prefetch. SW là plain script (không
// export) nên assert trên nguồn như manifest.test.ts.
const read = (p: string) => readFileSync(new URL(['../../', p].join('/'), import.meta.url), 'utf8');

describe('PWA navigation prefetch (ADR-336)', () => {
  const sw = read('public/sw.js');
  const base = read('src/layouts/Base.astro');

  it('bump VERSION + micro-cache prefetch đặt tên theo VERSION', () => {
    // VERSION đọc động từ sw.js (bump theo rule "đổi file → bump VERSION") —
    // test chỉ ràng buộc giá trị tăng dần cvm-vN, không ghim số cũ (dính
    // cvm-v5 của ADR-329 làm test đỏ oan trên main).
    const m = /const VERSION = 'cvm-v(\d+)';/.exec(sw);
    expect(m, 'sw.js phải khai báo VERSION dạng cvm-vN').not.toBeNull();
    expect(Number(m![1])).toBeGreaterThanOrEqual(5);
    // Tên cache ghép VERSION → activate dọn bản cũ khi SW update (ADR-320 rule).
    expect(sw).toContain("const PREFETCH_CACHE = VERSION + '-prefetch-html';");
  });

  it('TTL ngắn + chỉ nhận request gắn header prefetch', () => {
    expect(sw).toContain('const PREFETCH_TTL_MS = 45_000;');
    expect(sw).toContain("const PREFETCH_HEADER = 'x-cvm-prefetch'");
    // Phục vụ navigation từ cache PHẢI kiểm tra tuổi entry trong TTL.
    expect(sw).toContain('Date.now() - fetchedAt < PREFETCH_TTL_MS');
    // Revalidate nền sau khi phục vụ bản tươi (stale window ≤ TTL).
    expect(sw).toContain('event.waitUntil(revalidatePrefetch(cache, req));');
  });

  it('không bao giờ lưu response redirect (302 login) làm HTML của trang', () => {
    expect(sw).toMatch(/if \(!res\.ok \|\| res\.redirected\) return;/);
  });

  it('logout thành công → xóa sạch micro-cache (không rò session)', () => {
    expect(sw).toContain("const LOGOUT_PATH = '/api/auth/logout';");
    expect(sw).toMatch(/if \(res\.ok\) event\.waitUntil\(caches\.delete\(PREFETCH_CACHE\)\);/);
  });

  it('nhánh prefetch nằm TRƯỚC nhánh HTML navigation (fetch() accept */*)', () => {
    const prefetchBranch = sw.indexOf("req.headers.get(PREFETCH_HEADER) === '1'");
    const navBranch = sw.indexOf('// HTML navigation: micro-cache prefetch tươi');
    expect(prefetchBranch).toBeGreaterThan(0);
    expect(navBranch).toBeGreaterThan(prefetchBranch);
  });

  it('Base.astro: prefetchPaths loại trang hiện tại + trang private khi chưa đăng nhập', () => {
    expect(base).toContain('const prefetchPaths = allNavHrefs.filter');
    expect(base).toContain('!requiresAuth(h)');
  });

  it('Base.astro: thanh progress + idle-prefetch có đủ mốc script', () => {
    expect(base).toContain('window.__cvmNavFeedback');
    expect(base).toContain("bar.animate(");
    // Delay 150ms để navigation phục vụ từ micro-cache không flash thanh bar.
    expect(base).toContain('showBar, 150');
    expect(base).toContain("navigator.connection.saveData");
    expect(base).toContain("'x-cvm-prefetch': '1'");
  });
});
