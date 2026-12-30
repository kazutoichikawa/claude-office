import * as repo from '../repository';
import { publish } from './liveEvents';
import { markHookLinked } from './hookLog';
import { readDesktopSession } from './desktopSession';
import { autoSessionTitle, claudeCodeOpenUrl } from '../../src/domain/sessionState';
import { randomClaudeColor } from '../../src/domain/rules';
import type { Session } from '../../src/domain/types';

/**
 * Claude Desktop の Code のセッションにメッセージが送られた（UserPromptSubmit）が、まだこのアプリにいない
 * → 部署の無いセッションとして足す（フロアの「未紐づけ」を歩く）。
 * 同じ Desktop のセッションがいれば（/clear などで Claude Code の ID だけ変わった）、その Claude に付け替える。
 * スケジュールのタスクと、削除したことのあるセッションは足さない（null）。
 */
export async function autoRegister(o: { claudeCodeSessionId: string; host: string; cwd: string | null }): Promise<Session | null> {
  const known = await repo.findSessionByDesktopSessionId(o.host);
  if (known) {
    await repo.replaceClaudeCodeSessionId(known.id, o.claudeCodeSessionId);
    return repo.getSession(known.id);
  }
  if (await repo.isDismissed([o.claudeCodeSessionId, o.host])) return null;
  const desktop = await readDesktopSession(o.host);
  if (desktop?.scheduled) return null;
  const session = await repo.registerUnassignedSession({
    title: autoSessionTitle(desktop?.title, o.cwd),
    color: randomClaudeColor(),
    status: 'processing',
    kind: 'code',
    url: claudeCodeOpenUrl({ claudeCodeSessionId: o.claudeCodeSessionId, claudeDesktopSessionId: o.host }),
    claudeCodeSessionId: o.claudeCodeSessionId,
    claudeDesktopSessionId: o.host,
    claudeCodeCwd: o.cwd,
  });
  if (!session) return null;
  markHookLinked(session.id, o.claudeCodeSessionId);
  publish({ type: 'session-added', session });
  return session;
}

/** 名前を最後に確かめた時刻（ツールを使うたびにファイルを読まないように間隔を空ける） */
const checkedAt = new Map<string, number>();
const CHECK_EVERY_MS = 10_000;

/** 自動の名前を、Desktop があとから付けた（変えた）タイトルに合わせる */
export async function refreshAutoTitle(session: Session, host: string | undefined, force: boolean): Promise<void> {
  const id = host ?? session.claudeDesktopSessionId;
  if (!session.autoTitle || !id) return;
  const now = Date.now();
  if (!force && now - (checkedAt.get(session.id) ?? 0) < CHECK_EVERY_MS) return;
  checkedAt.set(session.id, now);
  const title = (await readDesktopSession(id))?.title;
  if (!title?.trim()) return;
  const updated = await repo.syncAutoTitle(session.id, autoSessionTitle(title, null));
  if (updated) publish({ type: 'session-updated', session: updated });
}
