import { useState } from 'react';
import { useApp } from '@/app/AppContext';

const clock = (at: number) => new Date(at).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });

/** Jira の取得の様子（最後の時刻・失敗のわけ）と、いますぐ更新のボタン。連携は設定ページで行い、まだなら何も出さない */
export function TicketSyncBar() {
  const { state, actions } = useApp();
  const [busy, setBusy] = useState(false);
  const sync = state.ticketSync;
  if (!sync?.spaces.length) return null;
  const refresh = async () => {
    setBusy(true);
    const res = await actions.syncTickets();
    setBusy(false);
    if (!res.ok) actions.toast(res.error);
  };
  return (
    <div className={sync.error ? 'tksync bad' : 'tksync'}>
      <span className="tksynct" title={sync.error ?? '15分ごとに取得します'}>
        {sync.error ? `Jira：${sync.error}` : sync.syncedAt ? `Jira ${clock(sync.syncedAt)} 取得` : 'Jira を取得しています…'}
      </span>
      <div className="tkseg">
        <button type="button" disabled={busy} onClick={() => void refresh()}>
          {busy ? '更新中…' : '今すぐ更新'}
        </button>
      </div>
    </div>
  );
}
