import { KID_TIER, LOCAL_TIER, type CrewPlace, type JobKind, type Place } from '@/game/world/factoryLayout';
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
  /** チケットのキー → いちばん近いエピック（自分も含む）のキー。工場の班 */
  epics: Map<string, string>;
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
  const levels = new Map([...parents.values(), ...tickets].map((t) => [t.key, t.level]));
  const epics = new Map<string, string>();
  for (const key of levels.keys()) {
    const seen = new Set<string>();
    for (let at: string | undefined = key; at && !seen.has(at); at = up.get(at)) {
      seen.add(at);
      if (levels.get(at) !== 'epic') continue;
      epics.set(key, at);
      break;
    }
  }
  const links = [...up].map(([child, parent]) => ({ parent, child, root: rootOf(child) }));
  // 並び替えても色が変わらないよう、キーの順に割り当てる
  const roots = [...new Set(links.map((l) => l.root))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return { parents: [...parents.values()], links, colors: new Map(roots.map((r, i) => [r, COLORS[i % COLORS.length]])), epics };
}

/** 一覧の、エピックの帯の色。自分のタスクだけで決めた工場の線と同じにして、ほかの人のエピックには残りを割り当てる */
export function boardColors(mine: Task[], all: Task[]): Map<string, string> {
  return new Map([...ticketFamily(all).colors, ...ticketFamily(mine).colors]);
}

/** 絞り込みで残ったタスクの親子。隠した親は、線ごと出さない。色は、絞り込んでも変わらない */
export function shownFamily(all: Task[] | null, shown: Task[] | null): TicketFamily {
  const { parents, links, colors, epics } = ticketFamily(all);
  const keys = new Set((shown ?? []).flatMap((t) => t.ticket?.key ?? []));
  const kept = links.filter((l) => keys.has(l.child));
  const needed = new Set(kept.map((l) => l.parent));
  const rest = parents.filter((p) => needed.has(p.key));
  for (const p of rest) keys.add(p.key);
  return { parents: rest, links: kept.filter((l) => keys.has(l.parent)), colors, epics };
}

/** 一覧に無い親の持ち場。完了していても、子が残っているあいだは出しておく */
export const parentStation = (p: TicketParent): JobKind => (p.status === 'done' ? 'review' : p.status);

/** 工場でいるところ。エピックは複数のタスクのまとめなので、持ち場には立たず、横で指揮する */
export const placeOf = (level: TicketLevel | undefined, kind: JobKind): Place => (level === 'epic' ? 'lounge' : kind);

/** 工場で並ぶ段：エピック → タスク → サブタスク → このアプリのタスク */
export const tierOf = (level: TicketLevel | undefined): number => (level === undefined ? LOCAL_TIER : level === 'epic' ? 0 : level === 'task' ? 1 : KID_TIER);

/** 工場で立つところのもと。task か、一覧に無い parent のどちらか */
export function crewPlace({ task, parent }: { task?: Task; parent?: TicketParent }, family: TicketFamily): CrewPlace {
  const ticket = task?.ticket ?? parent;
  const status = parent ? parentStation(parent) : (task?.status as JobKind);
  const key = ticket?.key ?? '';
  return { kind: placeOf(ticket?.level, status), tier: tierOf(ticket?.level), lane: family.epics.get(key) ?? '', key, above: family.links.find((l) => l.child === key)?.parent ?? null };
}
