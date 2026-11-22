import { existsSync, readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { describe, expect, it } from 'vitest';

// PWA assets (ADR-320) — sanity: manifest hợp lệ, icons tồn tại, sw.js giữ
// chính sách保守 (không cache HTML navigation & /api/*), _headers đúng.
const pub = (...p: string[]) => new URL(['../../public', ...p].join('/'), import.meta.url);

describe('PWA assets (ADR-320)', () => {
  const manifest = JSON.parse(readFileSync(pub('manifest.webmanifest'), 'utf8')) as {
    name: string;
    start_url: string;
    display: string;
    theme_color: string;
    icons: { src: string; sizes: string; purpose?: string }[];
  };

  it('manifest đủ trường cài đặt', () => {
    expect(manifest.name).toBe('Việc Nhanh AI');
    expect(manifest.start_url).toBe('/boot');
    expect(manifest.display).toBe('standalone');
    expect(manifest.theme_color).toBe('#f5f7fb');
    expect(manifest.scope).toBe('/');
  });

  it('icons 192/512 any + 512 maskable + apple-touch tồn tại trên đĩa', () => {
    const anySizes = manifest.icons.filter((i) => i.purpose !== 'maskable').map((i) => i.sizes);
    expect(anySizes).toContain('192x192');
    expect(anySizes).toContain('512x512');
    const maskable = manifest.icons.find((i) => i.purpose === 'maskable');
    expect(maskable?.sizes).toBe('512x512');
    for (const icon of manifest.icons) {
      expect(existsSync(pub(icon.src.replace(/^\//, ''))), icon.src).toBe(true);
    }
    expect(existsSync(pub('icons/apple-touch-icon.png'))).toBe(true);
  });

  it('sw.js保守: VERSION + offline fallback + api pass-through, navigation KHÔNG cache.put', () => {
    const sw = readFileSync(pub('sw.js'), 'utf8');
    expect(sw).toMatch(/VERSION = 'cvm-v\d+'/);
    expect(sw).toContain("'/offline'");
    expect(sw).toContain("'/api/'");
    // ADR-329: /boot là HTML tĩnh không session → navigation /boot CACHE-FIRST
    // từ precache (cold launch tức thì), cấm ghi cache.
    const bootBranch = sw.split("req.mode === 'navigate'")[1]?.split('\n\n')[0] ?? '';
    expect(bootBranch).toContain('caches.match(BOOT_URL)');
    expect(bootBranch).not.toContain('cache.put');
    // Nhánh navigation chung (thứ 2) phải là network-first thuần — cấm ghi cache HTML
    const navBranch = sw.split("req.mode === 'navigate'")[2]?.split('\n\n')[0] ?? '';
    expect(navBranch).toContain('caches.match(OFFLINE_URL)');
    expect(navBranch).not.toContain('cache.put');
  });

  it('boot.html tự chứa (0 request ngoài) + replace /overview + gate chống splash kép (ADR-329)', () => {
    const html = readFileSync(pub('boot.html'), 'utf8');
    expect(html).not.toMatch(/<link[^>]+href=["']https?:/);
    expect(html).not.toMatch(/<script[^>]+src=/);
    expect(html).toContain('location.replace(target)');
    expect(html).toContain('cvm-boot-splash');
    expect(html).toContain('noindex');
  });

  it('_headers có Service-Worker-Allowed + no-cache cho sw.js', () => {
    const headers = readFileSync(pub('_headers'), 'utf8');
    expect(headers).toContain('Service-Worker-Allowed: /');
    expect(headers).toMatch(/\/sw\.js\W[\s\S]*?Cache-Control: no-cache/);
  });

  it('offline.html tự chứa (0 request ngoài) + có nút Thử lại', () => {
    const html = readFileSync(pub('offline.html'), 'utf8');
    expect(html).not.toMatch(/<link[^>]+href=["']https?:/);
    expect(html).not.toMatch(/<script[^>]+src=/);
    expect(html).toContain('Thử lại');
    expect(html).toContain('noindex');
  });
});
