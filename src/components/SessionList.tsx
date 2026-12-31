import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { useApp, useWorld } from '@/app/AppContext';
import { useSeatOrder } from '@/app/useOfficeScene';
import { KindIcon, kindLabel } from '@/components/KindIcon';
import { useSessionSwitch } from '@/components/useSessionSwitch';
import { LOBBY_ID, type ZoneLayout } from '@/game/world/officeLayout';
import { agentStateOf, sessionKindOf, sessionOpenUrl, STATE_LOOK } from '@/domain/sessionState';
import type { Session } from '@/domain/types';

/** これより人の多い部署は、途中で次の列に続けてよい */
const LONG = 8;

/**
 * フロアの下の枠（ListPanel）の「オフィス」のタブ。連携セッション（Claude Desktop で開けるもの）の一覧。部署ごとに（中は席の順）、最後に未配属を並べる。
 * 新聞のように、上から下へ、列の終わりで次の列の上へ流す。キーで選ぶときに、行き先がいつも「1つ下」になるように。列の数は幅で決まる（.slcols）。
 * control + ] / [ でも選んで開ける（useSessionSwitch）
 */
export function SessionList() {
  const { state, actions } = useApp();
  const { sessions, unread, selectedAgentId: selected } = state;
  const { zones } = useWorld();
  const { byZone } = useSeatOrder();
  const listRef = useRef<HTMLDivElement>(null);

  const items = useMemo(() => {
    const byId = new Map(sessions.map((s) => [s.id, s]));
    const places = [...zones.map((z) => z.dept), { id: LOBBY_ID, name: '未配属' }];
    return places.flatMap((dept) =>
      (byZone[dept.id] ?? []).flatMap((a) => {
        const session = a.sessionId ? byId.get(a.sessionId) : undefined;
        return session && sessionOpenUrl(session) ? [{ agentId: a.id, session, dept }] : [];
      }),
    );
  }, [sessions, zones, byZone]);

  useSessionSwitch(items, state.view === 'sessions');

  // 選んでいる行が一覧からはみ出していたら見えるところへ
  useEffect(() => {
    if (selected) listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  /** 1行に収めるため、状態の分かるものだけ出す。種類はアイコンで出す（カーソルを乗せると名前も出る） */
  const stateOf = (s: Session) => (s.claudeCodeConnected ? STATE_LOOK[agentStateOf(s)].label : '');
  const hint = (s: Session) => `「${s.title}」を Claude Desktop で開く${kindLabel(sessionKindOf(s)) ? `（${kindLabel(sessionKindOf(s))}）` : ''}`;

  const row = ({ agentId, session }: (typeof items)[number]) => (
    <li key={agentId}>
      <button
        type="button"
        className="slitem"
        aria-current={selected === agentId ? 'true' : undefined}
        title={hint(session)}
        onClick={() => actions.openSession(session)}
      >
        <KindIcon kind={sessionKindOf(session)} color={session.color} />
        <span className="slname">{session.title}</span>
        {unread[session.id] ? <i className="slnew" role="img" aria-label="未読の返答があります" title="未読の返答があります" /> : null}
        {stateOf(session) ? <span className="slsub">{stateOf(session)}</span> : null}
      </button>
    </li>
  );
  const section = (id: string, title: string, zone?: ZoneLayout) => {
    const list = items.filter((i) => i.dept.id === id);
    return (
      <section key={id} className={list.length > LONG ? 'slsec long' : 'slsec'} aria-label={title} style={zone ? ({ '--zc': zone.dept.color } as CSSProperties) : undefined}>
        <h2 className="slhead">
          {zone ? <i className="zcode">{zone.code}</i> : null}
          {title}
          <span>{list.length}</span>
        </h2>
        {list.length ? <ul>{list.map(row)}</ul> : null}
      </section>
    );
  };

  return (
    <div ref={listRef} className="slcols">
      {zones.map((z) => section(z.dept.id, z.dept.name, z))}
      {items.some((i) => i.dept.id === LOBBY_ID) ? section(LOBBY_ID, '未配属') : null}
    </div>
  );
}
