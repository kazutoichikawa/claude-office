import * as repo from '@server/repository';
import { JiraError } from '@server/lib/jiraClient';
import { ticketList } from '@server/lib/ticketSync';
import type { TicketConnection, TicketLink } from '@/domain/ticket';
import type { Task } from '@/domain/types';

export async function connection(): Promise<TicketConnection> {
  const c = await repo.getTicketConnection();
  if (!c) throw new JiraError('Jira との連携がまだ設定されていません', 409, 0);
  return c;
}

export async function linkOf(id: string): Promise<{ c: TicketConnection; link: TicketLink }> {
  const c = await connection();
  const link = await repo.getTicketLink(id);
  if (!link) throw new JiraError('チケットが見つかりません', 404, 0);
  return { c, link };
}

/** 画面に返すチケット。対象から外れていれば null */
export const ticketOf = async (id: string): Promise<Task | null> => (await ticketList()).tickets.find((t) => t.id === id) ?? null;
