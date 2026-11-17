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
    optimizeDeps: {
      // ADR-185 gốc lỗi "Outdated Optimize Dep" 504: các dep bare-import chỉ xuất
      // hiện trong island LAZY (React.lazy — popup Kết nối AI / SettingsDialog)
      // không được Vite phát hiện lúc khởi động → phát hiện trễ khi popup mở →
      // re-bundle đổi browserHash → 504 mọi dep cũ + dynamic import chết vĩnh viễn
      // trong tài liệu (browser module-map cache fail theo URL). Liệt kê sẵn để
      // pre-bundle từ đầu, không còn re-optimize giữa phiên. Danh sách PHẢI đủ
      // mọi bare import client-side (cả nháy đơn lẫn nháy kép — component shadcn
      // dùng nháy kép): thiếu 1 dep → Vite discover trễ → chunk React bị nạp 2
      // URL (có/không ?v=) → 2 bản React → "reading 'useState'" (board, ADR-192).
      include: [
        'react',
        'react-dom',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'sonner',
        'react-icons/si',
        'react-icons/ti',
        '@simplewebauthn/browser',
        'motion/react',
        'zod',
        'radix-ui',
        'class-variance-authority',
        'cn',
      ],
    },
    server: {
      // Vite (post-CVE) chặn mọi Host không phải localhost → 403 khi truy cập
      // dev server qua tunnel (quick tunnel *.trycloudflare.com và named tunnel
      // — ADR-123). Bỏ dần khoa.engineer (07/11): tunnel chuyển sang
      // localhost.viecnhanhai.com, giữ host cũ tới khi domain hết hạn.
      allowedHosts: ['.trycloudflare.com', 'dev.khoa.engineer', 'localhost.khoa.engineer', 'dev.viecnhanhai.com', 'localhost.viecnhanhai.com'],
    },
  },
});
