import { CLAUDE_NAME_MAX } from '@/domain/rules';
import { linkLine, sessionKindOf, sessionOpenUrl } from '@/domain/sessionState';
import { TASK_KIND_LOOK, TASK_STATUSES, TASK_STEPS_MAX } from '@/domain/taskPlan';
import type { NewSessionKind, Session, Task, TaskStatus } from '@/domain/types';

/**
 * タスクと Claude（セッション）のつながり。
 * バックログ：手順を作成（手書きの手順を Claude が具体化）→ TODO：作業開始 → 進行中・レビュー中：作業確認（セッションを開く）
 */

/** 頼むこと。steps=手順の具体化 / work=手順どおりに作業 */
export type TaskJob = 'steps' | 'work';

/** タスクの頼み方。openUrl は、開くと始められるリンク（新しいセッションなら、指示が入力欄に入っている） */
export interface TaskStart {
  task: Task;
  session: Session;
  openUrl: string;
}

/** 作業が終わったしるし（作業を頼んだ返答の最後に書いてもらう） */
const DONE_MARK = '[作業完了]';

/**
 * Claude に送る指示。終わったしるしを確実に受け取れるのは Code だけなので、Code にだけ頼む。
 * 新しいセッションなら、結びつけるための一文（目印の token）を、長くて切れても残るよう先頭のほうに置く
 */
export function taskPrompt(task: Task, job: TaskJob, to: { kind: NewSessionKind; token?: string }): string {
  const code = to.kind === 'code';
  const link = to.token ? `\n${linkLine(to.kind, to.token)}` : '';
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

/** チャット・Cowork に手順を頼んだタスクで、できた手順を貼り付けて保存した → TODO に進める（Code は返答を直接受け取るので、手では進めない） */
export function stepsPasted(before: Task, after: Pick<Task, 'status' | 'steps'>, session: Session | undefined): boolean {
  if (before.status !== 'backlog' || after.status !== 'backlog' || !session || isUnsent(session) || targetKind(before, session) === 'code') return false;
  return !!after.steps.trim() && after.steps !== before.steps;
}

/** Claude の返答から、タスクをどう進めるか。手順か、作業が終わったしるしがあれば、その変更。無ければ null */
export function progressFromReply(status: TaskStatus, reply: string): { steps: string; status: 'todo' } | { status: 'review' } | null {
  if (status === 'backlog') {
    // 最後の <手順>…</手順>
    const from = reply.lastIndexOf('<手順>');
    const to = reply.indexOf('</手順>', from);
    const steps = from < 0 || to < 0 ? '' : reply.slice(from + '<手順>'.length, to).trim();
    return steps ? { steps: [...steps].slice(0, TASK_STEPS_MAX).join(''), status: 'todo' } : null;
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

/** タスクのための Claude（タスクに紐づいた、部署の無いもの）。工場にいるので、オフィスには出さない。部署に入れたものは、部署に出す */
export function taskOnlyIds(tasks: Task[] | null, sessions: Session[]): Set<string> {
  const linked = new Set((tasks ?? []).flatMap((t) => t.sessionId ?? []));
  return new Set(sessions.filter((s) => s.departmentId === null && linked.has(s.id)).map((s) => s.id));
}

/** タスクのボタン。start=Claude に頼む（指示を入れて開く）/ open=紐づいたセッションを開く。完了には無い */
export function taskAction(task: Task, session: Session | undefined): { label: string; run: 'start' | 'open' } | null {
  if (task.status === 'done') return null;
  // 中身を取得できていないチケットは、始められない
  if (task.ticket && !task.ticket.loaded) return session && !isUnsent(session) ? { label: '作業確認', run: 'open' } : null;
  if (task.status === 'todo') return { label: '作業開始', run: 'start' };
  if (task.status === 'backlog') {
    // 具体化している途中は、そのセッションを見に行けるようにする
    return session?.claudeCodeConnected && session.status !== 'idle' ? { label: '手順を作成中…', run: 'open' } : { label: '手順を作成', run: 'start' };
  }
  if (!session) return { label: '作業開始', run: 'start' };
  return { label: '作業確認', run: isUnsent(session) ? 'start' : 'open' };
}
