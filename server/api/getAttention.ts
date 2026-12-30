import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { ticketList } from '@server/lib/ticketSync';
import { getLatestRuns, getUnread } from '@server/lib/unread';
import { petItems } from '@/domain/petItems';

/** GET /api/attention — 画面の下を歩く Claude くんのまわりに出す吹き出し。{ items }（対応が要るもの、未読の順） */
export async function getAttention(ctx: RouterContext): Promise<void> {
  const [sessions, { tickets }] = await Promise.all([repo.listSessions(), ticketList()]);
  // エピックはセッションの紐づけが無くてもよい
  const epics = new Set(tickets.flatMap((t) => (t.ticket?.level === 'epic' && t.sessionId ? [t.sessionId] : [])));
  ctx.body = { items: petItems(sessions, getUnread(), epics, getLatestRuns()) };
}
