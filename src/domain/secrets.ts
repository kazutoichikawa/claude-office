/** ログ用：DB のエラーの文には SQL と値（会話や手順など）が入るので、理由だけにする */
export function errorForLog(e: unknown): unknown {
  if (!(e instanceof Error) || !('query' in e && 'params' in e)) return e;
  return `DB のエラー: ${e.cause instanceof Error ? e.cause.message : '不明'}`;
}
