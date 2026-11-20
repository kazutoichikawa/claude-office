import { defineConfig } from 'vite';

const apiPort = process.env.API_PORT ?? '8787';

export default defineConfig({
  server: {
    port: 5173,
    open: false,
    // /api は API サーバー（server/index.ts → Postgres）へ
    proxy: { '/api': `http://localhost:${apiPort}` },
  },
  build: { chunkSizeWarningLimit: 2000 },
});
