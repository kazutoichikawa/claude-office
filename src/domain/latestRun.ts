import { listOf, taskRunOf, time, type CachedQuery } from '@/domain/desktopSync';

/** セッション ID → スケジュールのタスクが最後に動かした回の URL */
export type LatestRuns = Record<string, string>;

/**
 * スケジュールのタスクに紐づいたセッションごとに、Claude Desktop の画面キャッシュから、最後に始まった回（実行中も含む）を探す。
 * 古い回であとから会話を続けることもあるので、最後に動いた時刻ではなく、始まった時刻で比べる。アーカイブ済みの回は外す
 */
export function latestRunsOf(sessions: { id: string; url?: string }[], queries: CachedQuery[]): LatestRuns {
  const latest = new Map<string, { at: number; url: string }>();
  for (const q of queries) {
    if (!Array.isArray(q.queryKey) || q.queryKey[0] !== 'cowork-remote-sessions') continue;
    for (const x of listOf(q.state?.data)) {
      const run = x.isArchived ? null : taskRunOf(x);
      const at = time(x.createdAt);
      if (run && at > (latest.get(run.taskId)?.at ?? 0)) latest.set(run.taskId, { at, url: run.url });
    }
  }
  const out: LatestRuns = {};
  for (const s of sessions) {
    const taskId = /\/scheduled-task\/(trig_[A-Za-z0-9]+)/.exec(s.url ?? '')?.[1];
    const run = taskId && latest.get(taskId);
    if (run) out[s.id] = run.url;
  }
  return out;
}
