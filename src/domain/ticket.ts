import { dayInfo, isDate, spanLabel, spanOf, TASK_KINDS } from '@/domain/taskPlan';
import type { Check } from '@/domain/rules';
import type { EpicProgress, Task, TaskKind, TaskStatus, TicketLevel } from '@/domain/types';

/**
 * 外部のチケット（Jira Cloud）。中身は DB に持たず、取得したものをタスクと同じ形（Task の ticket 付き）にして画面に出す。
 * DB にあるのは、チケットの ID・種別・担当の Claude だけ（ticket_links）
 */

/** 持ち場。完了は、Jira の「完了」の分類だけで決まる（完了したチケットは取得しないため） */
export const TICKET_STAGES = ['todo', 'doing', 'review'] as const satisfies readonly TaskStatus[];
export type TicketStage = (typeof TICKET_STAGES)[number];
/** Jira のステータスの ID → 持ち場。自動の対応（分類）から変えたものだけを入れる */
export type StatusMap = Record<string, TicketStage>;

/** 1つのスペースへの接続設定。いくつでも持てる（API トークンは含まない） */
export interface TicketConnection {
  id: string;
  siteUrl: string;
  cloudId: string;
  spaceId: string;
  spaceKey: string;
  accountEmail: string;
  accountId: string;
  issueTypeId: string;
  /** 開始日に使う項目。使わなければ null */
  startDateFieldId: string | null;
  statusMap: StatusMap;
}

/** 設定画面で入れる項目。残りは Jira に聞いて決める */
export type TicketConnectionInput = Pick<TicketConnection, 'siteUrl' | 'spaceKey' | 'accountEmail'>;

/** 設定画面で選ぶ対応 */
export type TicketMapping = Pick<TicketConnection, 'issueTypeId' | 'startDateFieldId' | 'statusMap'>;

/** スペースで使うステータス。auto は、何も選ばないときの持ち場（完了は変えられない） */
export interface SpaceStatus { id: string; name: string; auto: TaskStatus }

/** 接続を確かめた結果。startDateFieldId は、名前から見つけた開始日の項目 */
export interface TicketProbe extends Omit<TicketConnection, 'id' | 'issueTypeId' | 'statusMap'> {
  accountName: string;
  spaceName: string;
  issueTypes: { id: string; name: string }[];
  /** 開始日に選べる、日付の項目 */
  dateFields: { id: string; name: string }[];
  statuses: SpaceStatus[];
}

export interface TicketLink {
  id: string;
  /** どのスペースのチケットか（接続設定の ID） */
  connectionId: string;
  issueId: string;
  issueKey: string;
  kind: TaskKind;
  sessionId: string | null;
}

/** 設定してあるスペース（画面で選ぶときに使う） */
export interface TicketSpace { id: string; key: string; siteUrl: string }

/** 取得の様子 */
export interface TicketSync {
  /** 設定してあるスペース。無ければ、まだ連携していない */
  spaces: TicketSpace[];
  /** すべてのスペースを取得できた時刻（ミリ秒）。まだのものがあれば null */
  syncedAt: number | null;
  /** 直前の取得に失敗したわけ */
  error: string | null;
}

export interface TicketList { tickets: Task[]; sync: TicketSync }

/** ステータスの選択肢。needs は、Jira の画面で入れないといけない項目（あれば、このアプリからは選べない） */
export interface TicketMove { id: string; name: string; to: TaskStatus; toName: string; needs: string[] }

/** 削除の前に見せる、サブタスク（担当も完了も問わない） */
export interface TicketSubtask { id: string; key: string; title: string; statusName: string }

/** チケットの種類。hierarchyLevel は、エピックが 1（その上もありうる）、ふつうのチケットが 0、サブタスクが -1 */
interface JiraIssueType { id?: string; hierarchyLevel?: number; subtask?: boolean }

/** スペースで作れるチケットの種類（Jira の返事） */
export interface JiraTypeMeta extends JiraIssueType { id: string; name: string }

/** タスクを移すときに選ぶ種類 */
export interface TicketType { id: string; name: string; level: TicketLevel }
/** firstId は、はじめに選んでおく種類（設定で選んだもの） */
export interface TicketTypes { types: TicketType[]; firstId: string }
/** 移すときの種類と親。parentId はチケットの ID */
export interface TicketPlace { issueTypeId: string; parentId?: string }

/** タスクを移すときに選ぶ親（担当は問わない） */
export interface TicketParentOption { id: string; key: string; title: string; statusName: string }

interface JiraStatus { id?: string; name?: string; statusCategory?: { key?: string } }

/** Jira のチケット（使う項目だけ） */
export interface JiraIssue {
  id: string;
  key: string;
  fields: {
    summary?: string;
    status?: JiraStatus;
    assignee?: { accountId?: string } | null;
    project?: { id?: string };
    duedate?: string | null;
    issuetype?: JiraIssueType;
    parent?: { key?: string; fields?: { summary?: string; issuetype?: JiraIssueType; status?: JiraStatus } } | null;
    description?: unknown;
    attachment?: { filename?: string }[];
    subtasks?: { id: string; key: string; fields?: { summary?: string; status?: JiraStatus } }[];
    [field: string]: unknown;
  };
}

/** Jira の件名の上限 */
export const TICKET_TITLE_MAX = 255;

/** Jira のステータスの分類（new / indeterminate / done）→ タスクのステータス */
export const statusOfCategory = (key: string | undefined): TaskStatus => (key === 'done' ? 'done' : key === 'indeterminate' ? 'doing' : 'todo');

/** チケットのステータス → 持ち場。設定で選んだ対応を、分類より優先する */
export function stageOf(status: JiraStatus | undefined, map: StatusMap): TaskStatus {
  const auto = statusOfCategory(status?.statusCategory?.key);
  return auto === 'done' ? auto : (map[status?.id ?? ''] ?? auto);
}

/** スペースごとの取得の様子を、1つにまとめる。時刻はいちばん古いもの。失敗のわけには、いくつもあればキーを付ける */
export function mergeSync(list: { space: TicketSpace; syncedAt: number | null; error: string | null }[]): TicketSync {
  const times = list.map((s) => s.syncedAt);
  const errors = list.flatMap((s) => (s.error ? [list.length > 1 ? `${s.space.key}：${s.error}` : s.error] : []));
  return {
    spaces: list.map((s) => s.space),
    syncedAt: times.length && times.every((t) => t !== null) ? Math.min(...times) : null,
    error: errors.join(' / ') || null,
  };
}

/** スペースのステータス（チケットの種類ごとに返る）を、重なりを除いて進む順に並べる */
export function spaceStatuses(types: { statuses?: JiraStatus[] }[]): SpaceStatus[] {
  const found = new Map<string, SpaceStatus>();
  for (const s of types.flatMap((t) => t.statuses ?? [])) if (s.id) found.set(s.id, { id: s.id, name: s.name ?? s.id, auto: stageOf(s, {}) });
  const order: TaskStatus[] = [...TICKET_STAGES, 'done'];
  return [...found.values()].sort((a, b) => order.indexOf(a.auto) - order.indexOf(b.auto));
}

const q = (v: string) => `"${v.replace(/["\\]/g, '\\$&')}"`;

/** 自分が担当の、完了していないチケット */
export function ticketJql(c: Pick<TicketConnection, 'spaceId' | 'accountId'>): string {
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

// ---------- 移すときの親 ----------

/** その階層のチケットの親にできる種類：タスクならすぐ上のエピック、サブタスクならふつうのチケット。エピックは親なしで作る */
export function parentTypeIds(types: JiraTypeMeta[], level: TicketLevel): string[] {
  if (level === 'epic') return [];
  return types.filter((t) => (level === 'task' ? t.hierarchyLevel === 1 : levelOf(t) === 'task')).map((t) => t.id);
}

/** 親の候補（担当は問わない）。text の語をすべて件名に含むもの。語の途中までと、「*」の効かない日本語の両方で当てる */
export function parentJql(spaceId: string, typeIds: string[], text: string): string {
  const words = text.split(/[\s"'\\+\-&|!(){}[\]^~*?:/]+/).filter(Boolean);
  const match = words.map((w) => ` AND (summary ~ ${q(w)} OR summary ~ ${q(`${w}*`)})`).join('');
  return `project = ${q(spaceId)} AND issuetype in (${typeIds.map(q).join(', ')}) AND statusCategory != Done${match} ORDER BY updated DESC`;
}

/** 「12」か「ABC-12」→ そのスペースのチケット番号。番号でなければ null */
export function keyInSpace(spaceKey: string, text: string): string | null {
  const [, prefix, number] = /^(?:([a-z][a-z0-9_]*)-)?(\d+)$/i.exec(text.trim()) ?? [];
  return number && (!prefix || prefix.toUpperCase() === spaceKey) ? `${spaceKey}-${number}` : null;
}

// ---------- エピックの進み具合 ----------

/** 進み具合を数えるために取得する項目 */
export const EPIC_FIELDS = ['status', 'duedate', 'issuetype', 'parent'];

/** 画面に出すエピックのキー（自分の担当のものと、自分のチケットの親） */
export function epicKeys(issues: Iterable<JiraIssue>): string[] {
  const keys = new Set<string>();
  for (const { key, fields } of issues) {
    if (levelOf(fields.issuetype) === 'epic') keys.add(key);
    if (fields.parent?.key && levelOf(fields.parent.fields?.issuetype) === 'epic') keys.add(fields.parent.key);
  }
  return [...keys];
}

/** 子のチケット（担当も完了も問わない）。withSelf なら、そのチケット自身も */
export function childrenJql(keys: string[], withSelf: boolean): string {
  const list = keys.map(q).join(', ');
  return `${withSelf ? `key in (${list}) OR ` : ''}parent in (${list}) ORDER BY created ASC`;
}

/** エピックごとに、下にあるタスクとサブタスクを数える。issues は、エピック自身と、その子・孫 */
export function epicProgress(epics: string[], issues: Iterable<JiraIssue>): Map<string, EpicProgress> {
  const byKey = new Map([...issues].map((i) => [i.key, i]));
  const out = new Map<string, EpicProgress>();
  for (const key of epics) {
    const due = byKey.get(key)?.fields.duedate;
    out.set(key, { dueDate: isDate(due) ? due : null, tasks: { done: 0, total: 0 }, subtasks: { done: 0, total: 0 } });
  }
  for (const { key, fields } of byKey.values()) {
    const level = levelOf(fields.issuetype);
    if (level === 'epic') continue;
    // いちばん近いエピックまでたどる
    const seen = new Set([key]);
    let up = fields.parent?.key;
    while (up && !out.has(up) && !seen.has(up)) {
      seen.add(up);
      up = byKey.get(up)?.fields.parent?.key;
    }
    const at = up ? out.get(up) : undefined;
    if (!at) continue;
    const count = level === 'subtask' ? at.subtasks : at.tasks;
    count.total++;
    if (statusOfCategory(fields.status?.statusCategory?.key) === 'done') count.done++;
  }
  return out;
}

/** チケット → 画面のタスク。issue が無い（まだ取得できていない）ときは、キーだけを出す */
export function toTicketTask(link: TicketLink, issue: JiraIssue | undefined, c: Pick<TicketConnection, 'siteUrl' | 'startDateFieldId' | 'statusMap'>, epics?: Map<string, EpicProgress>): Task {
  const key = issue?.key ?? link.issueKey;
  const due = isDate(issue?.fields.duedate) ? issue.fields.duedate : null;
  const from = c.startDateFieldId ? issue?.fields[c.startDateFieldId] : null;
  // 期限だけなら1日のバー。期限が無ければ、開始日があっても日程なし（開始日を期限と取り違えないように）
  const start = due && isDate(from) && from <= due ? from : due;
  const url = ticketUrl(c.siteUrl, key);
  const parent = issue?.fields.parent;
  const epicOf = (k: string) => {
    const epic = epics?.get(k);
    return epic ? { epic } : {};
  };
  return {
    id: link.id,
    title: issue?.fields.summary?.trim() || key,
    kind: link.kind,
    status: stageOf(issue?.fields.status, c.statusMap),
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
        ? { key: parent.key, title: parent.fields?.summary?.trim() || parent.key, url: ticketUrl(c.siteUrl, parent.key), level: levelOf(parent.fields?.issuetype), status: stageOf(parent.fields?.status, c.statusMap), ...epicOf(parent.key) }
        : null,
      ...epicOf(key),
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
    if (!TASK_KINDS.includes(r.kind as TaskKind)) return bad('セッションの種類（チャット・Cowork・Code）を選んでください');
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

/** API トークンのある場所。env は .env か環境変数の JIRA_API_TOKEN */
export type TokenSource = 'keychain' | 'env';
export const TOKEN_MAX = 1000;

/** 登録する API トークン。貼り付けで付いた前後の空白と改行は除く */
export function validateToken(raw: unknown): Check<string> {
  const token = typeof raw === 'string' ? raw.trim() : '';
  if (!token) return { ok: false, error: 'API トークンを入れてください' };
  if (token.length > TOKEN_MAX || !/^[\x21-\x7e]+$/.test(token)) return { ok: false, error: 'API トークンの形が正しくありません。Atlassian のページでコピーしたものを、そのまま貼ってください' };
  return { ok: true, value: token };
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

/** 設定で選んだ対応を、つないだスペースにあるものと照らす。自動の対応と同じものは残さない */
export function validateMapping(raw: unknown, probe: Pick<TicketProbe, 'issueTypes' | 'dateFields' | 'statuses'>): Check<TicketMapping> {
  const bad = (error: string) => ({ ok: false as const, error });
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const type = probe.issueTypes.find((t) => t.id === r.issueTypeId);
  if (!type) return bad('移すときのチケットの種類を選んでください');
  const start = r.startDateFieldId === null ? null : probe.dateFields.find((f) => f.id === r.startDateFieldId)?.id;
  if (start === undefined) return bad('開始日の項目を選び直してください');
  if (typeof r.statusMap !== 'object' || r.statusMap === null || Array.isArray(r.statusMap)) return bad('ステータスの対応を選び直してください');
  const chosen = new Map(Object.entries(r.statusMap));
  const statusMap: StatusMap = {};
  for (const s of probe.statuses) {
    const stage = chosen.get(s.id);
    if (stage === undefined || s.auto === 'done') continue;
    if (!TICKET_STAGES.includes(stage as TicketStage)) return bad(`「${s.name}」の持ち場を選び直してください`);
    if (stage !== s.auto) statusMap[s.id] = stage as TicketStage;
  }
  return { ok: true, value: { issueTypeId: type.id, startDateFieldId: start, statusMap } };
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
  to?: JiraStatus;
  fields?: Record<string, { required?: boolean; hasDefaultValue?: boolean; name?: string }>;
}

export const subtasksOf = (issue: JiraIssue): TicketSubtask[] =>
  (issue.fields.subtasks ?? []).map(({ id, key, fields }) => ({ id, key, title: fields?.summary ?? '', statusName: fields?.status?.name ?? '' }));

export const toMove = (t: JiraTransition, map: StatusMap): TicketMove => ({
  id: t.id,
  name: t.name,
  to: stageOf(t.to, map),
  toName: t.to?.name ?? t.name,
  needs: Object.entries(t.fields ?? {}).flatMap(([id, f]) => (f.required && !f.hasDefaultValue ? [f.name ?? id] : [])),
});

/** 自動で選べるもの。行き先に当たるものがちょうど1つで、入れる項目も無いときだけ */
export function onlyMove(moves: TicketMove[], to: TaskStatus): TicketMove | null {
  const hits = moves.filter((m) => m.to === to);
  return hits.length === 1 && !hits[0].needs.length ? hits[0] : null;
}
