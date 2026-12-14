import vercel from '@astrojs/vercel';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

const buildId =
  process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || Date.now().toString(36);

export default defineConfig({
  output: 'server',
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },
  adapter: vercel({
    includeFiles: ['./data/showscout.db'],
  }),
  security: {
    checkOrigin: true,
  },
  vite: {
    define: {
      __SHOWSCOUT_BUILD_ID__: JSON.stringify(buildId),
    },
    plugins: [tailwindcss()],
  },
});
