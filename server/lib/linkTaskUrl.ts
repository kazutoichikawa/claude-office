import * as repo from '@server/repository';
import { linkUrl } from '@server/lib/linkUrl';
import { sessionFor } from '@server/lib/startSession';
import { isUnsent } from '@/domain/taskWork';
import type { Session, Task } from '@/domain/types';

/**
 * タスク・チケットの担当に、すでにあるセッションの URL を紐づける（調べた形の URL を渡す）。担当がいなければ作る。
 * できなければ、理由（409 で返す文）
 */
export async function linkTaskUrl(task: Task, url: string): Promise<Session | string> {
  if (task.status === 'done') return '完了したタスクです';
  const current = task.sessionId ? await repo.getSession(task.sessionId) : null;
  if (current && !isUnsent(current)) return 'このタスクには、もうセッションが紐づいています';
  const session = await sessionFor(task);
  const linked = await linkUrl(session.id, url);
  if (typeof linked !== 'string') return linked;
  // いま作ったばかりの担当は残さない
  if (!current) await repo.removeUnassignedSession(session.id);
  return linked === 'taken' ? 'この URL はすでに別の Claude に紐づいています' : '担当の Claude が見つかりません。画面を読み込み直してください';
}
