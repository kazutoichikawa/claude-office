import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useApp } from '@/app/AppContext';
import { Modal, useUntilClosed } from '@/components/dialogs/Modal';
import { ConfirmFooter, DialogHeader, ErrorLine, useFieldForm, useFocusOnMount } from '@/components/dialogs/parts';
import { TASK_STATUS_LOOK } from '@/domain/taskPlan';
import { TICKET_STAGES, type TicketConnection, type TicketConnectionInput, type TicketMapping, type TicketProbe, type TicketStage } from '@/domain/ticket';
import type { TicketConnectionState } from '@/services/dataSource';

const TITLE_ID = 'tksetdlg-title';

/** Jira 連携の設定のモーダル */
export function TicketSettingsDialog() {
  const { state, dispatch } = useApp();
  const open = state.dialog?.kind === 'ticketSettings';
  const close = useCallback(() => dispatch({ type: 'dialog/close' }), [dispatch]);
  const returnFocus = useCallback(() => document.querySelector<HTMLElement>('.tkset'), []);
  return (
    <Modal open={open} labelledBy={TITLE_ID} className="dlg pdlg" onClose={close} returnFocus={returnFocus}>
      {open ? <Settings close={close} /> : null}
    </Modal>
  );
}

/** 出している画面：一覧 / スペースの追加・変更（id が無ければ追加）/ 外す前の確認 */
type View = { kind: 'list' } | { kind: 'form'; id?: string } | { kind: 'remove'; id: string };

function Settings({ close }: { close: () => void }) {
  const { actions } = useApp();
  const [saved, setSaved] = useState<TicketConnectionState | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<View>({ kind: 'list' });
  /** 開いたときと、保存・削除のあとに読み直す */
  const [round, setRound] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: round が変わったら読み直す
  useEffect(() => {
    let live = true;
    actions.getTicketConnections().then(
      (s) => live && setSaved(s),
      (e: unknown) => live && setError(e instanceof Error ? e.message : '設定を読み込めませんでした'),
    );
    return () => {
      live = false;
    };
  }, [actions, round]);
  const toList = () => {
    setView({ kind: 'list' });
    setError('');
  };
  const reload = () => {
    toList();
    setSaved(null);
    setRound((n) => n + 1);
  };

  const list = saved?.connections ?? [];
  const target = view.kind === 'list' ? undefined : list.find((c) => c.id === view.id);
  let body: ReactNode = null;
  if (!saved) body = error ? null : <p className="dnote">読み込んでいます…</p>;
  else if (!list.length) body = <SettingsForm saved={saved} connection={null} back={null} cancel={close} done={reload} />;
  else if (view.kind === 'form') body = <SettingsForm key={view.id ?? 'new'} saved={saved} connection={target ?? null} back={toList} cancel={toList} done={reload} />;
  else if (view.kind === 'remove' && target)
    body = (
      <>
        <p className="dlead">スペース「{target.spaceKey}」の連携を外します。Jira のチケットは変わりません。</p>
        <p className="dnote">このアプリの一覧と工場から、このスペースのチケットが消えます。担当の Claude（部署に入れていないもの）も、このアプリから外れます。もう一度追加しても、担当の紐付けは戻りません。</p>
        <ConfirmFooter backLabel="← 戻る" okLabel="連携を外す" busyLabel="外しています…" onBack={toList} onOk={() => actions.deleteTicketConnection(target.id)} onError={setError} onDone={reload} />
      </>
    );
  else body = <SpaceList list={list} go={setView} close={close} />;
  return (
    <>
      <DialogHeader title="Jira 連携の設定" onClose={close} titleId={TITLE_ID} />
      {body}
      <ErrorLine error={error} />
    </>
  );
}

/** 連携しているスペースの一覧 */
function SpaceList({ list, go, close }: { list: TicketConnection[]; go: (view: View) => void; close: () => void }) {
  const addRef = useFocusOnMount<HTMLButtonElement>();
  return (
    <>
      <p className="dnote">ここにあるスペースの、自分が担当のチケットを「タスク」にまとめて出します。</p>
      <ul className="tkspaces">
        {list.map((c) => (
          <li key={c.id}>
            <span className="tkspname">
              <b>{c.spaceKey}</b>
              <small className="tkspsite">{new URL(c.siteUrl).hostname}</small>
            </span>
            <button type="button" className="dbtn" aria-label={`${c.spaceKey} の設定`} onClick={() => go({ kind: 'form', id: c.id })}>
              設定
            </button>
            <button type="button" className="dbtn" aria-label={`${c.spaceKey} の連携を外す`} onClick={() => go({ kind: 'remove', id: c.id })}>
              外す…
            </button>
          </li>
        ))}
      </ul>
      <div className="dfoot">
        <button type="button" className="dbtn" onClick={close}>
          閉じる
        </button>
        <button ref={addRef} type="button" className="dbtn primary" onClick={() => go({ kind: 'form' })}>
          ＋ スペースを追加
        </button>
      </div>
    </>
  );
}

const samePlace = (c: TicketConnection, p: TicketProbe) => c.cloudId === p.cloudId && c.spaceId === p.spaceId && c.accountId === p.accountId;

/** はじめに出す対応。同じ接続先なら保存したもの、違えば自動で見つけたもの */
function firstMapping(c: TicketConnection | null, p: TicketProbe): TicketMapping {
  const kept = c && samePlace(c, p) ? c : null;
  const type = p.issueTypes.find((t) => t.id === kept?.issueTypeId) ?? p.issueTypes.find((t) => /^(タスク|Task)$/i.test(t.name)) ?? p.issueTypes[0];
  const startKept = kept && (kept.startDateFieldId === null || p.dateFields.some((f) => f.id === kept.startDateFieldId));
  return { issueTypeId: type?.id ?? '', startDateFieldId: startKept ? kept.startDateFieldId : p.startDateFieldId, statusMap: kept?.statusMap ?? {} };
}

interface FormProps {
  saved: TicketConnectionState;
  /** 変えるスペース。追加なら null */
  connection: TicketConnection | null;
  /** 一覧へ戻る。はじめての設定では null */
  back: (() => void) | null;
  cancel: () => void;
  done: () => void;
}

/** 1つのスペースの接続先と対応 */
function SettingsForm({ saved, connection: c, back, cancel, done }: FormProps) {
  const { actions } = useApp();
  const untilClosed = useUntilClosed();
  const { inputRef, error, setError, busy, setBusy, fail } = useFieldForm();
  // 追加のときも、サイトとメールアドレスは同じことが多いので、はじめのスペースのものを入れておく
  const from = c ?? saved.connections[0];
  const [v, setV] = useState<TicketConnectionInput>({ siteUrl: from?.siteUrl ?? '', spaceKey: c?.spaceKey ?? '', accountEmail: from?.accountEmail ?? '' });
  const [probe, setProbe] = useState<TicketProbe | null>(null);
  const [mapping, setMapping] = useState<TicketMapping | null>(null);
  /** 接続先の欄を開いているか。つながっているあいだは、対応だけを見せる */
  const [placeOpen, setPlaceOpen] = useState(!c || !saved.tokenSet);
  /** 入力を変えたら、もう一度確かめる */
  const set = (change: Partial<TicketConnectionInput>) => {
    setV((now) => ({ ...now, ...change }));
    setProbe(null);
    setError('');
  };
  const moves = !!c && !!probe && !samePlace(c, probe);

  const connect = async () => {
    setBusy(true);
    setError('');
    const res = await untilClosed(actions.testTicketConnection(v));
    if (!res) return;
    if (!res.ok) {
      setPlaceOpen(true);
      return fail(res.error, false);
    }
    setBusy(false);
    setProbe(res.probe);
    setMapping(firstMapping(c, res.probe));
  };
  // 設定済みなら、開いたらすぐ対応を変えられるように、保存してある接続先で読み込む
  // biome-ignore lint/correctness/useExhaustiveDependencies: 開いたときに1回だけ
  useEffect(() => {
    if (c && saved.tokenSet) void connect();
  }, []);

  const submit = async () => {
    if (!probe || !mapping) return connect();
    setBusy(true);
    setError('');
    const res = await untilClosed(actions.saveTicketConnection({ ...v, ...mapping }, c?.id));
    if (!res) return;
    if (res.ok) return done();
    fail(res.error, false);
  };
  const field = (label: string, key: keyof TicketConnectionInput, placeholder: string, type = 'text') => (
    <label className="dfield">
      <span className="dfieldname">{label}</span>
      <input
        ref={key === (from ? 'spaceKey' : 'siteUrl') ? inputRef : undefined}
        className="dinput"
        type={type}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={v[key]}
        disabled={busy}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </label>
  );
  return (
    <form
      className="dform"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {saved.tokenSet ? null : (
        <p className="dnote">
          API トークンがありません。
          <a className="pdurl" href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noopener noreferrer">
            Atlassian のページ
          </a>
          で「スコープ付き」のトークン（read:jira-work・write:jira-work・read:jira-user）を作り、このアプリのフォルダの .env に JIRA_API_TOKEN= として書いてください。画面には入れません。
        </p>
      )}
      <details className="tkplace" open={placeOpen} onToggle={(e) => setPlaceOpen(e.currentTarget.open)}>
        <summary>接続先{probe ? `：${probe.spaceName}（${probe.spaceKey}）／${probe.accountName || probe.accountId}` : c ? `：${v.spaceKey}` : ''}</summary>
        <div className="dform">
          {field('サイトの URL', 'siteUrl', 'https://example.atlassian.net', 'url')}
          {field('スペースのキー（チケット番号「ABC-1」の ABC）', 'spaceKey', 'ABC')}
          {field('Jira にログインするメールアドレス', 'accountEmail', 'you@example.com', 'email')}
        </div>
      </details>
      {busy && !probe ? <p className="dnote">Jira のステータスと項目を読み込んでいます…</p> : null}
      {probe && mapping ? (
        <MappingFields probe={probe} value={mapping} busy={busy} onChange={setMapping} />
      ) : null}
      {moves ? <p className="dnote">接続先が変わります。いまのチケットの紐付けと、その担当の Claude（部署に入れていないもの）は、このアプリから外れます。Jira のチケットは変わりません。</p> : null}
      <ErrorLine error={error} />
      <div className="dfoot">
        <button type="button" className="dbtn" disabled={busy} onClick={cancel}>
          {back ? '← 戻る' : 'キャンセル'}
        </button>
        <button type="submit" className="dbtn primary" disabled={busy || !saved.tokenSet}>
          {busy ? '確かめています…' : probe ? '保存する' : '接続を確認'}
        </button>
      </div>
    </form>
  );
}

/** Jira のステータス・項目と、このアプリの対応 */
function MappingFields({ probe, value, busy, onChange }: { probe: TicketProbe; value: TicketMapping; busy: boolean; onChange: (next: TicketMapping) => void }) {
  const names = probe.dateFields.map((f) => f.name);
  return (
    <>
      <fieldset className="tkmap">
        <legend className="dfieldname">Jira のステータスと、工場の持ち場</legend>
        {probe.statuses.map((s) => {
          const stage = s.auto === 'done' ? s.auto : (value.statusMap[s.id] ?? s.auto);
          return (
            <label key={s.id} className="tkmaprow" style={{ '--sc': TASK_STATUS_LOOK[stage].color } as CSSProperties}>
              <i className="tkdot" />
              <span>{s.name}</span>
              <select
                className="dinput"
                value={stage}
                disabled={busy || s.auto === 'done'}
                title={s.auto === 'done' ? 'Jira で完了に分類されるステータスは変えられません' : undefined}
                onChange={(e) => onChange({ ...value, statusMap: { ...value.statusMap, [s.id]: e.target.value as TicketStage } })}
              >
                {(s.auto === 'done' ? (['done'] as const) : TICKET_STAGES).map((k) => (
                  <option key={k} value={k}>
                    {TASK_STATUS_LOOK[k].label}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </fieldset>
      <label className="dfield">
        <span className="dfieldname">開始日に使う Jira の項目</span>
        <select className="dinput" value={value.startDateFieldId ?? ''} disabled={busy} onChange={(e) => onChange({ ...value, startDateFieldId: e.target.value || null })}>
          <option value="">使わない（期限だけ）</option>
          {probe.dateFields.map((f) => (
            <option key={f.id} value={f.id}>
              {/* 同じ名前の項目が、いくつもあることがある */}
              {names.filter((n) => n === f.name).length > 1 ? `${f.name}（${f.id}）` : f.name}
            </option>
          ))}
        </select>
      </label>
      <label className="dfield">
        <span className="dfieldname">タスクを Jira に移すときのチケットの種類</span>
        <select className="dinput" value={value.issueTypeId} disabled={busy} onChange={(e) => onChange({ ...value, issueTypeId: e.target.value })}>
          {probe.issueTypes.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
