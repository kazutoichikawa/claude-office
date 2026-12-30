import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useApp } from '@/app/AppContext';
import type { Result } from '@/app/actions';
import type { DialogState } from '@/app/store';
import { Modal, useUntilClosed } from '@/components/dialogs/Modal';
import { ConfirmFooter, DialogHeader, ErrorLine, useFieldForm, type Nav } from '@/components/dialogs/parts';
import { TASK_KIND_LOOK, TASK_KINDS, TASK_MEETING_MAX, TASK_MINUTES_MAX, TASK_STATUS_LOOK, TASK_STATUSES, TASK_STEPS_MAX, TASK_TITLE_MAX, TASK_URL_MAX, validateTaskInput } from '@/domain/taskPlan';
import { isUnsent, taskAction } from '@/domain/taskWork';
import type { Task, TaskInput, TaskKind } from '@/domain/types';

const TITLE_ID = 'tkdlg-title';
type TaskDialogState = Extract<DialogState, { kind: 'taskForm' | 'deleteTask' }>;
const isTask = (d: DialogState | null): d is TaskDialogState => d?.kind === 'taskForm' || d?.kind === 'deleteTask';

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
      {open && dialog.kind === 'taskForm' ? <TaskForm key={task ? `${task.id}:${task.status}:${task.steps}` : 'new'} nav={nav} task={task} /> : null}
      {open && dialog.kind === 'deleteTask' && task ? <DeleteTask nav={nav} task={task} /> : null}
    </Modal>
  );
}

/** 入力中の値。種別は、選ぶまで空。担当のセッションは、ボタンを押したときに決まるので扱わない */
type Draft = Omit<TaskInput, 'kind' | 'sessionId'> & { kind: TaskKind | null };
const EMPTY: Draft = { title: '', kind: null, status: 'backlog', startDate: null, endDate: null, refUrl: '', meeting: '', minutes: null, steps: '' };

function TaskForm({ nav, task }: { nav: Nav; task?: Task }) {
  const { state, actions } = useApp();
  const untilClosed = useUntilClosed();
  const { inputRef, error, setError, busy, setBusy, fail } = useFieldForm();
  const [v, setV] = useState<Draft>(() => {
    if (!task) return EMPTY;
    const { id: _id, sessionId: _sessionId, ...input } = task;
    return input;
  });
  const set = (change: Partial<Draft>) => {
    setV((now) => ({ ...now, ...change }));
    setError('');
  };
  const session = state.sessions.find((s) => s.id === task?.sessionId);
  const action = task && taskAction({ ...task, ...v, kind: v.kind ?? task.kind }, session);
  /** セッションが始まったら、種類は変えられない */
  const kindFixed = !!session && !isUnsent(session);

  const submit = async (save: (input: Omit<TaskInput, 'sessionId'>) => Promise<Result>, done = nav.close) => {
    // 片方の日付だけなら、1日のタスクにする
    const check = validateTaskInput({ ...v, startDate: v.startDate ?? v.endDate, endDate: v.endDate ?? v.startDate }, false);
    if (!check.ok) return setError(check.error);
    setBusy(true);
    const { sessionId: _none, ...input } = check.value as TaskInput;
    const res = await untilClosed(save(input));
    if (!res) return;
    if (res.ok) return done();
    fail(res.error, false);
  };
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
          void submit((input) => (task ? actions.updateTask(task.id, input) : actions.createTask({ ...input, sessionId: null })));
        }}
      >
        <label className="dfield">
          <span className="dfieldname">タスク名</span>
          <input ref={inputRef} className="dinput" type="text" autoComplete="off" maxLength={TASK_TITLE_MAX} value={v.title} disabled={busy} onChange={(e) => set({ title: e.target.value })} />
        </label>
        <fieldset className="dkinds">
          <legend className="dfieldname">種別</legend>
          <div className="fnext">
            {TASK_KINDS.map((k) => (
              <label key={k} className="fchip">
                <input type="radio" name="task-kind" checked={v.kind === k} disabled={busy || kindFixed} onChange={() => set({ kind: k })} />
                {TASK_KIND_LOOK[k].label}（{TASK_KIND_LOOK[k].sessionLabel}）
              </label>
            ))}
          </div>
          {kindFixed ? <p className="dnote">セッションが始まっているので、種別は変えられません。</p> : null}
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
        <div className="dfoot">
          <button type="button" className="dbtn" disabled={busy} onClick={() => (task ? nav.go({ kind: 'deleteTask', taskId: task.id }) : nav.close())}>
            {task ? '削除…' : 'キャンセル'}
          </button>
          {task && action ? (
            <button type="button" className="dbtn" disabled={busy} title="いまの内容を保存してから始めます" onClick={() => void submit((input) => actions.runTask(task.id, input), () => {})}>
              {action.label}
            </button>
          ) : null}
          <button type="submit" className="dbtn primary" disabled={busy}>
            {busy ? '保存しています…' : task ? '保存する' : '追加する'}
          </button>
        </div>
      </form>
    </>
  );
}

function DeleteTask({ nav, task }: { nav: Nav; task: Task }) {
  const { actions } = useApp();
  const [error, setError] = useState('');
  return (
    <>
      <DialogHeader title="タスクを削除" onClose={nav.close} titleId={TITLE_ID} />
      <p className="dlead">タスク「{task.title}」を削除します。この操作は元に戻せません。Claude Desktop のセッションは残ります。</p>
      <ErrorLine error={error} />
      <ConfirmFooter backLabel="キャンセル" onBack={nav.close} onOk={() => actions.deleteTask(task.id)} onError={setError} onDone={nav.close} />
    </>
  );
}
