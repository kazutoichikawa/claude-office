const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** この Mac を指す URL なら、ホスト名とポート。ほかの場所や、読めない URL は null */
function localHostOf(url: string): string | null {
  try {
    const u = new URL(url);
    return LOCAL_HOSTS.has(u.hostname) ? u.host : null;
  } catch {
    return null;
  }
}

/**
 * この Mac の中からのアクセスか。3つとも満たすときだけ true。
 * - 接続元のアドレスが、この Mac
 * - Host が localhost など（よその名前を 127.0.0.1 に向けたサイトや、画面のサーバーを LAN に出したときの中継を断る）
 * - Origin が無い（フック・MCP など）か、Host と同じ（よそのサイトと、この Mac の別のポートのページを断る）
 */
export function isLocalAccess(r: { remoteAddress?: string; host?: string; origin?: string }): boolean {
  const from = r.remoteAddress ?? '';
  if (from !== '::1' && !/^(::ffff:)?127\./.test(from)) return false;
  const host = r.host ? localHostOf(`http://${r.host}`) : null;
  if (!host) return false;
  return r.origin === undefined || localHostOf(r.origin) === host;
}

/**
 * 鍵が無くても使える API か。死活の確認と、それぞれの用途に絞ったものだけ：
 * Claude の拡張機能（MCP）のタスクの追加、トークン付きの工程の Webhook。ほかは画面のサーバーが鍵を付けて中継する
 */
export const isOpenRoute = (method: string, path: string): boolean =>
  (method === 'GET' && path === '/api/health') ||
  (method === 'POST' && (path === '/api/tasks' || /^\/api\/flow\/hook\/[^/]+$/.test(path)));
