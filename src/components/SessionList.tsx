import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { useApp, useWorld } from '@/app/AppContext';
import { useSeatOrder } from '@/app/useOfficeScene';
import { useSessionSwitch } from '@/components/useSessionSwitch';
import { LOBBY_ID, type ZoneLayout } from '@/game/world/officeLayout';
import { agentStateOf, sessionKindOf, sessionOpenUrl, STATE_LOOK, type SessionKind } from '@/domain/sessionState';
import { planRooms } from '@/domain/floorPlan';
import type { Session } from '@/domain/types';

const KIND_LABEL: Record<SessionKind, string> = { code: 'Code', chat: 'チャット', cowork: 'Cowork', scheduler: 'スケジュール', none: '' };

/**
 * フロアの下の枠（ListPanel）の「オフィス」のタブ。画面の幅に合わせた列数で並ぶ、連携セッション（Claude Desktop で開けるもの）の一覧。上に部署ごとの枠（幅は部屋と同じく人数で決まる。中は席の順）、いちばん下に未配属。
 * control + ] / [ でも選んで開ける（useSessionSwitch）
 */
export function SessionList() {
  const { state, actions } = useApp();
  const { sessions, unread, selectedAgentId: selected } = state;
  const { zones } = useWorld();
  // 枠の幅は部屋と同じく人数で決める。フロアは画面の高さでも段が変わるので、一覧の並びは別に決める（一覧の高さ→フロアの高さ→一覧の高さ、と回らないように）
  const plan = planRooms(zones.map((z) => sessions.filter((s) => s.departmentId === z.dept.id).length), state.floorCols);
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

  const sub = (s: Session) => (s.claudeCodeConnected ? STATE_LOOK[agentStateOf(s)].label : KIND_LABEL[sessionKindOf(s)]);

  const row = ({ agentId, session }: (typeof items)[number]) => (
    <li key={agentId}>
      <button
        type="button"
        className="slitem"
        aria-current={selected === agentId ? 'true' : undefined}
        title={`「${session.title}」を Claude Desktop で開く`}
        onClick={() => actions.openSession(session)}
      >
        <i className="slcolor" style={{ background: session.color }} />
        <span className="slname">{session.title}</span>
        {unread[session.id] ? <i className="slnew" role="img" aria-label="未読の返答があります" title="未読の返答があります" /> : null}
        <span className="slsub">{sub(session)}</span>
      </button>
    </li>
  );
  const section = (id: string, title: string, zone?: ZoneLayout, span = 1) => {
    const list = items.filter((i) => i.dept.id === id);
    return (
      <section key={id} className="slsec" aria-label={title} style={zone ? ({ '--zc': zone.dept.color, gridColumn: `span ${span}` } as CSSProperties) : undefined}>
        <h2 className="slhead">
          {zone ? <i className="zcode">{zone.code}</i> : null}
          {title}
          <span>{list.length}</span>
        </h2>
        {list.length ? <ul>{list.map(row)}</ul> : <p className="slempty">セッションはありません</p>}
      </section>
    );
  };

  return (
    <div ref={listRef}>
      <div className="sldepts" style={{ gridTemplateColumns: `repeat(${plan.cols}, minmax(0, 1fr))` }}>{zones.map((z, i) => section(z.dept.id, z.dept.name, z, plan.rooms[i].span))}</div>
      {section(LOBBY_ID, '未配属')}
      <p className="slhint">
        <kbd>control</kbd> を押したまま <kbd>]</kbd> で下、<kbd>[</kbd> で上へ選び、離すと開く
      </p>
    </div>
  );
}
