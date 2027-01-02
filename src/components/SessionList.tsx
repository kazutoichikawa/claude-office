import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { useApp, useWorld } from '@/app/AppContext';
import { useSeatOrder } from '@/app/useOfficeScene';
import { KindIcon, kindLabel } from '@/components/KindIcon';
import { useRowDrag } from '@/components/useRowDrag';
import { useSessionSwitch } from '@/components/useSessionSwitch';
import { LOBBY_ID, type ZoneLayout } from '@/game/world/officeLayout';
import { agentStateOf, sessionKindOf, sessionOpenUrl, STATE_LOOK } from '@/domain/sessionState';
import { movedTo } from '@/domain/sessionOrder';
import { toClaudeDesktopUrl } from '@/domain/rules';
import type { Session } from '@/domain/types';

/** これより人の多い部署は、途中で次の列に続けてよい */
const LONG = 8;

/**
 * フロアの下の枠（ListPanel）の「オフィス」のタブ。セッションの一覧。部署ごとに（中は並び替えた順。並び替えていなければ席の順）、最後に未配属を並べる。
 * 新聞のように、上から下へ、列の終わりで次の列の上へ流す。キーで選ぶときに、行き先がいつも「1つ下」になるように。列の数は幅で決まる（.slcols）。
 * 行を押すとセッションを（未紐づけなら紐づける画面を）、部署名を押すと紐づいたプロジェクトを開く。右クリックで、それぞれのメニュー（FloatingMenu）を出す。
 * 行をドラッグすると、同じ部署の中で並び替えられる（useRowDrag）。control + ] / [ でも選んで開ける（useSessionSwitch）
 */
export function SessionList() {
  const { state, dispatch, actions } = useApp();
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
        if (!session) return [];
        if (sessionOpenUrl(session)) return [{ agentId: a.id, session, dept }];
        return agentStateOf(session) === 'unlinked' ? [{ agentId: a.id, session, dept, hint: `「${session.title}」には、まだセッションが紐づいていません` }] : [];
      }),
    );
  }, [sessions, zones, byZone]);

  const { drag, press } = useRowDrag(listRef, (agentId, over, after) => {
    const moved = items.find((i) => i.agentId === agentId);
    if (!moved) return;
    const idOf = (id: string) => items.find((i) => i.agentId === id)?.session.id ?? '';
    const ids = movedTo(items.filter((i) => i.dept.id === moved.dept.id).map((i) => i.session.id), moved.session.id, idOf(over), after);
    if (ids) void actions.reorderSessions(ids);
  });

  useSessionSwitch(items, state.view === 'sessions');

  // 選んでいる行が一覧からはみ出していたら見えるところへ
  useEffect(() => {
    if (selected) listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  /** 1行に収めるため、状態の分かるものだけ出す。種類はアイコンで出す（カーソルを乗せると名前も出る） */
  const stateOf = (s: Session) => (agentStateOf(s) === 'unlinked' ? '未紐づけ' : s.claudeCodeConnected ? STATE_LOOK[agentStateOf(s)].label : '');
  const hint = (s: Session) => agentStateOf(s) === 'unlinked' ? `「${s.title}」にセッションを紐づける。ドラッグで並び替え、右クリックでメニュー` : `「${s.title}」を Claude Desktop で開く${kindLabel(sessionKindOf(s)) ? `（${kindLabel(sessionKindOf(s))}）` : ''}。ドラッグで並び替え、右クリックでメニュー`;

  const row = ({ agentId, session }: (typeof items)[number]) => (
    <li key={agentId}>
      <button
        type="button"
        className="slitem"
        data-agent-id={agentId}
        data-drag={drag?.agentId === agentId ? 'from' : drag?.over === agentId ? (drag.after ? 'after' : 'before') : undefined}
        onPointerDown={(e) => press(e, agentId)}
        aria-current={selected === agentId ? 'true' : undefined}
        title={hint(session)}
        onClick={() => {
          if (!actions.openSession(session)) dispatch({ type: 'dialog/open', dialog: { kind: 'linkUrl', agentId }, returnTo: { agentId } });
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          dispatch({ type: 'menu/open', menu: { kind: 'agent', agentId, x: e.clientX, y: e.clientY } });
        }}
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
    const project = zone?.dept.claudeProjectUrl;
    return (
      <section key={id} className={list.length > LONG ? 'slsec long' : 'slsec'} aria-label={title} style={zone ? ({ '--zc': zone.dept.color } as CSSProperties) : undefined}>
        <h2
          className="slhead"
          title={zone && !project ? '右クリックでメニュー' : undefined}
          onContextMenu={(e) => {
            if (!zone) return;
            e.preventDefault();
            dispatch({ type: 'menu/open', menu: { kind: 'department', zoneId: id, x: e.clientX, y: e.clientY } });
          }}
        >
          {zone ? <i className="zcode">{zone.code}</i> : null}
          {project ? (
            <button type="button" className="slproj" title={`「${title}」のプロジェクトを Claude Desktop で開く。右クリックでメニュー`} onClick={() => actions.openUrl(toClaudeDesktopUrl(project))}>
              {title}
            </button>
          ) : (
            title
          )}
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
