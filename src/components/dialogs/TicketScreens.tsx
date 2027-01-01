import { useEffect, useState, type CSSProperties } from 'react';
import { useApp } from '@/app/AppContext';
import type { Result } from '@/app/actions';
import { useUntilClosed } from '@/components/dialogs/Modal';
import { ConfirmFooter, DialogHeader, ErrorLine, useFieldForm, useFocusOnMount, type Nav } from '@/components/dialogs/parts';
import { TASK_KIND_LOOK, TASK_KINDS, TASK_STATUS_LOOK } from '@/domain/taskPlan';
import { canLinkUrl, isUnsent, taskAction } from '@/domain/taskWork';
import { TICKET_TITLE_MAX, validateTicketPatch, type TicketMove, type TicketPatch, type TicketSubtask } from '@/domain/ticket';
import type { Task } from '@/domain/types';

interface Props { nav: Nav; task: Task; titleId: string }

/** Jira のチケットの編集。変えた項目だけを Jira に送る */
export function TicketForm({ nav, task, titleId }: Props) {
  const { state, actions } = useApp();
  const untilClosed = useUntilClosed();
  const { inputRef, error, setError, busy, setBusy, fail } = useFieldForm();
  const [from] = useState(task);
  const [v, setV] = useState({ title: task.title, kind: task.kind, startDate: task.startDate, endDate: task.endDate });
  const set = (change: Partial<typeof v>) => {
    setV((now) => ({ ...now, ...change }));
    setError('');
  };
  const info = task.ticket;
  if (!info) return null;
  const session = state.sessions.find((s) => s.id === task.sessionId);
  const action = taskAction({ ...task, kind: v.kind }, session);
  const kindFixed = !!session && !isUnsent(session);
  const locked = busy || !info.loaded;

  const submit = async (save: (patch: TicketPatch) => Promise<Result>, done: () => void) => {
    const end = v.endDate ?? (info.hasStartDate ? v.startDate : null);
    // 開始日の項目が無いスペースでは、期限の1日だけにする
    const start = info.hasStartDate ? (v.startDate ?? end) : end;
    const check = validateTicketPatch({
      ...(v.title === from.title ? {} : { title: v.title }),
      ...(v.kind === from.kind ? {} : { kind: v.kind }),
      ...(v.startDate === from.startDate && v.endDate === from.endDate ? {} : { startDate: start, endDate: end }),
    });
    if (!check.ok) return setError(check.error);
    setBusy(true);
    const res = await untilClosed(save(check.value));
    if (!res) return;
    if (res.ok) return done();
    fail(res.error, false);
  };
  const dateField = (label: string, key: 'startDate' | 'endDate') => (
    <label className="dfield">
      <span className="dfieldname">{label}</span>
      <input className="dinput" type="date" min="2000-01-01" max="2099-12-31" value={v[key] ?? ''} disabled={locked} onChange={(e) => set({ [key]: e.target.value || null })} />
    </label>
  );

  return (
    <>
      <DialogHeader title={`${info.key} を編集`} onClose={nav.close} titleId={titleId} />
      <form
        className="dform"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit((patch) => (Object.keys(patch).length ? actions.updateTask(task.id, patch) : Promise.resolve({ ok: true })), nav.close);
        }}
      >
        {action ? (
          <div className="tkgo">
            <button type="button" className="dbtn primary" disabled={busy} title="いまの内容を保存してから開きます" onClick={() => void submit((patch) => actions.runTask(task.id, patch), () => {})}>
              {action.label}
            </button>
            <span>{session ? `担当：${session.title}` : `${TASK_KIND_LOOK[v.kind].sessionLabel} で始めます${task.status === 'todo' ? '（Jira も進行中にします）' : ''}`}</span>
          </div>
        ) : null}
        {info.loaded ? null : <p className="dnote">Jira から中身を取得できていないので、変えられません。</p>}
        <label className="dfield">
          <span className="dfieldname">件名</span>
          <input ref={inputRef} className="dinput" type="text" autoComplete="off" maxLength={TICKET_TITLE_MAX} value={v.title} disabled={locked} onChange={(e) => set({ title: e.target.value })} />
        </label>
        <fieldset className="dkinds">
          <legend className="dfieldname">セッションの種類</legend>
          <div className="fnext">
            {TASK_KINDS.map((k) => (
              <label key={k} className="fchip">
                <input type="radio" name="ticket-kind" checked={v.kind === k} disabled={locked || kindFixed} onChange={() => set({ kind: k })} />
                {TASK_KIND_LOOK[k].sessionLabel}
              </label>
            ))}
          </div>
          {kindFixed ? <p className="dnote">セッションが始まっているので、種類は変えられません。</p> : null}
        </fieldset>
        <div className="tkpair">
          {info.hasStartDate ? dateField('開始日', 'startDate') : null}
          {dateField('期限', 'endDate')}
        </div>
        <div className="tkgo">
          <button type="button" className="dbtn" disabled={locked} onClick={() => nav.go({ kind: 'moveTicket', taskId: task.id })}>
            ステータス：{info.statusName}…
          </button>
          <a className="pdurl" href={info.url} target="_blank" rel="noopener noreferrer">
            Jira で開く（説明文など）
          </a>
        </div>
        {canLinkUrl(task, session) ? (
          <button type="button" className="dbtn" disabled={busy} title="いまの内容を保存してから、URL を貼る画面に移ります" onClick={() => void submit((patch) => (Object.keys(patch).length ? actions.updateTask(task.id, patch) : Promise.resolve({ ok: true })), () => nav.go({ kind: 'taskUrl', taskId: task.id }))}>
            🔗 セッションの URL を登録…
          </button>
        ) : null}
        <ErrorLine error={error} />
        <div className="dfoot">
          <button type="button" className="dbtn" disabled={busy} onClick={() => nav.go({ kind: 'deleteTask', taskId: task.id })}>
            Jira から削除…
          </button>
          <button type="submit" className="dbtn primary" disabled={locked}>
            {busy ? '保存しています…' : '保存する'}
          </button>
        </div>
      </form>
    </>
  );
}

/** チケットの削除の確認。一緒に消えるサブタスクを Jira から読み、見せてからでないと消せない */
export function DeleteTicket({ nav, task, titleId }: Props) {
  const { actions } = useApp();
  const [subtasks, setSubtasks] = useState<TicketSubtask[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    actions.getTicketSubtasks(task.id).then(
      (list) => live && setSubtasks(list),
      (e: unknown) => live && setError(e instanceof Error ? e.message : 'サブタスクを読み込めませんでした'),
    );
    return () => {
      live = false;
    };
  }, [actions, task.id]);

  return (
    <>
      <DialogHeader title="Jira のチケットを削除" onClose={nav.close} titleId={titleId} />
      <p className="dlead">
        {task.ticket?.key}「{task.title}」を削除します。<b>このアプリだけでなく Jira からも消え、元に戻せません。</b>Claude Desktop のセッションは残ります。
      </p>
      {subtasks || error ? null : <p className="dnote">サブタスクを確かめています…</p>}
      {subtasks?.length ? (
        <div className="dnote">
          <b>次のサブタスク {subtasks.length}件も Jira から消えます</b>（ほかの人の担当や、完了したものも含みます）
          <ul className="tksubs">
            {subtasks.map((s) => (
              <li key={s.id}>
                {s.key}「{s.title}」<small>{s.statusName}</small>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <ErrorLine error={error} />
      <ConfirmFooter
        backLabel="キャンセル"
        okLabel={subtasks?.length ? 'サブタスクごと削除する' : undefined}
        okDisabled={!subtasks}
        onBack={nav.close}
        onOk={() => actions.deleteTask(task.id, subtasks?.map((s) => s.id))}
        onError={setError}
        onDone={nav.close}
      />
    </>
  );
}

/** Jira のステータスを選ぶ。選べるものは、チケットのいまのステータスで変わる */
export function TicketMoves({ nav, task, titleId }: Props) {
  const { actions } = useApp();
  const untilClosed = useUntilClosed();
  const [moves, setMoves] = useState<TicketMove[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    actions.getTicketMoves(task.id).then(
      (list) => live && setMoves(list),
      (e: unknown) => live && setError(e instanceof Error ? e.message : 'ステータスを読み込めませんでした'),
    );
    return () => {
      live = false;
    };
  }, [actions, task.id]);

  const pick = async (move: TicketMove) => {
    setBusy(true);
    setError('');
    const res = await untilClosed(actions.moveTicket(task.id, move));
    if (!res) return;
    if (res.ok) return nav.close();
    setBusy(false);
    setError(res.error);
  };
  return (
    <>
      <DialogHeader title={`${task.ticket?.key} のステータス`} onClose={nav.close} titleId={titleId} />
      <p className="dlead">
        「{task.title}」は、いま「{task.ticket?.statusName}」です。Jira のステータスを変えます。完了にすると、このアプリの一覧から外れます。
      </p>
      {moves || error ? null : <p className="dnote">読み込んでいます…</p>}
      {moves && !moves.length ? <p className="dnote">いま選べるステータスはありません。</p> : null}
      <div className="tkmoves">
        {moves?.map((m) => (
          <button
            key={m.id}
            type="button"
            className="dbtn"
            style={{ '--sc': TASK_STATUS_LOOK[m.to].color } as CSSProperties}
            disabled={busy || m.needs.length > 0}
            onClick={() => void pick(m)}
          >
            <i className="tkdot" /> {m.toName}
            {m.needs.length ? <small>（Jira で「{m.needs.join('」「')}」を入れて変えてください）</small> : null}
          </button>
        ))}
      </div>
      <ErrorLine error={error} />
    </>
  );
}

/** タスクを Jira に移す前の確認 */
export function TaskToTicket({ nav, task, titleId }: Props) {
  const { state, actions } = useApp();
  const spaces = state.ticketSync?.spaces ?? [];
  const [picked, setPicked] = useState('');
  /** 移す先。選ぶ前と、選んだものが外されたときは、はじめのスペース */
  const space = spaces.find((s) => s.id === picked) ?? spaces[0];
  const untilClosed = useUntilClosed();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const backRef = useFocusOnMount<HTMLButtonElement>();
  const move = async () => {
    if (!space) return setError('Jira との連携がまだ設定されていません');
    setBusy(true);
    setError('');
    const res = await untilClosed(actions.moveTaskToTicket(task.id, space.id));
    if (!res) return;
    if (res.ok) return nav.close();
    setBusy(false);
    setError(res.error);
  };
  return (
    <>
      <DialogHeader title="Jira に移す" onClose={nav.close} titleId={titleId} />
      <p className="dlead">「{task.title}」を、自分が担当の Jira のチケットにします。スペースのほかの人にも見えるようになります。</p>
      <p className="dnote">手順・参照URL・会議・目安時間・期間は、チケットの説明文に入ります。{task.files.length ? `参照資料${task.files.length}件は、チケットに添付します（この Mac の写しは消えます）。` : ''}このアプリのタスクは消え、紐付けと担当の Claude だけが残ります。</p>
      {spaces.length > 1 ? (
        <label className="dfield">
          <span className="dfieldname">移す先のスペース</span>
          <select className="dinput" value={space?.id} disabled={busy} onChange={(e) => setPicked(e.target.value)}>
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {s.key}（{new URL(s.siteUrl).hostname}）
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <ErrorLine error={error} />
      <div className="dfoot">
        <button ref={backRef} type="button" className="dbtn" disabled={busy} onClick={() => nav.go({ kind: 'taskForm', taskId: task.id })}>
          ← 戻る
        </button>
        <button type="button" className="dbtn primary" disabled={busy} onClick={() => void move()}>
          {busy ? '移しています…' : space ? `Jira の ${space.key} に移す` : 'Jira に移す'}
        </button>
      </div>
    </>
  );
}
