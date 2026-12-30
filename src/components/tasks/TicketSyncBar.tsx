import { useState } from 'react';
import { useApp } from '@/app/AppContext';

const clock = (at: number) => new Date(at).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });

/** Jira の取得の様子（最後の時刻・失敗のわけ）と、いますぐ更新・設定のボタン */
export function TicketSyncBar() {
  const { state, dispatch, actions } = useApp();
  const [busy, setBusy] = useState(false);
  const sync = state.ticketSync;
  if (!sync) return null;
  const linked = sync.spaces.length > 0;
  const refresh = async () => {
    setBusy(true);
    const res = await actions.syncTickets();
    setBusy(false);
    if (!res.ok) actions.toast(res.error);
  };
  return (
    <div className={sync.error ? 'tksync bad' : 'tksync'}>
      {linked ? (
        <span className="tksynct" title={sync.error ?? '15分ごとに取得します'}>
          {sync.error ? `Jira：${sync.error}` : sync.syncedAt ? `Jira ${clock(sync.syncedAt)} 取得` : 'Jira を取得しています…'}
        </span>
      ) : null}
      <div className="tkseg">
        {linked ? (
          <button type="button" disabled={busy} onClick={() => void refresh()}>
            {busy ? '更新中…' : '今すぐ更新'}
          </button>
        ) : null}
        <button type="button" className="tkset" aria-haspopup="dialog" aria-label="Jira 連携の設定" title="Jira 連携の設定" onClick={() => dispatch({ type: 'dialog/open', dialog: { kind: 'ticketSettings' } })}>
          <i>⚙</i>
          {linked ? null : 'Jira 連携'}
        </button>
      </div>
    </div>
  );
}
