import type { CrewTask } from '@/domain/taskWork';
import type { TicketParent } from '@/domain/types';

/** セッション ID から、画面の Claude（アバター）の ID を作る */
export const agentIdOf = (sessionId: string) => `claude:${sessionId}`;

/** タスクを受け持つ Claude の ID。セッションがまだ無ければ、タスクの ID から作る */
export const crewIdOf = ({ task, session }: CrewTask) => (session ? agentIdOf(session.id) : `task:${task.id}`);

/** 一覧に無い親のチケットの Claude の ID */
export const parentIdOf = (p: Pick<TicketParent, 'key'>) => `ticket:${p.key}`;
