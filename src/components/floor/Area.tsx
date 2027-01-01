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
  const { scene, setScene, dispatch, actions } = useApp();
  const world = useFloorWorld();
  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<EmoteTarget>(null);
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

  // 何もないところのダブルクリックで、そこに作るセッションの種類を選ぶメニューを出す。部屋の中ならその部署、外なら部署に属さない。工場では出さない
  useEffect(() => {
    const stage = stageRef.current;
    if (!scene || !stage) return;
    const onDoubleClick = (e: MouseEvent) => {
      const r = stage.getBoundingClientRect();
      const at = scene.toWorld((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      const target = scene.dropAt(at.x, at.y);
      if (e.button !== 0 || scene.world.stations || !target || target === EXIT_ID || scene.agentAt(at.x, at.y)) return;
      dispatch({ type: 'menu/open', menu: { kind: 'newSession', zoneId: target === LOBBY_ID ? null : target, at, x: e.clientX, y: e.clientY } });
    };
    stage.addEventListener('dblclick', onDoubleClick);
    return () => stage.removeEventListener('dblclick', onDoubleClick);
  }, [scene, dispatch]);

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

  // 工場の持ち場の空いているところのクリックで、そのステータスのタスクを作る画面を開く。Claude を押した・ドラッグしたときは開かない
  useEffect(() => {
    const stage = stageRef.current;
    if (!scene || !stage) return;
    const statusOf = (e: MouseEvent) => {
      const r = stage.getBoundingClientRect();
      const { x, y } = scene.toWorld((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      return scene.world.stations && !scene.agentAt(x, y) ? stationAt(scene.world.stations, x, y) : null;
    };
    let pressed: TaskStatus | null = null;
    const onDown = (e: PointerEvent) => {
      pressed = e.button === 0 ? statusOf(e) : null;
    };
    const onClick = (e: MouseEvent) => {
      const status = statusOf(e);
      if (status && status === pressed) dispatch({ type: 'dialog/open', dialog: { kind: 'taskForm', status } });
      pressed = null;
    };
    stage.addEventListener('pointerdown', onDown, { capture: true });
    stage.addEventListener('click', onClick);
    return () => {
      stage.removeEventListener('pointerdown', onDown, { capture: true });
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
