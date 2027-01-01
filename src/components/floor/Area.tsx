import { useEffect, useLayoutEffect, useRef } from 'react';
import { createGame } from '@/game/createGame';
import type { OfficeScene } from '@/game/scenes/OfficeScene';
import { stationAt } from '@/game/world/factoryLayout';
import { EXIT_ID, LOBBY_ID } from '@/game/world/officeLayout';
import type { Scenario, TaskStatus } from '@/domain/types';
import { useApp, useFloorWorld } from '@/app/AppContext';
import { useOfficeScene, type EmoteTarget } from '@/app/useOfficeScene';
import { OverlayLayer } from '@/components/floor/OverlayLayer';
import { attachAgentDrag } from '@/components/floor/agentDrag';
import { attachScrollControls } from '@/components/floor/scrollControls';

/**
 * フロアの表示枠。ドット絵のフロア（Phaser のキャンバス）の上に、看板・名札・スクロールバー・トーストを重ね、
 * ホイール／トラックパッドでの移動と拡大縮小を受け付ける。
 * フロアの準備ができたら scene を AppContext に登録し、ストアの変化をフロアへ送る（useOfficeScene）。
 */
export function Area({ scenarios }: { scenarios: Scenario[] }) {
  const { state, scene, setScene, dispatch, actions } = useApp();
  const world = useFloorWorld();
  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<EmoteTarget>(null);
  const menuOpen = useRef(false);
  menuOpen.current = state.menu !== null;
  /** フロアは最初の部署で作る（そのあとの変化は useOfficeScene が setWorld で送る） */
  const initialWorld = useRef(world).current;

  // Phaser を一度だけ起動し、アンマウントで止める
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let cancelled = false;
    let created: OfficeScene | null = null;
    void createGame(stage, initialWorld).then((s) => {
      if (cancelled) {
        s.game.destroy(true);
        return;
      }
      created = s;
      setScene(s);
    });
    return () => {
      cancelled = true;
      if (created) {
        setScene(null);
        created.game.destroy(true);
      }
    };
  }, [initialWorld, setScene]);

  // ホイール／トラックパッドでの移動と拡大縮小
  useEffect(() => {
    if (!scene || !wrapRef.current) return;
    return attachScrollControls(wrapRef.current, scene);
  }, [scene]);

  // Claude のクリックと、部署・通路・出口・工場の持ち場へのドラッグ
  useEffect(() => {
    if (!scene || !wrapRef.current) return;
    return attachAgentDrag(wrapRef.current, scene, async (agentId, target) => {
      if (target === EXIT_ID) {
        dispatch({ type: 'dialog/open', dialog: { kind: 'deleteSession', agentId }, returnTo: { agentId } });
        return false; // 確認するあいだに、元の場所へ帰る
      }
      const res = await (scene.world.stations ? actions.moveOnFactory(agentId, target as TaskStatus) : actions.assignDepartment(agentId, target === LOBBY_ID ? null : target));
      if (!res.ok) actions.toast(res.error);
      return res.ok;
    });
  }, [scene, actions, dispatch]);

  // オフィスの Claude（と、その吹き出し）の右クリックで、一覧と同じメニューを出す。工場では出さない
  useEffect(() => {
    const wrap = wrapRef.current;
    const stage = stageRef.current;
    if (!scene || !wrap || !stage) return;
    const onContextMenu = (e: MouseEvent) => {
      if (scene.world.stations || !(e.target instanceof Element)) return;
      const r = stage.getBoundingClientRect();
      const at = scene.toWorld((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      const agentId = stage.contains(e.target) ? scene.agentAt(at.x, at.y)?.id : e.target.closest<HTMLElement>('.em')?.dataset.agentId;
      if (!agentId) return;
      e.preventDefault();
      dispatch({ type: 'menu/open', menu: { kind: 'agent', agentId, x: e.clientX, y: e.clientY } });
    };
    wrap.addEventListener('contextmenu', onContextMenu);
    return () => wrap.removeEventListener('contextmenu', onContextMenu);
  }, [scene, dispatch]);

  // 何もないところのクリック。オフィスでは、そこに作るセッションの種類を選ぶメニューを出す（部屋の中ならその部署、外なら部署に属さない）。
  // 工場では、その持ち場のステータスのタスクを作る画面を開く。Claude を押した・ドラッグしたときと、開いているメニューを閉じるために押したときは、何もしない
  useEffect(() => {
    const stage = stageRef.current;
    if (!scene || !stage) return;
    const spotOf = (e: MouseEvent) => {
      const r = stage.getBoundingClientRect();
      const at = scene.toWorld((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      const { stations } = scene.world;
      if (scene.agentAt(at.x, at.y)) return { at, target: null };
      const target = stations ? stationAt(stations, at.x, at.y) : scene.dropAt(at.x, at.y);
      return { at, target: target === EXIT_ID ? null : target };
    };
    let pressed: string | null = null;
    const onDown = (e: PointerEvent) => {
      const empty = e.button === 0 && !menuOpen.current && e.target instanceof Node && stage.contains(e.target);
      pressed = empty ? spotOf(e).target : null;
    };
    const onClick = (e: MouseEvent) => {
      const { at, target } = spotOf(e);
      const same = target !== null && target === pressed;
      pressed = null;
      if (!same) return;
      if (scene.world.stations) dispatch({ type: 'dialog/open', dialog: { kind: 'taskForm', status: target as TaskStatus } });
      else dispatch({ type: 'menu/open', menu: { kind: 'newSession', zoneId: target === LOBBY_ID ? null : target, at, x: e.clientX, y: e.clientY } });
    };
    // メニューは window の pointerdown で閉じる（FloatingMenu）。閉じる前に開いていたかを見るため、それより先に window で受ける
    window.addEventListener('pointerdown', onDown, { capture: true });
    stage.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('pointerdown', onDown, { capture: true });
      stage.removeEventListener('click', onClick);
    };
  }, [scene, dispatch]);

  // 枠の幅から部屋を並べるカラムの数を、画面の高さの残りからフロアと一覧の高さを決める（下に余白を残さない。splitHeights）
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const page = stage.closest('.app') ?? stage;
    const listEl = page.querySelector('.slist');
    const heightOf = (el: Element | null) => el?.getBoundingClientRect().height ?? 0;
    const measure = () => {
      const list = heightOf(listEl);
      const free = window.innerHeight - (heightOf(page) - heightOf(stage) - list);
      dispatch({ type: 'floor/size', width: stage.clientWidth, free, list });
    };
    measure(); // 最初の描画から正しい数で並べる
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    ro.observe(page);
    if (listEl) ro.observe(listEl); // 一覧の増減
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [dispatch]);

  useOfficeScene(scene, scenarios, overlayRef);

  return (
    <div className="wrap" ref={wrapRef}>
      {/* 表示枠の縦横比をオフィスの大きさに合わせる（fitAspect） */}
      <div
        className="stage"
        ref={stageRef}
        role="img"
        aria-label={world.stations ? 'ドット絵の工場。タスクのステータスごとの持ち場で、担当の Claude が働いている' : 'ドット絵のオフィス。部署の部屋それぞれでロボットのClaudeが作業している'}
        style={{ aspectRatio: `${world.width} / ${world.height}` }}
      />
      <OverlayLayer scene={scene} ref={overlayRef} />
    </div>
  );
}
