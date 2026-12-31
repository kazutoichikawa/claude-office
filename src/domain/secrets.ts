/** サーバーだけが使う秘密の環境変数。DATABASE_URL は今は使わないが、前の .env に残っていることがある（Postgres のパスワード入り） */
const SECRET_ENV = ['DATABASE_URL', 'JIRA_API_TOKEN'];

/** ほかのプログラム（フローの claude）に渡す環境変数。サーバーの秘密を除く */
export const withoutSecrets = (env: Record<string, string | undefined>): Record<string, string | undefined> =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !SECRET_ENV.includes(name)));

/** ログ用：フローの Webhook のトークンを伏せた URL */
export const maskUrl = (url: string): string => url.replace(/(\/flow\/hook\/)[^/?]+/i, '$1****');

/** ログ用：DB のエラーの文には SQL と値（会話や手順など）が入るので、理由だけにする */
export function errorForLog(e: unknown): unknown {
  if (!(e instanceof Error) || !('query' in e && 'params' in e)) return e;
  return `DB のエラー: ${e.cause instanceof Error ? e.cause.message : '不明'}`;
}
