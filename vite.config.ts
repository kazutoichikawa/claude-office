import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiPort = process.env.API_PORT ?? '8787';

/** API の鍵（server/lib/localKey.ts が作る）。API より先に画面が起動することもあるので、中継のたびに読む */
const keyFile = path.join(process.env.CLAUDE_OFFICE_STATE_DIR ?? path.join(homedir(), 'Library/Application Support/claude-company'), 'api-key');
function apiKey(): string {
  try {
    return readFileSync(keyFile, 'utf8').trim();
  } catch {
    return '';
  }
}

/** よそのサイトの枠の中に出させない */
const headers = { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'" };

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true }, // @/ は tsconfig.json の paths から
  server: {
    port: 5173,
    open: false,
    headers,
    cors: false, // この Mac の別のポートのページに、画面と API を読ませない
    // /api は API サーバー（server/index.ts → Postgres）へ。Host は書き換えずに渡す（API がアクセス元を確かめるのに使う。src/domain/localAccess.ts）
    proxy: {
      '/api': {
        target: `http://localhost:${apiPort}`,
        changeOrigin: false,
        configure: (proxy) => proxy.on('proxyReq', (req) => req.setHeader('x-claude-office-key', apiKey())),
      },
    },
  },
  preview: { headers },
  build: { chunkSizeWarningLimit: 2000 },
});
