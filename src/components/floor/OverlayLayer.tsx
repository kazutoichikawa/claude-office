import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type Ref } from 'react';
import type { Agent } from '@/game/objects/Agent';
import type { OfficeScene } from '@/game/scenes/OfficeScene';
import { furnitureRect, LOBBY_ID } from '@/game/world/officeLayout';
import { useApp, useFactoryTasks, useFloorWorld } from '@/app/AppContext';
import { agentIdOf, crewIdOf, parentIdOf } from '@/app/ids';
import { useAgentsVersion, type EmoteTarget } from '@/app/useOfficeScene';
import { exitArea, FACTORY_ID } from '@/game/world/factoryLayout';
import { TASK_STATUS_LOOK } from '@/domain/taskPlan';
import { factoryCrew } from '@/domain/taskWork';
import { pixelMark } from '@/components/floor/pixelMarks';

type Variant = 'alert' | undefined;

/** 吹き出しの絵文字を要素に書く（今の Overlay.emote と同じ） */
function applyEmote(e: HTMLElement, emoji: string | null, variant: Variant): void {
  e.classList.toggle('alert', variant === 'alert');
  if (!emoji) {
    e.style.display = 'none';
    e.textContent = '';
    return;
  }
  e.replaceChildren(pixelMark(emoji));
  e.style.display = 'block';
  e.classList.remove('pop');
  void e.offsetWidth;
  e.classList.add('pop');
}

/**
 * キャンバスの上に重ねる DOM（部署の看板（押すと部署のモーダル）・本棚のボタン・名札・絵文字吹き出し・スクロールバー・トースト）。
 * 文字はドット絵の解像度に縛られないよう DOM で描き、--u（1ドットあたりの px）で拡縮する。
 * 位置は scene.onFrame で毎フレーム ref の style に直接書く（React の再描画は位置では起こさない）。
 * 吹き出しの絵文字は Director が ref（EmoteTarget）を通して直接書く。
 */
export function OverlayLayer({ scene, ref }: { scene: OfficeScene | null; ref?: Ref<EmoteTarget> }) {
  const { state, dispatch, actions } = useApp();
  const { sessions, unread, toast, selectedAgentId } = state;
  const version = useAgentsVersion(scene);

  const uiRef = useRef<HTMLDivElement>(null);
  const selRef = useRef<HTMLDivElement>(null);
  const sbarV = useRef<HTMLDivElement>(null);
  const sbarVThumb = useRef<HTMLElement>(null);
  const sbarH = useRef<HTMLDivElement>(null);
  const sbarHThumb = useRef<HTMLElement>(null);
  const labelEls = useRef(new Map<string, HTMLButtonElement>()).current;
  const shelfEls = useRef(new Map<string, HTMLButtonElement>()).current;
  const stationEls = useRef(new Map<string, HTMLDivElement>()).current;
  const agentEls = useRef(new Map<string, HTMLDivElement>()).current;
  const emoteEls = useRef(new Map<string, HTMLDivElement>()).current;
  /** Director が最後に出した吹き出し（要素がまだ無いときは、できたときに書く） */
  const emotes = useRef(new Map<string, { emoji: string | null; variant: Variant }>()).current;

  useImperativeHandle(
    ref,
    () => ({
      emote(agent: Agent, emoji: string | null, variant?: 'alert') {
        emotes.set(agent.id, { emoji, variant });
        const e = emoteEls.get(agent.id);
        if (e) applyEmote(e, emoji, variant);
      },
    }),
    [emotes, emoteEls],
  );

  // 看板・本棚の中身（名前・色・A1 などの記号）はストアの部署から
  const { zones, stations, lounge, lanes } = useFloorWorld();
  // 名札は scene に座っている Claude（着席・退席で読み直す）。名前は titleOf
  // biome-ignore lint/correctness/useExhaustiveDependencies: version は着席・退席の合図（そのたびに scene の Claude を読み直す）
  const agents = useMemo(
    () => (scene ? [...scene.agents.values()] : []),
    [scene, version],
  );
  /** 1カラムの部屋。名札が隣の部屋にはみ出さないよう短くする */
  const narrow = new Set(zones.filter((z) => z.span === 1).map((z) => z.dept.id));
  // 工場では、セッションではなく受け持つタスクの名前を出す（タスク名を変えると、すぐ書き換わる）
  const { shown, family } = useFactoryTasks();
  const crew = useMemo(() => new Map(factoryCrew(shown, sessions).map((c) => [crewIdOf(c), c.task])), [sessions, shown]);
  const titleOf = useMemo(() => {
    const titles = new Map(sessions.map((s) => [agentIdOf(s.id), s.title]));
    if (stations) for (const [id, t] of crew) titles.set(id, t.title);
    if (stations) for (const p of family.parents) titles.set(parentIdOf(p), p.title);
    return titles;
  }, [sessions, crew, family, stations]);

  // ---------- 毎フレームの位置合わせ ----------

  const lastUnitKey = useRef('');

  const sync = useCallback(() => {
    if (!scene) return;
    const ui = uiRef.current;
    const wrap = ui?.parentElement;
    if (!ui || !wrap) return;
    const { width, height } = scene.visibleSize;
    const s = scene.scrollPos;
    /** オフィス全体の座標 → 表示枠の中の位置（%）。表示枠のスクロール分をずらす */
    const pct = (x: number, y: number) => ({
      left: `${(((x - s.x) / width) * 100).toFixed(2)}%`,
      top: `${(((y - s.y) / height) * 100).toFixed(2)}%`,
    });
    /** オフィス全体の矩形 → 表示枠の中の位置と大きさ（%） */
    const pctRect = (x: number, y: number, w: number, h: number) => ({
      ...pct(x, y),
      width: `${((w / width) * 100).toFixed(2)}%`,
      height: `${((h / height) * 100).toFixed(2)}%`,
    });

    scene.agents.forEach((a) => {
      const el = agentEls.get(a.id);
      if (!el) return;
      Object.assign(el.style, pct(a.x, a.y - a.height - 1));
      el.classList.toggle('paid', a.paidAt !== null); // 笑顔が隠れないよう、名札と吹き出しを消す
      el.classList.toggle('kid', a.mini); // 小さい Claude は、名札も小さくする
      el.classList.toggle('greet', a.greeting); // カーソルを乗せたら、名前を最後まで出す
      el.classList.toggle('chat', a.met); // 会話中は名札を短くして、相手にかからないようにする
    });
    // 選んでいる Claude の枠
    const sel = selRef.current;
    const picked = selectedAgentId ? scene.agents.get(selectedAgentId) : undefined;
    if (sel) {
      sel.hidden = !picked;
      if (picked) {
        const r = agentFrame(picked);
        Object.assign(sel.style, pctRect(r.x, r.y, r.width, r.height));
      }
    }
    for (const [kind, el] of stationEls) {
      const { stations } = scene.world;
      // 出荷口の看板は、Claude をつまんでいるあいだだけ出す
      const exit = kind === 'done' && stations && [...scene.agents.values()].some((a) => a.held) ? exitArea(stations) : undefined;
      const none = kind === 'none' && scene.world.lounge ? scene.world.lanes?.find((l) => !l.key) : undefined;
      const s = none ?? (kind === 'lounge' ? scene.world.lounge : stations?.find((x) => x.kind === kind));
      el.style.visibility = s || exit ? '' : 'hidden';
      if (s) Object.assign(el.style, pct(s.x + 4, s.y + 2));
      else if (exit) Object.assign(el.style, pct(exit.x + exit.width - 2, exit.y + exit.height + 2));
    }
    // まだ scene に無い部署（組み直しの前）の看板・本棚は隠しておく
    for (const [id, el] of labelEls) {
      const z = scene.zone(id);
      el.style.visibility = z ? '' : 'hidden';
      if (z) Object.assign(el.style, pct(z.ox + 6, z.oy + 3));
    }
    for (const [id, el] of shelfEls) {
      const z = scene.zone(id);
      el.style.visibility = z ? '' : 'hidden';
      if (!z) continue;
      const [sx, sy, sw, sh] = furnitureRect(z.width).shelf;
      Object.assign(el.style, pctRect(z.ox + sx, z.oy + sy, sw, sh));
    }

    // 表示枠より広いときだけ出す細いスクロールバー（縦・横）
    const { width: W, height: H } = scene.world;
    const v = sbarV.current;
    const h = sbarH.current;
    if (v && sbarVThumb.current) {
      v.hidden = H <= height;
      if (!v.hidden) {
        sbarVThumb.current.style.height = `${(height / H) * 100}%`;
        sbarVThumb.current.style.top = `${(s.y / H) * 100}%`;
      }
    }
    if (h && sbarHThumb.current) {
      h.hidden = W <= width;
      if (!h.hidden) {
        sbarHThumb.current.style.width = `${(width / W) * 100}%`;
        sbarHThumb.current.style.left = `${(s.x / W) * 100}%`;
      }
    }

    // 拡大率・オフィスの幅が変わったら文字の大きさも変える
    const unitKey = `${scene.zoom}|${scene.view.width}`;
    if (unitKey !== lastUnitKey.current) {
      lastUnitKey.current = unitKey;
      updateUnit(scene, wrap);
    }
  }, [scene, agentEls, stationEls, labelEls, shelfEls, selectedAgentId]);

  useEffect(() => {
    if (!scene) return;
    const wrap = uiRef.current?.parentElement;
    if (!wrap) return;
    const ro = new ResizeObserver(() => updateUnit(scene, wrap));
    ro.observe(wrap);
    const off = scene.onFrame(sync);
    return () => {
      ro.disconnect();
      off();
    };
  }, [scene, sync]);
  // 描き直したら（看板・名札が増えたときなど）次のフレームを待たずに置く
  useLayoutEffect(() => sync());

  // 選んだ Claude が見えるように、表示枠と（フロアが画面の外なら）ページを動かす
  useEffect(() => {
    const picked = selectedAgentId ? scene?.agents.get(selectedAgentId) : undefined;
    const sel = selRef.current;
    if (!scene || !picked || !sel) return;
    const r = agentFrame(picked);
    scene.scrollIntoView(r.x, r.y - 20, r.width, r.height + 20); // 上の名札・吹き出しの分も入れる
    sync();
    const box = sel.getBoundingClientRect();
    const margin = 60;
    const dy = box.top < margin ? box.top - margin : Math.max(0, box.bottom + margin - window.innerHeight);
    if (dy) window.scrollBy({ top: dy, behavior: 'instant' });
  }, [scene, selectedAgentId, sync]);

  // ---------- クリック ----------

  // 吹き出しを押す → 紐づいたセッションを Claude Desktop で開く
  //   承認待ち 🙋・回答待ち ❓ → その Code セッション / 未紐づけ ❗ → Claude のメニュー
  const onBubble = (agentId: string) => {
    const a = scene?.agents.get(agentId);
    const session = sessions.find((s) => s.id === a?.sessionId);
    if (!a) return;
    if (session && actions.openSession(session)) return;
    const task = crew.get(agentId);
    if (task) return dispatch({ type: 'dialog/open', dialog: { kind: 'taskForm', taskId: task.id } });
    if (!session) return;
    dispatch({ type: 'dialog/open', dialog: { kind: 'agentMenu', agentId }, returnTo: { agentId, bubble: true } });
  };
  const onBubbleKey = (agentId: string) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onBubble(agentId);
    }
  };

  // 部屋の本棚 → 本棚パネル（ボタンの位置のそばに出す）。開いている本棚をもう一度押したら閉じる
  const onShelf = (zoneId: string, b: HTMLButtonElement) => {
    if (state.bookshelf?.zoneId === zoneId) return dispatch({ type: 'bookshelf/close' });
    const r = b.getBoundingClientRect();
    dispatch({ type: 'bookshelf/open', zoneId, anchor: { x: r.left, y: r.top } });
  };

  // ---------- トースト ----------

  const [toastShown, setToastShown] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 新しいトースト（id）が来たときだけ出し直す
  useEffect(() => {
    if (!toast) return;
    setToastShown(true);
    const t = window.setTimeout(() => setToastShown(false), 2200);
    return () => clearTimeout(t);
  }, [toast?.id]);

  // ref のコールバックは要素ごとに同じ関数を使う（描き直しのたびに付け外しされないように）
  const refFns = useRef(new Map<string, (el: HTMLElement | null) => void>()).current;
  const stableRef = (key: string, fn: (el: HTMLElement | null) => void) => {
    let f = refFns.get(key);
    if (!f) {
      f = (el) => {
        fn(el);
        if (!el) refFns.delete(key);
      };
      refFns.set(key, f);
    }
    return f;
  };
  const setIn = <T extends HTMLElement>(map: Map<string, T>, kind: string, id: string) =>
    stableRef(`${kind}:${id}`, (el) => {
      if (el) map.set(id, el as T);
      else map.delete(id);
    });

  return (
    <div className="ui" ref={uiRef}>
      <div className={toastShown ? 'toast show' : 'toast'} role="status">
        {toast?.text}
      </div>
      <div className="sbar v" ref={sbarV}>
        <i ref={sbarVThumb} />
      </div>
      <div className="sbar h" ref={sbarH}>
        <i ref={sbarHThumb} />
      </div>
      {/* 名札・吹き出しより下に重なるよう、スクロールバーのすぐ後ろに並べる（本棚 → 看板の順） */}
      {scene &&
        zones.map((z) => (
          <button
            key={z.dept.id}
            type="button"
            className="shelf"
            aria-haspopup="dialog"
            data-zone-id={z.dept.id}
            title={`${z.dept.name}の本棚（資料）`}
            aria-label={`${z.dept.name}の本棚（資料）を開く`}
            ref={setIn(shelfEls, 'shelf', z.dept.id)}
            onClick={(e) => onShelf(z.dept.id, e.currentTarget)}
          />
        ))}
      {scene &&
        zones.map((z) => (
          <button
            key={z.dept.id}
            type="button"
            className="zlabel"
            aria-haspopup="dialog"
            data-zone-id={z.dept.id}
            title={`${z.dept.name}の詳細`}
            style={{ '--zc': z.dept.color } as CSSProperties}
            ref={setIn(labelEls, 'label', z.dept.id)}
            onClick={() => dispatch({ type: 'department/open', zoneId: z.dept.id })}
          >
            <i>{z.code}</i>
            {z.dept.name}
          </button>
        ))}
      {/* 工場の持ち場の看板（位置は毎フレームの sync で置く） */}
      {scene &&
        stations?.map((s) => (
          <div key={s.kind} className="zlabel station" style={{ '--zc': TASK_STATUS_LOOK[s.kind].color } as CSSProperties} ref={setIn(stationEls, 'station', s.kind)}>
            {TASK_STATUS_LOOK[s.kind].label}
          </div>
        ))}
      {scene && lounge ? (
        <div className="zlabel station" style={{ '--zc': '#ffd84d' } as CSSProperties} ref={setIn(stationEls, 'station', 'lounge')}>
          エピック
        </div>
      ) : null}
      {scene && lounge && lanes?.some((l) => !l.key) ? (
        <div className="zlabel station" style={{ '--zc': '#9aa3b8' } as CSSProperties} ref={setIn(stationEls, 'station', 'none')}>
          エピックなし
        </div>
      ) : null}
      {scene && stations ? (
        <div className="zlabel station exit" style={{ '--zc': TASK_STATUS_LOOK.done.color } as CSSProperties} ref={setIn(stationEls, 'station', 'done')}>
          {TASK_STATUS_LOOK.done.label}
        </div>
      ) : null}
      <div className="selbox" ref={selRef} hidden />
      {agents.map((a) => {
        const name = titleOf.get(a.id) || a.name;
        return (
          <div key={a.id} className={`av${a.id === selectedAgentId ? ' sel' : ''}${a.zoneId === LOBBY_ID || a.zoneId === FACTORY_ID ? ' lob' : narrow.has(a.zoneId) ? ' nar' : ''}`} ref={setIn(agentEls, 'av', a.id)}>
            {/* 吹き出しはボタン：押すと紐づいたセッションへ */}
            {/* biome-ignore lint/a11y/useSemanticElements: 吹き出しの見た目（表示の切り替え・三角）を div で作っているため。role=button・tabIndex・Enter/Space で同じ働きにしている */}
            <div
              className="em"
              data-agent-id={a.id}
              role="button"
              tabIndex={0}
              aria-label={`${name}のセッションを開く`}
              title="セッションを開く"
              ref={stableRef(`em:${a.id}`, (el) => {
                if (!el) {
                  emoteEls.delete(a.id);
                  return;
                }
                emoteEls.set(a.id, el as HTMLDivElement);
                const last = emotes.get(a.id);
                if (last) applyEmote(el, last.emoji, last.variant);
              })}
              onClick={() => onBubble(a.id)}
              onKeyDown={onBubbleKey(a.id)}
            />
            {a.sessionId && unread[a.sessionId] ? (
              <button type="button" className="upd" title="未読の返答を開く" aria-label={`${name}の未読の返答を開く`} onClick={() => onBubble(a.id)}>
                <i />
                <i />
                <i />
              </button>
            ) : null}
            <div className="tag">
              <i className="dot" />
              <span>{name}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Claude を囲む範囲（オフィス全体の座標） */
const agentFrame = (a: Agent) => ({ x: a.x - 9, y: a.y - a.height - 3, width: 18, height: a.height + 8 });

/** --u（1ドットあたりの px）を表示枠の幅と拡大率から決める */
function updateUnit(scene: OfficeScene, wrap: HTMLElement): void {
  wrap.style.setProperty('--u', ((wrap.clientWidth / scene.view.width) * scene.zoom).toFixed(3));
}
