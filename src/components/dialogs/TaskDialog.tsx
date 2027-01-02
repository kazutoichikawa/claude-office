import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useApp } from '@/app/AppContext';
import type { Result } from '@/app/actions';
import type { DialogState } from '@/app/store';
import { Modal, useUntilClosed } from '@/components/dialogs/Modal';
import { type FileRow, TaskFiles, taskFileUrl } from '@/components/tasks/TaskFiles';
import { ConfirmFooter, DialogHeader, ErrorLine, UrlForm, useFieldForm, type Nav } from '@/components/dialogs/parts';
import { TaskToTicket } from '@/components/dialogs/TaskToTicket';
import { DeleteTicket, TicketForm, TicketMoves } from '@/components/dialogs/TicketScreens';
import { newTaskDefaults, TASK_KIND_LOOK, TASK_KINDS, TASK_MEETING_MAX, TASK_MINUTES_MAX, TASK_STATUS_LOOK, TASK_STATUSES, TASK_STEPS_MAX, TASK_TITLE_MAX, TASK_URL_MAX, validateTaskInput } from '@/domain/taskPlan';
import { checkTaskFile, TASK_FILES_MAX } from '@/domain/taskFiles';
import { canLinkUrl, isUnsent, otherAction, type TaskAction, taskAction } from '@/domain/taskWork';
import type { Task, TaskInput, TaskStatus } from '@/domain/types';

const TITLE_ID = 'tkdlg-title';
const KINDS = ['taskForm', 'deleteTask', 'taskUrl', 'moveTicket', 'taskToTicket'] as const;
type TaskDialogState = Extract<DialogState, { kind: (typeof KINDS)[number] }>;
const isTask = (d: DialogState | null): d is TaskDialogState => !!d && (KINDS as readonly string[]).includes(d.kind);

/** タスクの作成・編集・削除のモーダル */
export function TaskDialog() {
  const { state, dispatch } = useApp();
  const dialog = isTask(state.dialog) ? state.dialog : null;
  const task = dialog?.taskId ? state.tasks?.find((t) => t.id === dialog.taskId) : undefined;
  /** 対象が（別の画面などで）消えた */
  const missing = !!dialog?.taskId && !task;
  const nav = useMemo<Nav>(() => ({ close: () => dispatch({ type: 'dialog/close' }), go: (d) => dispatch({ type: 'dialog/open', dialog: d }) }), [dispatch]);
  useEffect(() => {
    if (missing) nav.close();
  }, [missing, nav]);
  const returnFocus = useCallback(() => document.querySelector<HTMLElement>('.tkadd'), []);

  const open = !!dialog && !missing;
  return (
    <Modal open={open} labelledBy={TITLE_ID} className="dlg pdlg" onClose={nav.close} returnFocus={returnFocus}>
      {/* 開いているあいだに Claude が手順を書き終えたら、入力欄も新しくする */}
      {open && dialog.kind === 'taskForm' && task?.ticket ? <TicketForm key={task.id} nav={nav} task={task} titleId={TITLE_ID} /> : null}
      {open && dialog.kind === 'taskForm' && !task?.ticket ? <TaskForm key={task ? `${task.id}:${task.status}:${task.steps}` : 'new'} nav={nav} task={task} firstStatus={dialog.status} firstError={dialog.error} /> : null}
      {open && dialog.kind === 'deleteTask' && task?.ticket ? <DeleteTicket key={task.id} nav={nav} task={task} titleId={TITLE_ID} /> : null}
      {open && dialog.kind === 'deleteTask' && task && !task.ticket ? <DeleteTask nav={nav} task={task} /> : null}
      {open && dialog.kind === 'taskUrl' && task ? <TaskUrl nav={nav} task={task} /> : null}
      {open && dialog.kind === 'moveTicket' && task?.ticket ? <TicketMoves key={task.id} nav={nav} task={task} titleId={TITLE_ID} /> : null}
      {open && dialog.kind === 'taskToTicket' && task && !task.ticket ? <TaskToTicket nav={nav} task={task} titleId={TITLE_ID} /> : null}
    </Modal>
  );
}

/** 入力中の値。担当のセッションは、ボタンを押したときに決まるので扱わない */
type Draft = Omit<TaskInput, 'sessionId'>;

function TaskForm({ nav, task, firstStatus, firstError }: { nav: Nav; task?: Task; firstStatus?: TaskStatus; firstError?: string }) {
  const { state, actions } = useApp();
  const untilClosed = useUntilClosed();
  const { inputRef, error, setError, busy, setBusy, fail } = useFieldForm();
  const [v, setV] = useState<Draft>(() => {
    if (!task) return { ...newTaskDefaults(new Date()), ...(firstStatus ? { status: firstStatus } : {}) };
    const { id: _id, sessionId: _sessionId, files: _files, ...input } = task;
    return input;
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: 開いたときに一度だけ出す
  useEffect(() => {
    if (firstError) setError(firstError);
  }, []);
  /** 選んだ参照資料。タスクを作るまでは送れないので、追加のときだけ溜めておく */
  const [picked, setPicked] = useState<{ key: string; file: File }[]>([]);
  const set = (change: Partial<Draft>) => {
    setV((now) => ({ ...now, ...change }));
    setError('');
  };
  const session = state.sessions.find((s) => s.id === task?.sessionId);
  const action = task && taskAction({ ...task, ...v }, session);
  const other = task && otherAction({ ...task, ...v }, session);
  /** いまの内容を保存してから、頼むか開く */
  const run = (a: TaskAction) => task && void submit((input) => actions.runTask(task.id, input, a), () => {});
  /** セッションが始まったら、種類は変えられない */
  const kindFixed = !!session && !isUnsent(session);

  const submit = async <R extends Result>(save: (input: Omit<TaskInput, 'sessionId'>) => Promise<R>, done: (res: Extract<R, { ok: true }>) => void = nav.close) => {
    // 片方の日付だけなら、1日のタスクにする
    const check = validateTaskInput({ ...v, startDate: v.startDate ?? v.endDate, endDate: v.endDate ?? v.startDate }, false);
    if (!check.ok) return setError(check.error);
    setBusy(true);
    const { sessionId: _none, ...input } = check.value as TaskInput;
    const res = await untilClosed(save(input));
    if (!res) return;
    if (res.ok) return done(res as Extract<R, { ok: true }>);
    fail(res.error, false);
  };
  const addFiles = async (files: File[]) => {
    setError('');
    if (task) {
      setBusy(true);
      const res = await untilClosed(actions.addTaskFiles(task.id, files));
      if (!res) return;
      setBusy(false);
      if (!res.ok) setError(res.error);
      return;
    }
    const errors: string[] = [];
    const ok = files.filter((f) => {
      const check = checkTaskFile(f.name, f.size);
      if (!check.ok) errors.push(`「${f.name}」：${check.error}`);
      return check.ok;
    });
    const room = TASK_FILES_MAX - picked.length;
    if (ok.length > room) errors.push(`参照資料は1つのタスクに${TASK_FILES_MAX}個までです`);
    setPicked([...picked, ...ok.slice(0, room).map((file) => ({ key: crypto.randomUUID(), file }))]);
    if (errors.length) setError(errors.join('\n'));
  };
  const removeFile = async (taskId: string, fileId: string) => {
    setBusy(true);
    const res = await untilClosed(actions.deleteTaskFile(taskId, fileId));
    if (!res) return;
    setBusy(false);
    setError(res.ok ? '' : res.error);
  };
  const fileRows: FileRow[] = task
    ? task.files.map((f) => ({ key: f.id, name: f.name, size: f.size, href: taskFileUrl(task.id, f), remove: () => void removeFile(task.id, f.id) }))
    : picked.map(({ key, file }) => ({ key, name: file.name, size: file.size, remove: () => setPicked((now) => now.filter((p) => p.key !== key)) }));
  const dateField = (label: string, key: 'startDate' | 'endDate') => (
    <label className="dfield">
      <span className="dfieldname">{label}</span>
      <input className="dinput" type="date" min="2000-01-01" max="2099-12-31" value={v[key] ?? ''} disabled={busy} onChange={(e) => set({ [key]: e.target.value || null })} />
    </label>
  );

  return (
    <>
      <DialogHeader title={task ? 'タスクを編集' : 'タスクを追加'} onClose={nav.close} titleId={TITLE_ID} />
      <form
        className="dform"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (task) return void submit((input) => actions.updateTask(task.id, input));
          void submit(
            (input) => actions.createTask({ ...input, sessionId: null }, picked.map((p) => p.file)),
            // 送れなかった資料があれば、できたタスクの編集画面で知らせる（選び直せる）
            ({ taskId, fileError }) => (fileError ? nav.go({ kind: 'taskForm', taskId, error: fileError }) : nav.close()),
          );
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) e.preventDefault();
        }}
        onDrop={(e) => {
          const files = [...e.dataTransfer.files];
          if (!files.length) return;
          e.preventDefault(); // 止めないと、画面がそのファイルに移ってしまう
          if (!busy) void addFiles(files);
        }}
      >
        {task && action ? (
          <div className="tkgo">
            <button type="button" className="dbtn primary" disabled={busy} title="いまの内容を保存してから開きます" onClick={() => run(action)}>
              {action.label}
            </button>
            {other ? (
              <button type="button" className="dbtn" disabled={busy} onClick={() => run(other)}>
                {other.label}
              </button>
            ) : null}
            <span>{TASK_KIND_LOOK[v.kind].sessionLabel} {action.run === 'open' ? 'のセッションを開きます' : session && !kindFixed && action.job === 'steps' ? 'で、手順の作成からやり直します' : kindFixed ? 'のセッションに頼みます' : 'で始めます'}</span>
          </div>
        ) : null}
        <label className="dfield">
          <span className="dfieldname">タスク名</span>
          <input ref={inputRef} className="dinput" type="text" autoComplete="off" maxLength={TASK_TITLE_MAX} value={v.title} disabled={busy} onChange={(e) => set({ title: e.target.value })} />
        </label>
        <fieldset className="dkinds">
          <legend className="dfieldname">セッションの種類</legend>
          <div className="fnext">
            {TASK_KINDS.map((k) => (
              <label key={k} className="fchip">
                <input type="radio" name="task-kind" checked={v.kind === k} disabled={busy || kindFixed} onChange={() => set({ kind: k })} />
                {TASK_KIND_LOOK[k].sessionLabel}
              </label>
            ))}
          </div>
          {kindFixed ? <p className="dnote">セッションが始まっているので、種類は変えられません。</p> : null}
        </fieldset>
        <fieldset className="dkinds">
          <legend className="dfieldname">ステータス</legend>
          <div className="fnext">
            {TASK_STATUSES.map((s) => (
              <label key={s} className="fchip tkchip" style={{ '--sc': TASK_STATUS_LOOK[s].color } as CSSProperties}>
                <input type="radio" name="task-status" checked={v.status === s} disabled={busy} onChange={() => set({ status: s })} />
                {TASK_STATUS_LOOK[s].label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="dfield">
          <span className="dfieldname">手順</span>
          <textarea className="dinput" rows={6} maxLength={TASK_STEPS_MAX} placeholder={'1. …\n2. …\n（おおまかで大丈夫です。「手順を作成」で Claude が具体化します）'} value={v.steps} disabled={busy} onChange={(e) => set({ steps: e.target.value })} />
        </label>
        <label className="dfield">
          <span className="dfieldname">参照URL</span>
          <input className="dinput" type="url" autoComplete="off" placeholder="https://" maxLength={TASK_URL_MAX} value={v.refUrl} disabled={busy} onChange={(e) => set({ refUrl: e.target.value })} />
        </label>
        <TaskFiles
          rows={fileRows}
          busy={busy}
          note={TASK_KIND_LOOK[v.kind].session === 'code' ? 'Code には保存場所を伝えます。' : `${TASK_KIND_LOOK[v.kind].sessionLabel} には自動で渡せないので、送信するときに添付してください。`}
          onPick={(files) => void addFiles(files)}
        />
        <div className="tkpair">
          <label className="dfield">
            <span className="dfieldname">発生した会議</span>
            <input className="dinput" type="text" autoComplete="off" maxLength={TASK_MEETING_MAX} value={v.meeting} disabled={busy} onChange={(e) => set({ meeting: e.target.value })} />
          </label>
          <label className="dfield">
            <span className="dfieldname">目安時間（分）</span>
            <input className="dinput" type="number" inputMode="numeric" min={1} max={TASK_MINUTES_MAX} step={1} value={v.minutes ?? ''} disabled={busy} onChange={(e) => set({ minutes: e.target.value === '' ? null : Number(e.target.value) })} />
          </label>
        </div>
        <div className="tkpair">
          {dateField('開始日', 'startDate')}
          {dateField('終了日', 'endDate')}
        </div>
        <ErrorLine error={error} />
        {task && canLinkUrl(task) ? (
          <button type="button" className="dbtn" disabled={busy} title="いまの内容を保存してから、URL を貼る画面に移ります" onClick={() => void submit((input) => actions.updateTask(task.id, input), () => nav.go({ kind: 'taskUrl', taskId: task.id }))}>
            🔗 {session && !isUnsent(session) ? 'セッションを付け替える…' : 'セッションの URL を登録…'}
          </button>
        ) : null}
        {task && state.ticketSync?.spaces.length && task.status !== 'done' ? (
          <button type="button" className="dbtn" disabled={busy} title="いまの内容を保存してから、移す前に確かめます" onClick={() => void submit((input) => actions.updateTask(task.id, input), () => nav.go({ kind: 'taskToTicket', taskId: task.id }))}>
            Jira に移す…
          </button>
        ) : null}
        <div className="dfoot">
          <button type="button" className="dbtn" disabled={busy} onClick={() => (task ? nav.go({ kind: 'deleteTask', taskId: task.id }) : nav.close())}>
            {task ? '削除…' : 'キャンセル'}
          </button>
          <button type="submit" className="dbtn primary" disabled={busy}>
            {busy ? '保存しています…' : task ? '保存する' : '追加する'}
          </button>
        </div>
      </form>
    </>
  );
}

/** すでにあるセッションの URL を貼って、担当として登録する（チケットも同じ） */
function TaskUrl({ nav, task }: { nav: Nav; task: Task }) {
  const { state, actions } = useApp();
  const session = state.sessions.find((s) => s.id === task.sessionId);
  const linked = !!session && !isUnsent(session);
  /** 開いたときから紐づいていた */
  const [relink] = useState(linked);
  // 貼る前に自動で紐づいたら、上書きしないように閉じる
  const open = canLinkUrl(task) && (relink || !linked);
  useEffect(() => {
    if (!open) nav.close();
  }, [open, nav]);
  return (
    <UrlForm
      nav={nav}
      title={task.ticket?.key ?? task.title}
      titleId={TITLE_ID}
      lead={`「${task.title}」を進めているセッションの URL を貼ってください。セッションの種類（チャット・Cowork・Code）は、URL に合わせて変わります。${relink ? 'いまのセッションから付け替えます（前のセッションは Claude Desktop に残ります）。' : ''}`}
      okLabel={relink ? '付け替える' : undefined}
      fieldName="セッションの URL"
      onBack={() => nav.go({ kind: 'taskForm', taskId: task.id })}
      clipboard
      submit={(url) => actions.linkTask(task.id, url)}
    />
  );
}

function DeleteTask({ nav, task }: { nav: Nav; task: Task }) {
  const { actions } = useApp();
  const [error, setError] = useState('');
  return (
    <>
      <DialogHeader title="タスクを削除" onClose={nav.close} titleId={TITLE_ID} />
      <p className="dlead">タスク「{task.title}」を削除します。この操作は元に戻せません。{task.files.length ? '参照資料も消えます。' : ''}Claude Desktop のセッションは残ります。</p>
      <ErrorLine error={error} />
      <ConfirmFooter backLabel="キャンセル" onBack={nav.close} onOk={() => actions.deleteTask(task.id)} onError={setError} onDone={nav.close} />
    </>
  );
}
