import { createGame } from '../../game/createGame';
import type { OfficeScene } from '../../game/scenes/OfficeScene';
import type { WorldLayout } from '../../game/world/officeLayout';
import { el } from '../dom';
import { Overlay } from '../Overlay';
import { attachScrollControls } from '../scrollControls';

/**
 * フロアの表示枠。ドット絵のフロア（Phaser のキャンバス）の上に、看板・名札・スクロールバー・トーストを重ね、
 * ホイール／トラックパッドでの移動と拡大縮小を受け付ける。
 */
export class Area {
  readonly el: HTMLDivElement;
  readonly overlay: Overlay;

  private constructor(
    el: HTMLDivElement,
    private readonly stage: HTMLDivElement,
    readonly scene: OfficeScene,
    ui: HTMLDivElement,
  ) {
    this.el = el;
    this.overlay = new Overlay(ui, el, scene);
    attachScrollControls(el, scene);
  }

  /** parent の中に表示枠を作り、フロアの準備ができたら返す */
  static async mount(parent: HTMLElement, world: WorldLayout): Promise<Area> {
    const wrap = el('div', 'wrap');
    const stage = el('div', 'stage');
    stage.setAttribute('role', 'img');
    stage.setAttribute('aria-label', 'ドット絵のオフィス。部署の部屋それぞれでロボットのClaudeが作業している');
    const ui = el('div', 'ui');
    const toast = el('div', 'toast');
    toast.setAttribute('role', 'status');
    ui.append(toast);
    wrap.append(stage, ui);
    parent.prepend(wrap);
    Area.fitAspect(stage, world);
    const scene = await createGame(stage, world);
    return new Area(wrap, stage, scene, ui);
  }

  /** 部署の増減でオフィスの形が変わったあとに、表示枠・フロア・看板を組み直す */
  setWorld(world: WorldLayout): void {
    Area.fitAspect(this.stage, world);
    this.scene.setWorld(world); // 無くなった部署の Claude はここで退席する
    this.overlay.relayout();
  }

  /** 表示枠の縦横比をオフィスの大きさに合わせる */
  private static fitAspect(stage: HTMLElement, world: WorldLayout): void {
    stage.style.aspectRatio = `${world.view.width} / ${world.view.height}`;
  }
}
