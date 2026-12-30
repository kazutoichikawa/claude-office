import { CLAUDE_NAME_MAX } from '@/domain/rules';
import { linkLine, sessionKindOf, sessionOpenUrl } from '@/domain/sessionState';
import { TASK_KIND_LOOK, TASK_KINDS, TASK_STATUSES, TASK_STEPS_MAX } from '@/domain/taskPlan';
import type { NewSessionKind, Session, Task, TaskInput, TaskKind } from '@/domain/types';

/**
 * タスクと Claude（セッション）のつながり。
 * TODO：手順を作成（手書きの手順を Claude が具体化）→ 以後は、どのステータスでも作業確認（セッションを開くだけ。紐づいていなければ手順からやり直す）。作業を頼む「作業開始」は編集画面に置く
 */

/** 頼むこと。steps=手順の具体化 / work=手順どおりに作業 */
export type TaskJob = 'steps' | 'work';

/** タスクの頼み方。openUrl は、開くと始められるリンク（新しいセッションなら、指示が入力欄に入っている） */
export interface TaskStart {
  task: Task;
  session: Session;
  openUrl: string;
}

/** タスクの担当に、すでにあるセッションの URL を紐づけた結果 */
export type TaskLink = Pick<TaskStart, 'task' | 'session'>;

/** 作業が終わったしるし（作業を頼んだ返答の最後に書いてもらう） */
const DONE_MARK = '[作業完了]';

/**
 * Claude に送る指示。終わったしるしを確実に受け取れるのは Code だけなので、Code にだけ頼む。
 * 新しいセッションなら、結びつけるための一文（目印の token）を、長くて切れても残るよう先頭のほうに置く
 */
export function taskPrompt(task: Task, job: TaskJob, to: { kind: NewSessionKind; token?: string }): string {
  const code = to.kind === 'code';
  const marker = linkLine(to.kind, to.token);
  const link = marker && `\n${marker}`;
  const steps = task.steps.trim();
  const facts = [
    task.refUrl && `参照URL：${task.refUrl}`,
    task.meeting && `発生した会議：${task.meeting}`,
    task.minutes && `目安時間：${task.minutes}分`,
    task.startDate && `期間：${task.startDate}〜${task.endDate}`,
    task.files.length &&
      (code
        ? `参照資料（作業の前に読んでください）：\n${task.files.map((f) => `- ${f.name}：${f.path}`).join('\n')}`
        : `参照資料（この資料を添付してください。添付が見当たらなければ、始める前に知らせてください）：\n${task.files.map((f) => `- ${f.name}`).join('\n')}`),
  ].filter(Boolean);
  const ask =
    job === 'steps'
      ? [
          `まだ作業は始めずに、手順だけを具体的にしてください。手書きの手順をもとに、必要なら参照URL${code ? 'や作業フォルダ' : ''}を確かめて、1つずつそのまま実行できる細かさにします。分からないことがあれば、先に質問してください。`,
          code
            ? '決まったら、返答の最後に、手順だけを次の形で書いてください（この部分がタスクに保存されます）。\n<手順>\n1. …\n2. …\n</手順>'
            : '決まったら、返答の最後に、手順だけを「1. …」から始まる番号付きで、コードブロックに書いてください（この部分がタスクに保存されます）。',
        ]
      : [
          '下の手順のとおりに作業を進めてください。判断に迷うところは質問してください。',
          code && !task.ticket ? `すべて終わったら、結果をまとめた返答の最後の行に ${DONE_MARK} と書いてください（タスクがレビュー中に進みます）。` : 'すべて終わったら、結果をまとめてください。',
        ];
  return [
    `タスク「${task.title}」の${job === 'steps' ? '手順を作成します' : '作業を始めます'}。${link}`,
    ...ask,
    ...facts,
    `${job === 'steps' ? '手書きの手順' : '手順'}：\n${steps || '（まだありません。タスク名から考えてください）'}`,
  ].join('\n\n');
}

/** チャット・Cowork の返答から、できた手順（最後のコードブロックで、「1.」から始まるもの）。質問などで、まだ無ければ null */
export function stepsFromReply(reply: string): string | null {
  const last = [...reply.matchAll(/^[ \t]*```[^\n]*\n([\s\S]*?)\n[ \t]*```[ \t]*$/gm)].at(-1)?.[1].trim();
  return last && /^1[.．)）]/.test(last) ? [...last].slice(0, TASK_STEPS_MAX).join('') : null;
}

/** 手順を待っているチャット・Cowork のタスクに、できた手順が貼り付けられたか（Code は返答を直接受け取るので、手の書き換えでは決めない） */
export function stepsPasted(before: Task, patch: Partial<TaskInput>, session: Session | undefined): boolean {
  if (before.status !== 'todo' || before.stepsState !== 'asked' || (patch.status ?? 'todo') !== 'todo') return false;
  if (!session || isUnsent(session) || targetKind(before, session) === 'code') return false;
  return !!patch.steps?.trim() && patch.steps !== before.steps;
}

/** Claude の返答から、タスクをどう進めるか。手順か、作業が終わったしるしがあれば、その変更。無ければ null */
export function progressFromReply({ status, stepsState }: Pick<Task, 'status' | 'stepsState'>, reply: string): { steps: string } | { status: 'review' } | null {
  if (status === 'todo' && stepsState === 'asked') {
    // 最後の <手順>…</手順>
    const from = reply.lastIndexOf('<手順>');
    const to = reply.indexOf('</手順>', from);
    const steps = from < 0 || to < 0 ? '' : reply.slice(from + '<手順>'.length, to).trim();
    return steps ? { steps: [...steps].slice(0, TASK_STEPS_MAX).join('') } : null;
  }
  if (status === 'doing') return reply.trimEnd().endsWith(DONE_MARK) ? { status: 'review' } : null;
  return null;
}

/** タスクのために発行するセッションの名前 */
export function taskSessionTitle(title: string): string {
  const chars = [...title.trim().replace(/\s+/g, ' ')];
  return chars.length > CLAUDE_NAME_MAX ? `${chars.slice(0, CLAUDE_NAME_MAX - 1).join('')}…` : chars.join('');
}

/** 指示を送る相手の種類。始まっているセッションはその種類、まだなら種別で決まる */
export function targetKind(task: Task, session: Session | undefined): NewSessionKind {
  const is = session && !isUnsent(session) ? sessionKindOf(session) : 'none';
  return is === 'code' || is === 'chat' || is === 'cowork' ? is : TASK_KIND_LOOK[task.kind].session;
}

/** セッションの URL に合う種別。スケジュールなど、合うものが無ければ null */
export const kindOfUrl = (url: string): TaskKind | null => {
  const kind = sessionKindOf({ url });
  return TASK_KINDS.find((k) => TASK_KIND_LOOK[k].session === kind) ?? null;
};

/** セッションの URL をあとから登録できるか：完了していなくて、まだセッションが始まっていない・紐づいていない */
export const canLinkUrl = (task: Task, session: Session | undefined): boolean => task.status !== 'done' && (!session || isUnsent(session));

/** 発行したが、まだ Claude Desktop で始まっていない・紐づいていない（開けるものが無い） */
export const isUnsent = (s: Session): boolean => sessionOpenUrl(s) === null;

/** 完了していないタスクの Claude（セッション ID → そのタスク）。いくつも受け持っていれば、いちばん進んでいるもの */
export function crewOf(tasks: Task[] | null): Map<string, Task> {
  const crew = new Map<string, Task>();
  for (const t of tasks ?? []) {
    if (!t.sessionId || t.status === 'done') continue;
    const now = crew.get(t.sessionId);
    if (!now || TASK_STATUSES.indexOf(t.status) > TASK_STATUSES.indexOf(now.status)) crew.set(t.sessionId, t);
  }
  return crew;
}

/** 工場にいる Claude。session が無いのは、担当のセッションがまだ無い Jira のチケット */
export interface CrewTask {
  task: Task;
  session?: Session;
}

/** 工場に出す Claude：完了していないタスクの担当と、担当がまだいない Jira のチケット（チケットは、セッションの有無に関わらず出す） */
export function factoryCrew(tasks: Task[] | null, sessions: Session[]): CrewTask[] {
  const crew = crewOf(tasks);
  const known = new Set(sessions.map((s) => s.id));
  return [
    ...sessions.flatMap((session) => {
      const task = crew.get(session.id);
      return task ? [{ task, session }] : [];
    }),
    ...(tasks ?? []).filter((t) => t.ticket && t.status !== 'done' && !(t.sessionId && known.has(t.sessionId))).map((task) => ({ task })),
  ];
}

/** タスクのための Claude（タスクに紐づいた、部署の無いもの）。工場にいるので、オフィスには出さない。部署に入れたものは、部署に出す */
export function taskOnlyIds(tasks: Task[] | null, sessions: Session[]): Set<string> {
  const linked = new Set((tasks ?? []).flatMap((t) => t.sessionId ?? []));
  return new Set(sessions.filter((s) => s.departmentId === null && linked.has(s.id)).map((s) => s.id));
}

/** タスクのボタン。start=Claude に頼む（job の指示を入れて開く）/ open=紐づいたセッションを開く */
export interface TaskAction {
  label: string;
  run: 'start' | 'open';
  job: TaskJob;
}

const MAKE_STEPS: TaskAction = { label: '手順を作成', run: 'start', job: 'steps' };
const START_WORK: TaskAction = { label: '作業開始', run: 'start', job: 'work' };

/** チケット（Jira）のボタン。手順の保存先が無いので「手順を作成」は無く、作業開始 → 作業確認。中身を取得できていないものと、タスクのまとめのエピックは始められない（始まったセッションがあれば、開ける） */
function ticketAction(task: Task, session: Session | undefined): TaskAction | null {
  const open: TaskAction = { label: '作業確認', run: 'open', job: 'work' };
  if (!task.ticket?.loaded || task.ticket.level === 'epic') return session && !isUnsent(session) ? open : null;
  if (task.status === 'todo' || !session) return START_WORK;
  return isUnsent(session) ? { ...open, run: 'start' } : open;
}

/**
 * いま押すボタン。手順を作成 → 作業確認（セッションに移るだけ）。完了には無い。
 * まだセッションが紐づいていなければ、「作業確認」で手順の作成からやり直す（指示を入れた下書きを開く）。
 * 担当のセッションが消えていたら、始め直すボタンに戻る。自分の担当ではないチケットには無い
 */
export function taskAction(task: Task, session: Session | undefined): TaskAction | null {
  if (task.status === 'done' || task.ticket?.other) return null;
  if (task.ticket) return ticketAction(task, session);
  const todo = task.status === 'todo';
  if (todo && (task.stepsState === 'none' || !session)) return MAKE_STEPS;
  if (!session) return START_WORK;
  return { label: '作業確認', run: isUnsent(session) ? 'start' : 'open', job: 'steps' };
}

/** 編集画面だけに出す、もう1つのボタン。TODO か、まだセッションが紐づいていないタスクの作業を頼む */
export function otherAction(task: Task, session: Session | undefined): TaskAction | null {
  if (task.status === 'done' || task.ticket) return null;
  return task.status === 'todo' || (session && isUnsent(session)) ? START_WORK : null;
}
