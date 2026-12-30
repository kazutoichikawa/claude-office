import type { RouterContext } from '@koa/router';
import * as repo from '../repository';
import { getUnread } from '../lib/unread';
import { attentionOf, sessionOpenUrl } from '../../src/domain/sessionState';
import { newestUnread } from '../../src/domain/unread';

/**
 * GET /api/attention — 画面の下を歩く Claude くんに出すもの。
 * attention=利用者の対応を待っている Claude、unread=まだ読んでいない返答の数と、いちばん新しいもの（無ければどちらも null）
 */
export async function getAttention(ctx: RouterContext): Promise<void> {
  const sessions = await repo.listSessions();
  const map = getUnread();
  const list = newestUnread(map).flatMap((id) => {
    const s = sessions.find((x) => x.id === id);
    const url = s && sessionOpenUrl(s, map[id].url);
    return s && url ? [{ sessionId: id, title: s.title, url }] : [];
  });
  ctx.body = { attention: attentionOf(sessions), unread: list.length ? { ...list[0], count: list.length } : null };
}
