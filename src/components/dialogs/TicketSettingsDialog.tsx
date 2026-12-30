import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/app/AppContext';
import { Modal, useUntilClosed } from '@/components/dialogs/Modal';
import { DialogHeader, ErrorLine, useFieldForm } from '@/components/dialogs/parts';
import type { TicketConnectionInput, TicketProbe } from '@/domain/ticket';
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

function Settings({ close }: { close: () => void }) {
  const { actions } = useApp();
  const [saved, setSaved] = useState<TicketConnectionState | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    actions.getTicketConnection().then(
      (s) => live && setSaved(s),
      (e: unknown) => live && setError(e instanceof Error ? e.message : '設定を読み込めませんでした'),
    );
    return () => {
      live = false;
    };
  }, [actions]);
  return (
    <>
      <DialogHeader title="Jira 連携の設定" onClose={close} titleId={TITLE_ID} />
      <ErrorLine error={error} />
      {saved ? <SettingsForm saved={saved} close={close} /> : error ? null : <p className="dnote">読み込んでいます…</p>}
    </>
  );
}

function SettingsForm({ saved, close }: { saved: TicketConnectionState; close: () => void }) {
  const { actions } = useApp();
  const untilClosed = useUntilClosed();
  const { inputRef, error, setError, busy, setBusy, fail } = useFieldForm();
  const c = saved.connection;
  const [v, setV] = useState<TicketConnectionInput>({ siteUrl: c?.siteUrl ?? '', spaceKey: c?.spaceKey ?? '', accountEmail: c?.accountEmail ?? '' });
  const [probe, setProbe] = useState<TicketProbe | null>(null);
  const [issueTypeId, setIssueTypeId] = useState(c?.issueTypeId ?? '');
  /** 入力を変えたら、もう一度確かめる */
  const set = (change: Partial<TicketConnectionInput>) => {
    setV((now) => ({ ...now, ...change }));
    setProbe(null);
    setError('');
  };
  const moves = !!c && !!probe && (c.cloudId !== probe.cloudId || c.spaceId !== probe.spaceId || c.accountId !== probe.accountId);

  const submit = async () => {
    setBusy(true);
    setError('');
    if (!probe) {
      const res = await untilClosed(actions.testTicketConnection(v));
      if (!res) return;
      if (!res.ok) return fail(res.error, false);
      setBusy(false);
      setProbe(res.probe);
      const types = res.probe.issueTypes;
      if (!types.some((t) => t.id === issueTypeId)) setIssueTypeId((types.find((t) => /^(タスク|Task)$/i.test(t.name)) ?? types[0])?.id ?? '');
      return;
    }
    const res = await untilClosed(actions.saveTicketConnection({ ...v, issueTypeId }));
    if (!res) return;
    if (res.ok) return close();
    fail(res.error, false);
  };
  const field = (label: string, key: keyof TicketConnectionInput, placeholder: string, type = 'text') => (
    <label className="dfield">
      <span className="dfieldname">{label}</span>
      <input
        ref={key === 'siteUrl' ? inputRef : undefined}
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
      {saved.tokenSet ? (
        <p className="dnote">API トークン：設定済み（.env の JIRA_API_TOKEN）</p>
      ) : (
        <p className="dnote">
          API トークンがありません。
          <a className="pdurl" href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noopener noreferrer">
            Atlassian のページ
          </a>
          で「スコープ付き」のトークン（read:jira-work・write:jira-work・read:jira-user）を作り、このアプリのフォルダの .env に JIRA_API_TOKEN= として書いてください。画面には入れません。
        </p>
      )}
      {field('サイトの URL', 'siteUrl', 'https://example.atlassian.net', 'url')}
      {field('スペースのキー（チケット番号「ABC-1」の ABC）', 'spaceKey', 'ABC')}
      {field('Jira にログインするメールアドレス', 'accountEmail', 'you@example.com', 'email')}
      {probe ? (
        <>
          <p className="dnote">
            接続できました。アカウント：{probe.accountName || probe.accountId}／スペース：{probe.spaceName}（{probe.spaceKey}）／開始日の項目：{probe.startDateFieldId ? 'あり' : 'なし（期限だけを使います）'}
          </p>
          <label className="dfield">
            <span className="dfieldname">タスクを Jira に移すときのチケットの種類</span>
            <select className="dinput" value={issueTypeId} disabled={busy} onChange={(e) => setIssueTypeId(e.target.value)}>
              {probe.issueTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : null}
      {moves ? <p className="dnote">接続先が変わります。いまのチケットの紐付けと、その担当の Claude（部署に入れていないもの）は、このアプリから外れます。Jira のチケットは変わりません。</p> : null}
      <ErrorLine error={error} />
      <div className="dfoot">
        <button type="button" className="dbtn" disabled={busy} onClick={close}>
          キャンセル
        </button>
        <button type="submit" className="dbtn primary" disabled={busy || !saved.tokenSet}>
          {busy ? '確かめています…' : probe ? '保存する' : '接続を確認'}
        </button>
      </div>
    </form>
  );
}
