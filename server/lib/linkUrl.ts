import * as repo from '@server/repository';
import { publish } from '@server/lib/liveEvents';
import type { Session } from '@/domain/types';

/**
 * Claude に、Claude（chat/cowork）のセッションの URL を紐づける（すでに調べた形の URL を渡す）。
 * 同期で先に足された未配属の Claude の URL なら、その Claude は外してこちらに紐づける
 */
export async function linkUrl(id: string, url: string): Promise<Session | 'not-found' | 'taken'> {
  const other = await repo.findSessionByUrl(url);
  if (other && other.id !== id) {
    const target = await repo.getSession(id);
    if (!target) return 'not-found';
    // 代わりに外してよいのは、タスクを受け持っていない未配属だけ。紐づける側は、部署の Claude か、タスクのために発行したばかりのもの
    const movable = other.departmentId === null && !(await repo.listSessionTasks(other.id)).length;
    if (!movable || (target.departmentId === null && target.url)) return 'taken';
    await repo.removeUnassignedSession(other.id);
    publish({ type: 'session-removed', sessionId: other.id });
  }
  return (await repo.linkSessionUrl(id, url)) ?? 'not-found';
}
