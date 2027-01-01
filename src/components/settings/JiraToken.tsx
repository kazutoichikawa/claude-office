import { useState } from 'react';
import { useApp } from '@/app/AppContext';
import { useUntilClosed } from '@/components/dialogs/Modal';
import { ConfirmFooter, ErrorLine } from '@/components/dialogs/parts';
import { validateToken, type TokenSource } from '@/domain/ticket';

interface Props {
  source: TokenSource | null;
  /** Keychain を読めなかったわけ */
  problem: string | null;
  /** 登録・削除のあと */
  changed: () => void;
}

/** Jira の API トークンの登録・変更・削除。登録したものは画面に出せない（サーバーが返さない） */
export function JiraToken({ source, problem, changed }: Props) {
  const { actions } = useApp();
  const untilClosed = useUntilClosed();
  const [view, setView] = useState<'state' | 'change' | 'remove'>('state');
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = (next: typeof view) => {
    setView(next);
    setToken('');
    setError('');
  };
  const done = () => {
    go('state');
    changed();
  };

  const submit = async () => {
    const check = validateToken(token);
    if (!check.ok) return setError(check.error);
    setBusy(true);
    setError('');
    const res = await untilClosed(actions.saveTicketToken(check.value));
    if (!res) return;
    setBusy(false);
    if (res.ok) return done();
    setError(res.error);
  };

  if (view === 'remove')
    return (
      <div className="dform">
        <p className="dlead">API トークンを Keychain から削除します。Atlassian のトークンは無効にならないので、要らなければ Atlassian のページでも取り消してください。</p>
        <ErrorLine error={error} />
        <ConfirmFooter backLabel="キャンセル" onBack={() => go('state')} onOk={() => actions.deleteTicketToken()} onError={setError} onDone={done} />
      </div>
    );
  if (source === 'keychain' && view === 'state')
    return (
      <div className="tktoken">
        <span>
          API トークン：<b>登録済み</b>（Keychain）
        </span>
        <button type="button" className="dbtn" aria-label="API トークンを変更" onClick={() => go('change')}>
          変更
        </button>
        <button type="button" className="dbtn" aria-label="API トークンを削除" onClick={() => go('remove')}>
          削除…
        </button>
      </div>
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
      {source === 'env' ? <p className="dnote">いまは .env の JIRA_API_TOKEN を使っています。ここで登録すると Keychain のものを使うので、登録したあと .env のその行を消してください。</p> : null}
      {problem ? <p className="dnote">{problem}</p> : null}
      <label className="dfield">
        <span className="dfieldname">Jira の API トークン</span>
        <input
          className="dinput"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={token}
          disabled={busy}
          onChange={(e) => {
            setToken(e.target.value);
            setError('');
          }}
        />
      </label>
      <p className="dnote">
        <a className="pdurl" href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noopener noreferrer">
          Atlassian のページ
        </a>
        で「スコープ付き」のトークン（read:jira-work・write:jira-work・read:jira-user）を作り、ここに貼ってください。この Mac の Keychain に保存します。
      </p>
      <ErrorLine error={error} />
      <div className="dfoot">
        {view === 'change' ? (
          <button type="button" className="dbtn" disabled={busy} onClick={() => go('state')}>
            キャンセル
          </button>
        ) : null}
        <button type="submit" className="dbtn primary" disabled={busy || !token.trim()}>
          {busy ? '保存しています…' : 'Keychain に保存'}
        </button>
      </div>
    </form>
  );
}
