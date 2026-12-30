import { dayInfo, isDate, spanLabel, spanOf, TASK_KINDS } from '@/domain/taskPlan';
import type { Check } from '@/domain/rules';
import type { Task, TaskKind, TaskStatus, TicketLevel } from '@/domain/types';

/**
 * 外部のチケット（Jira Cloud）。中身は DB に持たず、取得したものをタスクと同じ形（Task の ticket 付き）にして画面に出す。
 * DB にあるのは、チケットの ID・種別・担当の Claude だけ（ticket_links）
 */

/** 接続設定（API トークンは含まない） */
export interface TicketConnection {
  siteUrl: string;
  cloudId: string;
  spaceId: string;
  spaceKey: string;
  accountEmail: string;
  accountId: string;
  issueTypeId: string;
  startDateFieldId: string | null;
}

/** 設定画面で入れる項目。残りは Jira に聞いて決める */
export type TicketConnectionInput = Pick<TicketConnection, 'siteUrl' | 'spaceKey' | 'accountEmail'>;

/** 接続を確かめた結果 */
export interface TicketProbe extends Omit<TicketConnection, 'issueTypeId'> {
  accountName: string;
  spaceName: string;
  issueTypes: { id: string; name: string }[];
}

export interface TicketLink {
  id: string;
  issueId: string;
  issueKey: string;
  kind: TaskKind;
  sessionId: string | null;
}

/** 取得の様子 */
export interface TicketSync {
  configured: boolean;
  /** 最後に取得できた時刻（ミリ秒）。まだなら null */
  syncedAt: number | null;
  /** 直前の取得に失敗したわけ */
  error: string | null;
}

export interface TicketList { tickets: Task[]; sync: TicketSync }

/** ステータスの選択肢。needs は、Jira の画面で入れないといけない項目（あれば、このアプリからは選べない） */
export interface TicketMove { id: string; name: string; to: TaskStatus; toName: string; needs: string[] }

/** チケットの種類。hierarchyLevel は、エピックが 1（その上もありうる）、ふつうのチケットが 0、サブタスクが -1 */
interface JiraIssueType { hierarchyLevel?: number; subtask?: boolean }

/** Jira のチケット（使う項目だけ） */
export interface JiraIssue {
  id: string;
  key: string;
  fields: {
    summary?: string;
    status?: { name?: string; statusCategory?: { key?: string } };
    assignee?: { accountId?: string } | null;
    project?: { id?: string };
    duedate?: string | null;
    issuetype?: JiraIssueType;
    parent?: { key?: string; fields?: { summary?: string; issuetype?: JiraIssueType; status?: { statusCategory?: { key?: string } } } } | null;
    description?: unknown;
    attachment?: { filename?: string }[];
    [field: string]: unknown;
  };
}

/** Jira の件名の上限 */
export const TICKET_TITLE_MAX = 255;

/** Jira のステータスの分類（new / indeterminate / done）→ タスクのステータス */
export const statusOfCategory = (key: string | undefined): TaskStatus => (key === 'done' ? 'done' : key === 'indeterminate' ? 'doing' : 'todo');

/** 自分が担当の、完了していないチケット */
export function ticketJql(c: Pick<TicketConnection, 'spaceId' | 'accountId'>): string {
  const q = (v: string) => `"${v.replace(/["\\]/g, '\\$&')}"`;
  return `project = ${q(c.spaceId)} AND assignee = ${q(c.accountId)} AND statusCategory != Done ORDER BY created ASC`;
}

/** 取得する項目 */
export const ticketFields = (c: Pick<TicketConnection, 'startDateFieldId'>): string[] => [
  'summary', 'status', 'assignee', 'project', 'duedate', 'issuetype', 'parent', ...(c.startDateFieldId ? [c.startDateFieldId] : []),
];

/** いまも画面に出すチケットか（完了・担当の変更・別のスペースへの移動で false） */
export const inScope = (i: JiraIssue, c: Pick<TicketConnection, 'spaceId' | 'accountId'>): boolean =>
  i.fields.project?.id === c.spaceId && i.fields.assignee?.accountId === c.accountId && i.fields.status?.statusCategory?.key !== 'done';

export const ticketUrl = (siteUrl: string, key: string): string => `${siteUrl}/browse/${encodeURIComponent(key)}`;

export function levelOf(type: JiraIssueType | undefined): TicketLevel {
  const level = type?.hierarchyLevel ?? 0;
  return level > 0 ? 'epic' : level < 0 || type?.subtask ? 'subtask' : 'task';
}

/** チケット → 画面のタスク。issue が無い（まだ取得できていない）ときは、キーだけを出す */
export function toTicketTask(link: TicketLink, issue: JiraIssue | undefined, c: Pick<TicketConnection, 'siteUrl' | 'startDateFieldId'>): Task {
  const key = issue?.key ?? link.issueKey;
  const due = isDate(issue?.fields.duedate) ? issue.fields.duedate : null;
  const from = c.startDateFieldId ? issue?.fields[c.startDateFieldId] : null;
  // 期限だけなら1日のバー。期限が無ければ、開始日があっても日程なし（開始日を期限と取り違えないように）
  const start = due && isDate(from) && from <= due ? from : due;
  const url = ticketUrl(c.siteUrl, key);
  const parent = issue?.fields.parent;
  return {
    id: link.id,
    title: issue?.fields.summary?.trim() || key,
    kind: link.kind,
    status: statusOfCategory(issue?.fields.status?.statusCategory?.key),
    startDate: start,
    endDate: due,
    refUrl: url,
    meeting: '',
    minutes: null,
    steps: '',
    files: [],
    stepsState: 'ready',
    sessionId: link.sessionId,
    ticket: {
      key,
      url,
      statusName: issue?.fields.status?.name ?? '未取得',
      loaded: !!issue,
      hasStartDate: !!c.startDateFieldId,
      level: levelOf(issue?.fields.issuetype),
      parent: parent?.key
        ? { key: parent.key, title: parent.fields?.summary?.trim() || parent.key, url: ticketUrl(c.siteUrl, parent.key), level: levelOf(parent.fields?.issuetype), status: statusOfCategory(parent.fields?.status?.statusCategory?.key) }
        : null,
    },
  };
}

/** チケットの編集で送る項目 */
export interface TicketPatch { title?: string; kind?: TaskKind; startDate?: string | null; endDate?: string | null }

export function validateTicketPatch(raw: unknown): Check<TicketPatch> {
  const bad = (error: string) => ({ ok: false as const, error });
  if (typeof raw !== 'object' || raw === null) return bad('入力を確認してください');
  const r = raw as Record<string, unknown>;
  const out: TicketPatch = {};
  if (r.title !== undefined) {
    const title = typeof r.title === 'string' ? r.title.trim() : '';
    if (!title) return bad('件名を入力してください');
    if (/[\r\n]/.test(title)) return bad('件名に改行は入れられません');
    if ([...title].length > TICKET_TITLE_MAX) return bad(`件名は${TICKET_TITLE_MAX}文字以内にしてください`);
    out.title = title;
  }
  if (r.kind !== undefined) {
    if (!TASK_KINDS.includes(r.kind as TaskKind)) return bad('種別（調査・作業・実装）を選んでください');
    out.kind = r.kind as TaskKind;
  }
  if (r.startDate !== undefined || r.endDate !== undefined) {
    const start = r.startDate ?? null;
    const end = r.endDate ?? null;
    if (start === null && end === null) Object.assign(out, { startDate: null, endDate: null });
    else if (!isDate(start) || !isDate(end)) return bad('開始日と期限を両方入れてください');
    else if (start > end) return bad('期限は開始日以降にしてください');
    else Object.assign(out, { startDate: start, endDate: end });
  }
  return { ok: true, value: out };
}

/** 設定の入力。サイトは https://<サイト>.atlassian.net だけ（ほかの場所には問い合わせない） */
export function validateConnectionInput(raw: unknown): Check<TicketConnectionInput> {
  const bad = (error: string) => ({ ok: false as const, error });
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const text = (k: string) => (typeof r[k] === 'string' ? (r[k] as string).trim() : '');
  const site = text('siteUrl');
  const url = URL.canParse(site) ? site : `https://${site}`;
  const host = URL.canParse(url) ? new URL(url).hostname : '';
  if (!/^[a-z0-9][a-z0-9-]*\.atlassian\.net$/.test(host)) return bad('サイトは https://<サイト名>.atlassian.net の形で入れてください');
  const spaceKey = text('spaceKey').toUpperCase();
  if (!/^[A-Z][A-Z0-9_]*$/.test(spaceKey)) return bad('スペースのキー（チケット番号「ABC-1」の ABC の部分）を入れてください');
  const accountEmail = text('accountEmail');
  if (!/^[^\s@:]+@[^\s@:]+$/.test(accountEmail)) return bad('Jira にログインするメールアドレスを入れてください');
  return { ok: true, value: { siteUrl: `https://${host}`, spaceKey, accountEmail } };
}

// ---------- 説明文（Atlassian Document Format） ----------

interface AdfNode { type: string; text?: string; attrs?: Record<string, unknown>; content?: AdfNode[]; marks?: unknown[] }
export interface AdfDoc { type: 'doc'; version: 1; content: AdfNode[] }

const paragraph = (text: string): AdfNode => ({
  type: 'paragraph',
  content: text.split('\n').flatMap((line, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...(line ? [{ type: 'text', text: line }] : [])]),
});

/** タスクを移すときの説明文。チケットに入れる場所の無い項目も、消えないようにここへ書く */
export function taskDescription(task: Task): AdfDoc {
  const span = spanOf(task);
  const facts = [
    task.meeting && `発生した会議：${task.meeting}`,
    task.minutes && `目安時間：${task.minutes}分`,
    span && `期間：${dayInfo(span.start).year}年 ${spanLabel(span.start, span.end)}`,
  ].filter((v): v is string => !!v);
  const url = task.refUrl
    ? [{ type: 'paragraph', content: [{ type: 'text', text: '参照URL：' }, { type: 'text', text: task.refUrl, marks: [{ type: 'link', attrs: { href: task.refUrl } }] }] }]
    : [];
  const steps = task.steps.trim();
  return { type: 'doc', version: 1, content: [...(steps ? [paragraph(steps)] : []), ...url, ...(facts.length ? [paragraph(facts.join('\n'))] : [])] };
}

/** 添付ファイルの名前（Claude への指示に入れる）。無ければ空 */
export function attachmentText(issue: JiraIssue): string {
  const names = (issue.fields.attachment ?? []).flatMap((a) => (a.filename ? [`- ${a.filename}`] : []));
  return names.length ? `参照資料（参照URLの Jira に添付してあります。開けなければ、始める前に知らせてください）：\n${names.join('\n')}` : '';
}

/** 説明文 → 文字（Claude への指示に入れる） */
export function adfText(doc: unknown): string {
  const inline = (n: AdfNode): string => {
    if (n.type === 'text') return n.text ?? '';
    if (n.type === 'hardBreak') return '\n';
    if (n.type === 'mention' || n.type === 'emoji' || n.type === 'status') return String(n.attrs?.text ?? n.attrs?.shortName ?? '');
    if (n.type === 'inlineCard' || n.type === 'blockCard') return String(n.attrs?.url ?? '');
    return (n.content ?? []).map(inline).join('');
  };
  const block = (n: AdfNode): string => {
    const kids = n.content ?? [];
    if (n.type === 'bulletList' || n.type === 'orderedList') {
      const first = Number(n.attrs?.order ?? 1);
      return kids
        .map((li, i) => `${n.type === 'orderedList' ? `${first + i}.` : '-'} ${(li.content ?? []).map(block).join('\n').replaceAll('\n', '\n  ')}`)
        .join('\n');
    }
    if (n.type === 'tableRow') return kids.map((c) => (c.content ?? []).map(block).join(' ')).join(' | ');
    if (n.type === 'table') return kids.map(block).join('\n');
    const inlineOnly = !kids.length || kids.every((k) => ['text', 'hardBreak', 'mention', 'emoji', 'status', 'inlineCard', 'date'].includes(k.type));
    return inlineOnly ? inline(n) : kids.map(block).join('\n\n');
  };
  return doc && typeof doc === 'object' && Array.isArray((doc as AdfDoc).content) ? (doc as AdfDoc).content.map(block).join('\n\n').trim() : '';
}

// ---------- ステータスの変更 ----------

export interface JiraTransition {
  id: string;
  name: string;
  to?: { name?: string; statusCategory?: { key?: string } };
  fields?: Record<string, { required?: boolean; hasDefaultValue?: boolean; name?: string }>;
}

export const toMove = (t: JiraTransition): TicketMove => ({
  id: t.id,
  name: t.name,
  to: statusOfCategory(t.to?.statusCategory?.key),
  toName: t.to?.name ?? t.name,
  needs: Object.entries(t.fields ?? {}).flatMap(([id, f]) => (f.required && !f.hasDefaultValue ? [f.name ?? id] : [])),
});

/** 自動で選べるもの。行き先に当たるものがちょうど1つで、入れる項目も無いときだけ */
export function onlyMove(moves: TicketMove[], to: TaskStatus): TicketMove | null {
  const hits = moves.filter((m) => m.to === to);
  return hits.length === 1 && !hits[0].needs.length ? hits[0] : null;
}
