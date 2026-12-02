import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:4000';

  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      // 5173-5181 fall inside a Windows OS port exclusion on some machines.
      port: Number(env.VITE_DEV_PORT || 8080),
      strictPort: true,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
    preview: { host: '127.0.0.1', port: Number(env.VITE_DEV_PORT || 8080) + 1 },
    build: { outDir: 'dist', sourcemap: false },
  };
});
