// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
  // Astro 5.18 mặc định bật security.checkOrigin — chặn POST form cross-site
  // (403 "Cross-site POST form submissions are forbidden") NGAY middleware nội bộ,
  // trước cả code app: giết chết token endpoint OAuth (client MCP gửi
  // x-www-form-urlencoded không Origin theo chuẩn RFC 6749 — Claude/Grok/ChatGPT
  // đều bị). Route dùng session cookie đã có lớp CSRF riêng assertSameOrigin
  // (ADR-037) nên tắt lớp này an toàn.
  security: { checkOrigin: false },
  output: 'server',
  adapter: cloudflare({
    // Expose D1/R2 bindings as locals.env during `astro dev`.
    // environment: 'staging' để astro dev dùng CÙNG env (và cùng local D1 state)
    // với `wrangler dev --env staging` — migrations apply cho cvmatch-staging --local
    // sẽ có mặt ở đây (fix lỗi "no such table: jobs" khi npm run dev).
    platformProxy: { enabled: true, environment: 'staging' },
  }),
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
    server: {
      // Vite (post-CVE) chặn mọi Host không phải localhost → 403 khi truy cập
      // dev server qua tunnel (quick tunnel *.trycloudflare.com và named tunnel
      // — ADR-123). Bỏ dần khoa.engineer (07/11): tunnel chuyển sang
      // localhost.viecnhanhai.com, giữ host cũ tới khi domain hết hạn.
      allowedHosts: ['.trycloudflare.com', 'dev.khoa.engineer', 'localhost.khoa.engineer', 'dev.viecnhanhai.com', 'localhost.viecnhanhai.com'],
    },
  },
});
