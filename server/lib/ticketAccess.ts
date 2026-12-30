import * as repo from '@server/repository';
import { JiraError } from '@server/lib/jiraClient';
import { ticketList } from '@server/lib/ticketSync';
import type { TicketConnection, TicketLink } from '@/domain/ticket';
import type { Task } from '@/domain/types';

/** 接続設定。id を省けるのは、スペースが1つだけのとき */
export async function connection(id?: string): Promise<TicketConnection> {
  const all = await repo.listTicketConnections();
  if (!all.length) throw new JiraError('Jira との連携がまだ設定されていません', 409, 0);
  const c = id === undefined ? (all.length === 1 ? all[0] : undefined) : all.find((x) => x.id === id);
  if (!c) throw new JiraError(id === undefined ? 'Jira のスペースを選んでください' : 'Jira のスペースの設定が見つかりません', id === undefined ? 400 : 404, 0);
  return c;
}

export async function linkOf(id: string): Promise<{ c: TicketConnection; link: TicketLink }> {
  const link = await repo.getTicketLink(id);
  if (!link) throw new JiraError('チケットが見つかりません', 404, 0);
  return { c: await connection(link.connectionId), link };
}

/** 画面に返すチケット。対象から外れていれば null */
export const ticketOf = async (id: string): Promise<Task | null> => (await ticketList()).tickets.find((t) => t.id === id) ?? null;
