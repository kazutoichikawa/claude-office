import { useEffect, useMemo, useRef } from 'react';
import { createGame } from '../../game/createGame';
import type { OfficeScene } from '../../game/scenes/OfficeScene';
import { computeWorld } from '../../game/world/officeLayout';
import type { Scenario } from '../../domain/types';
import { useApp } from '../../app/AppContext';
import { useOfficeScene, type EmoteTarget } from '../../app/useOfficeScene';
import { OverlayLayer } from './OverlayLayer';
import { attachScrollControls } from './scrollControls';

/**
 * フロアの表示枠。ドット絵のフロア（Phaser のキャンバス）の上に、看板・名札・スクロールバー・トーストを重ね、
 * ホイール／トラックパッドでの移動と拡大縮小を受け付ける。
 * フロアの準備ができたら scene を AppContext に登録し、ストアの変化をフロアへ送る（useOfficeScene）。
 */
export function Area({ scenarios }: { scenarios: Scenario[] }) {
  const { state, scene, setScene } = useApp();
  const world = useMemo(() => computeWorld(state.departments), [state.departments]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<EmoteTarget>(null);
  /** フロアは最初の部署で作る（そのあとの変化は useOfficeScene が setWorld で送る） */
  const initialWorld = useRef(world).current;

  // Phaser を一度だけ起動し、アンマウントで止める
  useEffect(() => {
    let cancelled = false;
    let created: OfficeScene | null = null;
    void createGame(stageRef.current!, initialWorld).then((s) => {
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

  useOfficeScene(scene, scenarios, overlayRef);

  return (
    <div className="wrap" ref={wrapRef}>
      {/* 表示枠の縦横比をオフィスの大きさに合わせる（fitAspect） */}
      <div
        className="stage"
        ref={stageRef}
        role="img"
        aria-label="ドット絵のオフィス。部署の部屋それぞれでロボットのClaudeが作業している"
        style={{ aspectRatio: `${world.view.width} / ${world.view.height}` }}
      />
      <OverlayLayer scene={scene} ref={overlayRef} />
    </div>
  );
}
