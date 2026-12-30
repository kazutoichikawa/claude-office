import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiPort = process.env.API_PORT ?? '8787';

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true }, // @/ は tsconfig.json の paths から
  server: {
    port: 5173,
    open: false,
    cors: false, // この Mac の別のポートのページに、画面と API を読ませない
    // /api は API サーバー（server/index.ts → Postgres）へ。Host は書き換えずに渡す（API がアクセス元を確かめるのに使う。src/domain/localAccess.ts）
    proxy: { '/api': { target: `http://localhost:${apiPort}`, changeOrigin: false } },
  },
  build: { chunkSizeWarningLimit: 2000 },
});
