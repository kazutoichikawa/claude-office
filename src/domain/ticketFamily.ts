import { LOCAL_TIER, type JobKind, type Place } from '@/game/world/factoryLayout';
import type { Task, TicketLevel, TicketParent } from '@/domain/types';

/**
 * Jira のチケットの親子（エピック → タスク → サブタスク）。工場では線で結び、一覧ではエピックごとにまとめる。
 * 親が自分の担当でない（一覧に無い）ときも、つながりが切れないよう、親の姿だけを出す
 */
export interface TicketFamily {
  /** 一覧に無い親（ほかの人の担当・完了） */
  parents: TicketParent[];
  /** 親と子のキー。root は、いちばん上のチケット */
  links: { parent: string; child: string; root: string }[];
  /** いちばん上のチケットのキー → その親子の色 */
  colors: Map<string, string>;
}

/** 親子ごとの色（工場の線と、一覧のエピックの帯） */
const COLORS = ['#ffd84d', '#5ee0c5', '#ff9ecb', '#8fc4ff', '#c3f073', '#ffab5e', '#c9a8ff'];

export function ticketFamily(tasks: Task[] | null): TicketFamily {
  const tickets = (tasks ?? []).flatMap((t) => (t.ticket && t.status !== 'done' ? [t.ticket] : []));
  const known = new Set(tickets.map((t) => t.key));
  const parents = new Map<string, TicketParent>();
  const up = new Map<string, string>();
  for (const { key, parent } of tickets) {
    if (!parent || parent.key === key) continue;
    up.set(key, parent.key);
    if (!known.has(parent.key)) parents.set(parent.key, parent);
  }
  const rootOf = (key: string) => {
    const seen = new Set<string>();
    let at = key;
    for (let next = up.get(at); next && !seen.has(at); next = up.get(at)) {
      seen.add(at);
      at = next;
    }
    return at;
  };
  const links = [...up].map(([child, parent]) => ({ parent, child, root: rootOf(child) }));
  // 並び替えても色が変わらないよう、キーの順に割り当てる
  const roots = [...new Set(links.map((l) => l.root))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return { parents: [...parents.values()], links, colors: new Map(roots.map((r, i) => [r, COLORS[i % COLORS.length]])) };
}

/** 絞り込みで残ったタスクの親子。隠した親は、線ごと出さない。色は、絞り込んでも変わらない */
export function shownFamily(all: Task[] | null, shown: Task[] | null): TicketFamily {
  const { parents, links, colors } = ticketFamily(all);
  const keys = new Set((shown ?? []).flatMap((t) => t.ticket?.key ?? []));
  const kept = links.filter((l) => keys.has(l.child));
  const needed = new Set(kept.map((l) => l.parent));
  const rest = parents.filter((p) => needed.has(p.key));
  for (const p of rest) keys.add(p.key);
  return { parents: rest, links: kept.filter((l) => keys.has(l.parent)), colors };
}

/** 一覧に無い親の持ち場。完了していても、子が残っているあいだは出しておく */
export const parentStation = (p: TicketParent): JobKind => (p.status === 'done' ? 'review' : p.status);

/** 工場でいるところ。エピックは複数のタスクのまとめなので、持ち場には立たず、横で見守る */
export const placeOf = (level: TicketLevel | undefined, kind: JobKind): Place => (level === 'epic' ? 'lounge' : kind);

/** 工場で並ぶ段：エピック → タスク → サブタスク → このアプリのタスク */
export const tierOf = (level: TicketLevel | undefined): number => (level === undefined ? LOCAL_TIER : level === 'epic' ? 0 : level === 'task' ? 1 : 2);
