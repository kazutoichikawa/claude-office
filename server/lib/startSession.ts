import * as repo from '@server/repository';
import { watchOpened } from '@server/lib/autoLink';
import { randomClaudeColor } from '@/domain/rules';
import { newSessionUrl, sessionOpenUrl } from '@/domain/sessionState';
import { isUnsent, targetKind, taskPrompt, taskSessionTitle, type TaskJob } from '@/domain/taskWork';
import type { Session, Task } from '@/domain/types';

/** タスク・チケットの担当のセッション。いなければ、種別に合うセッション（調査=チャット、作業=Cowork、実装=Code）を発行する */
export async function sessionFor(task: Task): Promise<Session> {
  const current = task.sessionId ? await repo.getSession(task.sessionId) : null;
  const kind = targetKind(task, current ?? undefined);
  return (
    // まだ始まっていないセッションは、種別を選び直していれば、その種類に変える
    (current && isUnsent(current) && current.kind !== kind ? await repo.setSessionKind(current.id, kind) : current) ??
    (await repo.createSession({ title: taskSessionTitle(task.title), color: randomClaudeColor(), departmentId: null, kind }))
  );
}

/** 開くと始められるリンク。すでにあるセッションには、リンクで文章を渡せない（指示は画面がコピーして、貼り付けて送ってもらう） */
export async function startUrl(task: Task, session: Session, job: TaskJob): Promise<string> {
  const kind = targetKind(task, session);
  const token = isUnsent(session) ? await repo.ensureLinkToken(session.id) : undefined;
  if (token) watchOpened(token, kind);
  return sessionOpenUrl(session) ?? newSessionUrl(kind, taskPrompt(task, job, { kind, token }));
}
