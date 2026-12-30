import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createGame } from '@/game/createGame';
import type { OfficeScene } from '@/game/scenes/OfficeScene';
import type { Scenario } from '@/domain/types';
import { useApp, useWorld } from '@/app/AppContext';
import { useOfficeScene, type EmoteTarget } from '@/app/useOfficeScene';
import { OverlayLayer } from '@/components/floor/OverlayLayer';
import { ResizeHandle, useStoredSize } from '@/components/ResizeHandle';
import { attachAgentDrag } from '@/components/floor/agentDrag';
import { attachScrollControls } from '@/components/floor/scrollControls';

/** 表示枠の高さの範囲（px） */
const MIN_HEIGHT = 160;
const MAX_HEIGHT = 2000;

/**
 * フロアの表示枠。ドット絵のフロア（Phaser のキャンバス）の上に、看板・名札・スクロールバー・トーストを重ね、
 * ホイール／トラックパッドでの移動と拡大縮小を受け付ける。
 * フロアの準備ができたら scene を AppContext に登録し、ストアの変化をフロアへ送る（useOfficeScene）。
 */
export function Area({ scenarios }: { scenarios: Scenario[] }) {
  const { scene, setScene, dispatch, actions } = useApp();
  const world = useWorld();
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

  // Claude のクリックと、部署へのドラッグ
  useEffect(() => {
    if (!scene || !wrapRef.current) return;
    return attachAgentDrag(wrapRef.current, scene, async (agentId, zoneId) => {
      const res = await actions.assignDepartment(agentId, zoneId);
      if (!res.ok) actions.toast(res.error);
      return res.ok;
    });
  }, [scene, actions]);

  // ドラッグで決めた高さ（px）を、フロアのドット数に直す。幅が変わっても決めた高さを保つ
  const [height, setHeight] = useStoredSize('floor-height');
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const ro = new ResizeObserver(() => {
      setWidth(stage.clientWidth);
      dispatch({ type: 'floor/width', width: stage.clientWidth }); // 部屋を2列にするか3列にするか
    });
    ro.observe(stage);
    return () => ro.disconnect();
  }, [dispatch]);
  const viewHeight = height && width ? Math.round((height * world.view.width) / width) : null;
  // 縦横比（下の style）が画面に反映されたあとで、キャンバスを合わせる
  useLayoutEffect(() => scene?.setViewHeight(viewHeight), [scene, viewHeight]);

  useOfficeScene(scene, scenarios, overlayRef);

  return (
    <>
      <div className="wrap" ref={wrapRef}>
        {/* 表示枠の縦横比をオフィスの大きさに合わせる（fitAspect） */}
        <div
          className="stage"
          ref={stageRef}
          role="img"
          aria-label="ドット絵のオフィス。部署の部屋それぞれでロボットのClaudeが作業している"
          style={{ aspectRatio: `${world.view.width} / ${viewHeight ?? world.view.height}` }}
        />
        <OverlayLayer scene={scene} ref={overlayRef} />
      </div>
      <ResizeHandle
        axis="y"
        grow={1}
        label="フロアの高さを変える"
        min={MIN_HEIGHT}
        value={height}
        measure={() => ({ size: stageRef.current?.clientHeight ?? MIN_HEIGHT, max: MAX_HEIGHT })}
        onResize={setHeight}
      />
    </>
  );
}
