import type { Check } from '@/domain/rules';
import type { NewSessionKind, Task, TaskInput, TaskKind, TaskStatus, TicketParent } from '@/domain/types';

/** タスクのステータス（進む順）。画面・API・DB で共通 */
export const TASK_STATUSES: TaskStatus[] = ['todo', 'doing', 'review', 'done'];
export const TASK_STATUS_LOOK: Record<TaskStatus, { label: string; color: string }> = {
  todo: { label: 'TODO', color: '#4da3ff' },
  doing: { label: '進行中', color: '#ffd84d' },
  review: { label: 'レビュー中', color: '#c38bff' },
  done: { label: '完了', color: '#3ddc84' },
};

/** 種別と、その仕事をするセッションの種類：調査はチャット、作業は Cowork、実装は Code。画面には「セッションの種類」として出す */
export const TASK_KINDS: TaskKind[] = ['research', 'work', 'build'];
export const TASK_KIND_LOOK: Record<TaskKind, { session: NewSessionKind; sessionLabel: string }> = {
  research: { session: 'chat', sessionLabel: 'チャット' },
  work: { session: 'cowork', sessionLabel: 'Cowork' },
  build: { session: 'code', sessionLabel: 'Code' },
};

export const TASK_TITLE_MAX = 80;
export const TASK_STEPS_MAX = 5000;
export const TASK_MEETING_MAX = 100;
export const TASK_URL_MAX = 2000;
export const TASK_MINUTES_MAX = 100_000;

const DAY_MS = 86_400_000;
/** 日付（YYYY-MM-DD）→ 通し番号の日。時差で日がずれないよう、日付だけで数える */
export const toDay = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;
export const toIso = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);
/** 期日の迫り具合。late=期日を過ぎた / soon=残り2日以内（期日の当日も入る）。完了・日程なし・余裕があるものは null */
export type Due = 'soon' | 'late';
export const DUE_SOON_DAYS = 2;
export function dueOf(task: Pick<Task, 'status' | 'endDate'>, today: number): Due | null {
  if (task.status === 'done' || !task.endDate) return null;
  const left = toDay(task.endDate) - today;
  return left < 0 ? 'late' : left <= DUE_SOON_DAYS ? 'soon' : null;
}
/** 期日の札の文字。dueOf が null なら空 */
export function dueLabel(task: Pick<Task, 'status' | 'endDate'>, today: number): string {
  if (!dueOf(task, today) || !task.endDate) return '';
  const left = toDay(task.endDate) - today;
  return left < 0 ? `${-left}日超過` : left === 0 ? '今日まで' : `あと${left}日`;
}
/** 手元の時計の今日 */
export const todayOf = (now: Date): number => Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS;

/** タスクを追加する画面の、はじめの値：調査・TODO・今日1日 */
export function newTaskDefaults(now: Date): Omit<TaskInput, 'sessionId'> {
  const today = toIso(todayOf(now));
  return { title: '', kind: 'research', status: 'todo', startDate: today, endDate: today, refUrl: '', meeting: '', minutes: null, steps: '' };
}

export interface DayInfo { day: number; year: number; month: number; date: number; /** 0=日 */ weekday: number }
export function dayInfo(day: number): DayInfo {
  const d = new Date(day * DAY_MS);
  return { day, year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, date: d.getUTCDate(), weekday: d.getUTCDay() };
}
/** その日が入る月の1日 */
export const monthStart = (day: number): number => day - dayInfo(day).date + 1;
/** 「12/30」「12/30 – 1/3」 */
export function spanLabel(start: number, end: number): string {
  const md = (day: number) => `${dayInfo(day).month}/${dayInfo(day).date}`;
  return start === end ? md(start) : `${md(start)} – ${md(end)}`;
}

/** 期間（両端の日を含む） */
export interface Span { start: number; end: number }
export const spanOf = (t: Pick<Task, 'startDate' | 'endDate'>): Span | null =>
  t.startDate && t.endDate ? { start: toDay(t.startDate), end: toDay(t.endDate) } : null;

/** 端をつまんで動かした期間。反対の端は越えない（1日は残す） */
export const resized = (s: Span, edge: 'start' | 'end', day: number): Span =>
  edge === 'start' ? { start: Math.min(day, s.end), end: s.end } : { start: s.start, end: Math.max(day, s.start) };

export function isDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(v)) return false;
  const day = toDay(v);
  return Number.isFinite(day) && toIso(day) === v; // 2月30日などを除く
}

/**
 * タスクの作成・編集の入力。partial=false（作成）なら title と kind は必須で、省略した項目は既定値。partial=true（編集）なら送られた項目だけを返す。
 * 期間は始まりと終わりを必ずそろえて送る（両方 null なら日程なし）
 */
export function validateTaskInput(raw: unknown, partial: boolean): Check<Partial<TaskInput>> {
  const bad = (error: string) => ({ ok: false as const, error });
  if (typeof raw !== 'object' || raw === null) return bad('入力を確認してください');
  const r = raw as Record<string, unknown>;
  const out: Partial<TaskInput> = {};
  const wants = (k: string) => !partial || r[k] !== undefined;
  if (wants('title')) {
    const title = typeof r.title === 'string' ? r.title.trim() : '';
    if (!title) return bad('タスク名を入力してください');
    if ([...title].length > TASK_TITLE_MAX) return bad(`タスク名は${TASK_TITLE_MAX}文字以内にしてください`);
    out.title = title;
  }
  if (wants('kind')) {
    if (!TASK_KINDS.includes(r.kind as TaskKind)) return bad('セッションの種類（チャット・Cowork・Code）を選んでください');
    out.kind = r.kind as TaskKind;
  }
  for (const [k, label, max] of [['steps', '手順', TASK_STEPS_MAX], ['meeting', '発生した会議', TASK_MEETING_MAX]] as const) {
    if (!wants(k)) continue;
    const text = r[k] ?? '';
    if (typeof text !== 'string') return bad(`${label}は文字で入力してください`);
    if ([...text].length > max) return bad(`${label}は${max}文字以内にしてください`);
    out[k] = text.trim() ? text : '';
  }
  if (wants('status')) {
    const status = (r.status ?? 'todo') as TaskStatus;
    if (!TASK_STATUSES.includes(status)) return bad('ステータスを確認してください');
    out.status = status;
  }
  if (wants('startDate') || wants('endDate')) {
    const start = r.startDate ?? null;
    const end = r.endDate ?? null;
    if (start === null && end === null) Object.assign(out, { startDate: null, endDate: null });
    else if (!isDate(start) || !isDate(end)) return bad('開始日と終了日を両方入れてください');
    else if (start > end) return bad('終了日は開始日以降にしてください');
    else Object.assign(out, { startDate: start, endDate: end });
  }
  if (wants('refUrl')) {
    const url = typeof (r.refUrl ?? '') === 'string' ? String(r.refUrl ?? '').trim() : null;
    if (url === null || (url && (!/^https?:\/\//i.test(url) || !URL.canParse(url)))) return bad('参照URLは https:// から始まる URL を入れてください');
    if (url.length > TASK_URL_MAX) return bad(`参照URLは${TASK_URL_MAX}文字以内にしてください`);
    out.refUrl = url;
  }
  if (wants('minutes')) {
    const minutes = r.minutes ?? null;
    if (minutes !== null && !(Number.isInteger(minutes) && (minutes as number) >= 1 && (minutes as number) <= TASK_MINUTES_MAX)) return bad('目安時間は、1以上の整数（分）で入れてください');
    out.minutes = minutes as number | null;
  }
  if (wants('sessionId')) {
    const id = r.sessionId ?? null;
    if (id !== null && (typeof id !== 'string' || !id)) return bad('担当を確認してください');
    out.sessionId = id;
  }
  return { ok: true, value: out };
}

/** 一覧の1行。parent は、並べる中に無い親（ほかの人の担当・完了・隠している）の見出し */
export type BoardRow = { depth: number } & ({ task: Task; parent?: undefined } | { parent: TicketParent; task?: undefined });

/**
 * 一覧に並べる順。チケット（Jira）を上に、このアプリのタスクは下に、それぞれ締め切りの近い順（同じなら始まりの早い順。日程なしは最後）。
 * チケットは親子にする：エピック → タスク → サブタスク。親が shown に無ければ、見出しだけを出す（all は、隠している親のさらに親を知るため）。
 * 親は、自分と子のうち、いちばん近い締め切りで並べる（急ぐ子が、先の長いエピックの下に埋もれないように）
 */
export function boardRows(shown: Task[], all: Task[] = shown): BoardRow[] {
  type Node = { row: { task: Task } | { parent: TicketParent }; up: TicketParent | null; children: Node[] };
  const nodes = new Map<string, Node>();
  for (const t of shown) if (t.ticket) nodes.set(t.ticket.key, { row: { task: t }, up: t.ticket.parent, children: [] });
  const hidden = new Map(all.flatMap((t) => (t.ticket ? [[t.ticket.key, t.ticket] as const] : [])));
  // 足した見出しの親も、同じ繰り返しの中でたどる（Map は、回っている途中に足したものも回る）
  const roots: Node[] = [];
  for (const node of nodes.values()) {
    if (!node.up) {
      roots.push(node);
      continue;
    }
    let above = nodes.get(node.up.key);
    if (!above) {
      above = { row: { parent: node.up }, up: hidden.get(node.up.key)?.parent ?? null, children: [] };
      nodes.set(node.up.key, above);
    }
    above.children.push(node);
  }

  const NEVER = Number.MAX_SAFE_INTEGER;
  const none: Span = { start: NEVER, end: NEVER };
  const sooner = (a: Span, b: Span) => a.end - b.end || a.start - b.start;
  const rows: BoardRow[] = [];
  const seen = new Set<Node>();
  /** 枝を、締め切りと行の並びにする。親子が輪になっていても、同じものは2度出さない */
  const branch = (node: Node, depth: number): { key: Span; rows: BoardRow[] } => {
    seen.add(node);
    const under = node.children.filter((n) => !seen.has(n)).map((n) => branch(n, depth + 1)).sort((a, b) => sooner(a.key, b.key));
    const own = 'task' in node.row ? (spanOf(node.row.task) ?? none) : none;
    return { key: under[0] && sooner(under[0].key, own) < 0 ? under[0].key : own, rows: [{ ...node.row, depth }, ...under.flatMap((b) => b.rows)] };
  };
  const branches = roots.map((n) => branch(n, 0));
  for (const n of nodes.values()) if (!seen.has(n)) branches.push(branch(n, 0));
  for (const b of branches.sort((a, b) => sooner(a.key, b.key))) rows.push(...b.rows);
  const local = shown.filter((t) => !t.ticket).sort((a, b) => sooner(spanOf(a) ?? none, spanOf(b) ?? none));
  return [...rows, ...local.map((task) => ({ task, depth: 0 }))];
}

/** 一覧と同じ順に並べるための番号（タスクか、一覧に無い親） */
export function boardOrder(shown: Task[]): (item: { task?: Task; parent?: TicketParent }) => number {
  const order = new Map(boardRows(shown).map((r, i) => [r.task?.id ?? r.parent?.key, i]));
  return ({ task, parent }) => order.get(task?.id ?? parent?.key) ?? 0;
}

/** 一覧のまとまり。epic は左の欄に出すエピック、none はエピックの無いチケット、local はこのアプリのタスク */
export interface BoardGroup {
  key: string;
  epic: BoardRow | null;
  label: string;
  /** 中に並べる行。depth は、エピックの直下が 0 */
  rows: BoardRow[];
}

/** 一覧を、エピックごと → エピックの無いチケット → このアプリのタスク、の順にまとめる。中の並びは boardRows のまま */
export function boardGroups(rows: BoardRow[]): BoardGroup[] {
  const epics: BoardGroup[] = [];
  const none: BoardGroup = { key: 'none', epic: null, label: 'エピックなし', rows: [] };
  const local: BoardGroup = { key: 'local', epic: null, label: 'このアプリのタスク', rows: [] };
  let now = none;
  for (const r of rows) {
    const ticket = r.task ? r.task.ticket : r.parent;
    if (r.depth === 0) {
      now = !ticket ? local : ticket.level === 'epic' ? { key: ticket.key, epic: r, label: '', rows: [] } : none;
      if (now.epic) {
        epics.push(now);
        continue;
      }
    }
    now.rows.push(now.epic ? { ...r, depth: r.depth - 1 } : r);
  }
  return [...epics, ...[none, local].filter((g) => g.rows.length)];
}

/** 一覧の絞り込みに出す、Jira のステータス。進む順（同じ段なら名前の順）に並べる */
export interface TicketStatus {
  name: string;
  status: TaskStatus;
  count: number;
}
export function ticketStatuses(tasks: Task[]): TicketStatus[] {
  const found = new Map<string, TicketStatus>();
  for (const { ticket, status } of tasks) {
    if (!ticket?.statusName) continue; // まだ Jira から取得できていない
    const s = found.get(ticket.statusName) ?? { name: ticket.statusName, status, count: 0 };
    s.count++;
    found.set(s.name, s);
  }
  return [...found.values()].sort((a, b) => TASK_STATUSES.indexOf(a.status) - TASK_STATUSES.indexOf(b.status) || a.name.localeCompare(b.name, 'ja'));
}

/** 一覧に出すタスク（完了は出さない）。names は、隠す Jira のステータスの名前。エピックは、中に出すものがあれば、隠すステータスでも見出しとして残す */
export function shownTasks(tasks: Task[], names: string[]): Task[] {
  const shown = new Set(tasks.filter((t) => t.status !== 'done' && !(t.ticket && names.includes(t.ticket.statusName))));
  const byKey = new Map(tasks.flatMap((t) => (t.ticket ? [[t.ticket.key, t] as const] : [])));
  for (const t of [...shown]) {
    const seen = new Set<Task>();
    for (let up = byKey.get(t.ticket?.parent?.key ?? ''); up && !seen.has(up); up = byKey.get(up.ticket?.parent?.key ?? '')) {
      seen.add(up);
      if (up.ticket?.level === 'epic') shown.add(up);
    }
  }
  return tasks.filter((t) => shown.has(t));
}
