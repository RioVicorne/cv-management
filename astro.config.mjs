// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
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
  },
});
