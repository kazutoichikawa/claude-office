import type { CachedQuery } from '@/domain/desktopSync';

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Claude Desktop の画面キャッシュに残っている会話（最近開いたものだけ）から、since（ミリ秒）よりあとの、最後の返答を取り出す。
 * url はチャットか Cowork のセッションの URL。会話が無い・まだ返答の途中・利用者の番なら null
 */
export function replyFromCache(queries: CachedQuery[], url: string, since: number): string | null {
  const named = (name: string) => queries.filter((q) => Array.isArray(q.queryKey) && q.queryKey[0] === name);
  // Cowork のセッションは、元になった会話の ID に読み替える
  const chats = named('cowork-session-chats').flatMap((q) => (isRow(q.state?.data) ? Object.entries(q.state.data) : []));
  const ids = chats.flatMap(([id, v]) => (url.endsWith(`/${id}`) && isRow(v) && typeof v.chat === 'string' ? [v.chat] : []));
  const found = named('hub_transcript').find((q) => {
    const uuid = (q.queryKey as unknown[]).filter(isRow).find((k) => typeof k.uuid === 'string')?.uuid as string | undefined;
    return !!uuid && (url.endsWith(`/${uuid}`) || ids.includes(uuid));
  });
  const data = found?.state?.data;
  const last = isRow(data) && Array.isArray(data.messages) ? data.messages.at(-1) : null;
  if (!isRow(last) || last.sender !== 'assistant' || !last.stop_reason) return null;
  if (!(Date.parse(String(last.created_at)) > since)) return null;
  const content = Array.isArray(last.content) ? last.content.filter(isRow) : [];
  return content.flatMap((c) => (c.type === 'text' && typeof c.text === 'string' ? [c.text] : [])).join('\n\n');
}
