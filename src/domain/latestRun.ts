import { listOf, taskRunOf, time, type CachedQuery } from '@/domain/desktopSync';

/** セッション ID → スケジュールのタスクが最後に動かした回の URL */
export type LatestRuns = Record<string, string>;

/** タスクの ID（trig_…）→ 見つけた中でいちばん新しい回（at は始まった時刻） */
export type KnownRuns = Record<string, { at: number; url: string }>;

/** タスクの起動時刻と、回のチャットの最初のメッセージの時刻が、これより近ければ同じ回とみなす（実際は 0.01 秒ほど） */
const SAME_RUN_MS = 2_000;
/** 一覧の回が、タスクの最後の起動よりこれ以上古ければ、最新の回ではない */
const STALE_MS = 60_000;

type Row = Record<string, unknown>;
const named = (queries: CachedQuery[], name: string) => queries.filter((q) => Array.isArray(q.queryKey) && q.queryKey[0] === name);

/** Claude Desktop で開いたことのある、スケジュールの回のチャット。どのタスクの回かは書かれていない */
function runChats(queries: CachedQuery[]): { at: number; url: string }[] {
  return named(queries, 'hub_transcript').flatMap((q) => {
    const uuid = (q.queryKey as unknown[]).map((k) => (k as Row | null)?.uuid).find((v) => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v));
    const data = (q.state?.data ?? {}) as { facts?: Row | null; messages?: unknown };
    const first = Array.isArray(data.messages) ? (data.messages[0] as Row | undefined) : undefined;
    const at = time(first?.created_at);
    return uuid && data.facts?.run === true && at ? [{ at, url: `https://claude.ai/chat/${uuid}` }] : [];
  });
}

/**
 * スケジュールのタスクごとに、Claude Desktop の画面キャッシュから、最後に始まった回（実行中も含む）を探す。
 * - Cowork で動いた回：一覧にタスクの ID 付きで載る
 * - チャットで動いた回：一覧に載らず、Desktop で開くと記録が残る。タスクの最後の起動時刻と照らし合わせて見つける
 * 古い回であとから会話を続けることもあるので、最後に動いた時刻ではなく、始まった時刻で比べる。アーカイブ済みの回は外す。
 * 記録は消えることがあるので、前に見つけたもの（known）も使う。最後の起動の回が見つからなければ、古い回は返さない
 */
export function findRuns(queries: CachedQuery[], known: KnownRuns = {}): KnownRuns {
  const out: KnownRuns = Object.fromEntries(Object.entries(known).filter(([, r]) => r.url.includes('/chat/')));
  const add = (taskId: string, run: { at: number; url: string }) => {
    if (run.at > (out[taskId]?.at ?? 0)) out[taskId] = run;
  };
  for (const q of named(queries, 'cowork-remote-sessions')) {
    for (const x of listOf(q.state?.data)) {
      const run = x.isArchived ? null : taskRunOf(x);
      if (run) add(run.taskId, { at: time(x.createdAt), url: run.url });
    }
  }

  const fired = new Map<string, number>();
  for (const q of named(queries, 'saved-scheduled-tasks')) {
    for (const x of listOf(q.state?.data)) if (typeof x.id === 'string') fired.set(x.id, Math.max(fired.get(x.id) ?? 0, time(x.lastRunAt)));
  }
  for (const chat of runChats(queries)) {
    // 同じ時刻に2つのタスクが動いていたら、どちらの回か決められない
    const tasks = [...fired].filter(([, at]) => Math.abs(at - chat.at) < SAME_RUN_MS);
    if (tasks.length === 1) add(tasks[0][0], chat);
  }
  for (const [taskId, at] of fired) if (out[taskId] && at - out[taskId].at > STALE_MS) delete out[taskId];
  return out;
}

/** スケジュールのタスクに紐づいたセッションごとの、最新の回の URL */
export function latestRunsOf(sessions: { id: string; url?: string }[], runs: KnownRuns): LatestRuns {
  const out: LatestRuns = {};
  for (const s of sessions) {
    const taskId = /\/scheduled-task\/(trig_[A-Za-z0-9]+)/.exec(s.url ?? '')?.[1];
    if (taskId && runs[taskId]) out[s.id] = runs[taskId].url;
  }
  return out;
}
