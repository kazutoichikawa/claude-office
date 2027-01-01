import { useEffect, useState } from 'react';
import { useApp } from '@/app/AppContext';
import { useUntilClosed } from '@/components/dialogs/Modal';
import { DialogHeader, ErrorLine, useFocusOnMount, type Nav } from '@/components/dialogs/parts';
import type { TicketParentOption, TicketType } from '@/domain/ticket';
import type { Task } from '@/domain/types';

const messageOf = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** タスクを Jira に移す前に、スペース・種類・親を選ぶ。エピックは親なし、タスクの親（エピック）は任意、サブタスクの親（タスク）は必須 */
export function TaskToTicket({ nav, task, titleId }: { nav: Nav; task: Task; titleId: string }) {
  const { state, actions } = useApp();
  const spaces = state.ticketSync?.spaces ?? [];
  const [picked, setPicked] = useState('');
  /** 移す先。選ぶ前と、選んだものが外されたときは、はじめのスペース */
  const space = spaces.find((s) => s.id === picked) ?? spaces[0];
  const spaceId = space?.id;
  const [types, setTypes] = useState<TicketType[] | null>(null);
  const [typeId, setTypeId] = useState('');
  const [parent, setParent] = useState<TicketParentOption | null>(null);
  const untilClosed = useUntilClosed();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const backRef = useFocusOnMount<HTMLButtonElement>();

  // 種類はスペースごとに違うので、選び直すたびに読む
  useEffect(() => {
    setTypes(null);
    setTypeId('');
    setParent(null);
    setError('');
    if (!spaceId) return;
    let live = true;
    actions.getTicketTypes(spaceId).then(
      (r) => {
        if (!live) return;
        setTypes(r.types);
        setTypeId((r.types.find((t) => t.id === r.firstId) ?? r.types[0])?.id ?? '');
      },
      (e: unknown) => live && setError(messageOf(e, 'チケットの種類を読み込めませんでした')),
    );
    return () => {
      live = false;
    };
  }, [actions, spaceId]);

  const type = types?.find((t) => t.id === typeId);
  const needsParent = type?.level === 'subtask' && !parent;
  const move = async () => {
    if (!space || !type || needsParent) return;
    setBusy(true);
    setError('');
    const res = await untilClosed(actions.moveTaskToTicket(task.id, space.id, { issueTypeId: type.id, ...(parent ? { parentId: parent.id } : {}) }));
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
      <div className="dform">
        <label className="dfield">
          <span className="dfieldname">スペース</span>
          <select className="dinput" value={spaceId ?? ''} disabled={busy || !spaces.length} onChange={(e) => setPicked(e.target.value)}>
            {spaces.length ? null : <option value="">Jira との連携がまだ設定されていません</option>}
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {s.key}（{new URL(s.siteUrl).hostname}）
              </option>
            ))}
          </select>
        </label>
        <label className="dfield">
          <span className="dfieldname">種類</span>
          <select
            className="dinput"
            value={typeId}
            disabled={busy || !types?.length}
            onChange={(e) => {
              setTypeId(e.target.value);
              setParent(null);
              setError('');
            }}
          >
            {types?.length ? null : <option value="">{types ? '作れる種類がありません' : error || !space ? '—' : '読み込んでいます…'}</option>}
            {types?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        {spaceId && type && type.level !== 'epic' ? <ParentField key={`${spaceId}:${type.id}`} connectionId={spaceId} type={type} value={parent} busy={busy} onChange={setParent} /> : null}
      </div>
      <ErrorLine error={error} />
      <div className="dfoot">
        <button ref={backRef} type="button" className="dbtn" disabled={busy} onClick={() => nav.go({ kind: 'taskForm', taskId: task.id })}>
          ← 戻る
        </button>
        <button type="button" className="dbtn primary" disabled={busy || !type || needsParent} title={needsParent ? '親のタスクを選んでください' : undefined} onClick={() => void move()}>
          {busy ? '移しています…' : space ? `Jira の ${space.key} に移す` : 'Jira に移す'}
        </button>
      </div>
    </>
  );
}

interface ParentProps {
  connectionId: string;
  type: TicketType;
  value: TicketParentOption | null;
  busy: boolean;
  onChange: (parent: TicketParentOption | null) => void;
}

/** 親のチケットを探して選ぶ。自分の担当でないものも出す */
function ParentField({ connectionId, type, value, busy, onChange }: ParentProps) {
  const { actions } = useApp();
  const [text, setText] = useState('');
  const [list, setList] = useState<TicketParentOption[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setList(null);
    setError('');
    // 打っているあいだは、問い合わせない
    const wait = setTimeout(
      () =>
        actions.getTicketParents(connectionId, type.id, text).then(
          (r) => live && setList(r),
          (e: unknown) => live && setError(messageOf(e, '親のチケットを読み込めませんでした')),
        ),
      text ? 300 : 0,
    );
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [actions, connectionId, type.id, text]);

  const what = type.level === 'subtask' ? 'タスク' : 'エピック';
  return (
    <fieldset className="tkchoose">
      <legend className="dfieldname">
        親の{what}（{type.level === 'subtask' ? '必須' : '選ばなくてもかまいません'}）
      </legend>
      {value ? (
        <div className="tkchosen">
          <b>{value.key}</b>
          <span className="tkoptname">{value.title}</span>
          <button type="button" className="dbtn" disabled={busy} onClick={() => onChange(null)}>
            選び直す
          </button>
        </div>
      ) : (
        <>
          <input className="dinput" type="search" autoComplete="off" aria-label={`親の${what}を探す`} placeholder="件名の言葉か、番号で探す" value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />
          {list || error ? null : <p className="dnote">読み込んでいます…</p>}
          {list && !list.length ? <p className="dnote">{text.trim() ? `当てはまる${what}がありません。` : `このスペースに、完了していない${what}がありません。`}</p> : null}
          {list?.length ? (
            <div className="tkoptions">
              {list.map((p) => (
                <button key={p.id} type="button" className="dbtn" disabled={busy} onClick={() => onChange(p)}>
                  <b>{p.key}</b>
                  <span className="tkoptname">{p.title}</span>
                  <small>{p.statusName}</small>
                </button>
              ))}
            </div>
          ) : null}
          <ErrorLine error={error} />
        </>
      )}
    </fieldset>
  );
}
