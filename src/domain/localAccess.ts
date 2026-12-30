const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** URL のホスト名が、この Mac を指すか */
function isLocalUrl(url: string): boolean {
  try {
    return LOCAL_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * この Mac の中からのアクセスか。3つとも満たすときだけ true。
 * - 接続元のアドレスが、この Mac
 * - Host が localhost など（よその名前を 127.0.0.1 に向けたサイトや、画面のサーバーを LAN に出したときの中継を断る）
 * - Origin が無い（フック・MCP など）か、この Mac の画面（ブラウザで開いたよそのサイトを断る）
 */
export function isLocalAccess(r: { remoteAddress?: string; host?: string; origin?: string }): boolean {
  const from = r.remoteAddress ?? '';
  if (from !== '::1' && !/^(::ffff:)?127\./.test(from)) return false;
  if (!r.host || !isLocalUrl(`http://${r.host}`)) return false;
  return r.origin === undefined || isLocalUrl(r.origin);
}
