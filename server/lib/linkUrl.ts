import * as repo from '@server/repository';
import { publish } from '@server/lib/liveEvents';
import type { Session } from '@/domain/types';

/**
 * Claude に、Claude（chat/cowork）のセッションの URL を紐づける（すでに調べた形の URL を渡す）。
 * もう別のセッションに紐づいていれば、付け替える（前のセッションは Claude Desktop に残るが、同期で足し直さない。この Mac の Code だけは、次の同期で未配属として戻ってくる）。
 * 同期で先に足された未配属の Claude の URL なら、その Claude は外してこちらに紐づける（Claude Code との連携も引き継ぐ）
 */
export async function linkUrl(id: string, url: string): Promise<Session | 'not-found' | 'taken'> {
  const target = await repo.getSession(id);
  if (!target) return 'not-found';
  if (target.url === url) return target;
  const other = await repo.findSessionByUrl(url);
  if (other) {
    // 代わりに外してよいのは、タスクもチケットも受け持っていない未配属だけ
    const movable = other.departmentId === null && !(await repo.hasWork(other.id));
    if (!movable) return 'taken';
    await repo.removeUnassignedSession(other.id);
    publish({ type: 'session-removed', sessionId: other.id });
  }
  const linked = await repo.linkSessionUrl(id, url, other);
  if (!linked) return 'not-found';
  publish({ type: 'session-updated', session: linked });
  return linked;
}
