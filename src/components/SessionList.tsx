import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { useApp, useWorld } from '@/app/AppContext';
import { useSeatOrder } from '@/app/useOfficeScene';
import { LOBBY_ID, type ZoneLayout } from '@/game/world/officeLayout';
import { agentStateOf, sessionKindOf, sessionOpenUrl, STATE_LOOK, type SessionKind } from '@/domain/sessionState';
import { planRooms } from '@/domain/floorPlan';
import { nextSelection, switchStep } from '@/domain/sessionSwitch';
import type { Session } from '@/domain/types';

const KIND_LABEL: Record<SessionKind, string> = { code: 'Code', chat: 'チャット', cowork: 'Cowork', scheduler: 'スケジュール', none: '' };

/** 開いてから、オフィスが手前に戻りきるまで。別のデスクトップへ移る時間も入れる（mac/behind.swift の keepFor と moveLimit の合計） */
const KEEP_MS = 5000;

/**
 * フロアの下に、画面の幅に合わせた列数で並ぶ、連携セッション（Claude Desktop で開けるもの）の一覧。上に部署ごとの枠（幅は部屋と同じく人数で決まる。中は席の順）、いちばん下に未配属。
 * ⌘Tab のように、control を押したまま ] で下へ・[ で上へ選び、control を離すとそのセッションを開く。
 * Mac アプリではオフィスが手前に残るので、続けて選べる。次は、いま開いたセッションの続きから始まる。
 * 選んでいる・開いた Claude は、フロアでも枠で囲む（OverlayLayer）。Esc・別のアプリに移ったときは開かずにやめる
 */
export function SessionList() {
  const { state, dispatch, actions } = useApp();
  const { sessions, unread, selectedAgentId: selected } = state;
  const { zones } = useWorld();
  // 枠の幅は部屋と同じく人数で決める。フロアは画面の高さでも段が変わるので、一覧の並びは別に決める（一覧の高さ→フロアの高さ→一覧の高さ、と回らないように）
  const plan = planRooms(zones.map((z) => sessions.filter((s) => s.departmentId === z.dept.id).length), state.floorCols);
  const { byZone } = useSeatOrder();
  const listRef = useRef<HTMLElement>(null);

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

  // キーの受け付けは一度だけ付け、最新の一覧・選択は ref から読む。
  // 続けて押したときに描き直しを待たずに進めるよう、選択は ref にもすぐ書く
  const latest = useRef({ items, actions, busy: false });
  latest.current = { items, actions, busy: !!state.dialog || !!state.departmentId || !!state.bookshelf };
  const picked = useRef<string | null>(null);
  /** 最後に開いたもの（次に選び始めるところ）と、その時刻 */
  const opened = useRef<{ agentId: string; at: number } | null>(null);

  useEffect(() => {
    const select = (agentId: string | null) => {
      picked.current = agentId;
      dispatch({ type: 'agent/select', agentId });
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (picked.current || opened.current) && !latest.current.busy) {
        e.preventDefault();
        opened.current = null;
        return select(null);
      }
      const step = switchStep(e);
      if (!step || latest.current.busy) return;
      e.preventDefault();
      select(nextSelection(latest.current.items.map((i) => i.agentId), picked.current ?? opened.current?.agentId ?? null, step));
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== 'Control' || !picked.current) return;
      const item = latest.current.items.find((i) => i.agentId === picked.current);
      if (!item) return select(null);
      picked.current = null; // 枠は、開いたしるしに残す
      opened.current = { agentId: item.agentId, at: Date.now() };
      latest.current.actions.openSession(item.session, true);
    };
    const cancel = () => {
      // 開いた直後は、Claude Desktop が少しのあいだ手前に出てから戻る（mac/behind.swift）。そのあいだに選び始めた分は消さない
      if (opened.current && Date.now() - opened.current.at < KEEP_MS) return;
      select(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', cancel);
    };
  }, [dispatch]);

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
    <aside className="slist" aria-label="連携セッション" ref={listRef} style={state.listHeight === null ? undefined : { height: state.listHeight, overflowY: 'auto' }}>
      <div className="sldepts" style={{ gridTemplateColumns: `repeat(${plan.cols}, minmax(0, 1fr))` }}>{zones.map((z, i) => section(z.dept.id, z.dept.name, z, plan.rooms[i].span))}</div>
      {section(LOBBY_ID, '未配属')}
      <p className="slhint">
        <kbd>control</kbd> を押したまま <kbd>]</kbd> で下、<kbd>[</kbd> で上へ選び、離すと開く
      </p>
    </aside>
  );
}
