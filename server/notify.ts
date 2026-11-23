import { networkInterfaces } from 'node:os';

/**
 * スマホから届く URL の土台。PUBLIC_BASE_URL があればそれ、無ければ Mac の LAN の IPv4 とポートから作る
 * （同じ Wi-Fi のスマホから開ける）
 */
export function publicBaseUrl(port: number): string {
  const fixed = process.env.PUBLIC_BASE_URL?.trim();
  if (fixed) return fixed.replace(/\/+$/, '');
  const nets = networkInterfaces();
  // Wi-Fi（en0）を優先し、無ければほかの外向きの IPv4
  const order = Object.keys(nets).sort((a, b) => (a === 'en0' ? -1 : b === 'en0' ? 1 : 0));
  for (const name of order) {
    for (const n of nets[name] ?? []) {
      if (n.family === 'IPv4' && !n.internal) return `http://${n.address}:${port}`;
    }
  }
  return `http://localhost:${port}`;
}

/** ntfy の設定（NTFY_TOPIC が無ければ通知しない） */
export const ntfyConfigured = (): boolean => !!process.env.NTFY_TOPIC?.trim();

/**
 * ntfy でスマホに通知する（JSON で送るので日本語のタイトルもそのまま届く）。
 * 本文には個人の作業内容を入れない（ntfy.sh は公開サーバーなので、プロンプトや結果は承認ページだけに出す）
 */
export async function notifyNtfy(n: { title: string; message: string; click: string }): Promise<boolean> {
  const topic = process.env.NTFY_TOPIC?.trim();
  if (!topic) return false;
  const server = (process.env.NTFY_SERVER?.trim() || 'https://ntfy.sh').replace(/\/+$/, '');
  const res = await fetch(server, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      topic,
      title: n.title,
      message: n.message,
      click: n.click,
      tags: ['robot'],
      actions: [{ action: 'view', label: '承認ページを開く', url: n.click, clear: true }],
    }),
    signal: AbortSignal.timeout(10_000),
  });
  return res.ok;
}
