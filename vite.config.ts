import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiPort = process.env.API_PORT ?? '8787';

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true }, // @/ は tsconfig.json の paths から
  server: {
    port: 5173,
    open: false,
    // /api は API サーバー（server/index.ts → Postgres）へ
    proxy: { '/api': `http://localhost:${apiPort}` },
  },
  build: { chunkSizeWarningLimit: 2000 },
});
