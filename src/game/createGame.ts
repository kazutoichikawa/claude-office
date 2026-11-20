import Phaser from 'phaser';
import { OfficeScene, type OfficeSceneData } from './scenes/OfficeScene';
import type { WorldLayout } from './world/officeLayout';

/** Phaser を起動し、OfficeScene の準備ができたら resolve する */
export function createGame(parent: HTMLElement, world: WorldLayout): Promise<OfficeScene> {
  return new Promise((resolve) => {
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent,
      width: world.view.width,
      height: world.view.height,
      backgroundColor: '#000000',
      pixelArt: true,
      roundPixels: true,
      banner: false,
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.NO_CENTER,
      },
    });
    game.events.once(Phaser.Core.Events.READY, () => {
      const data: OfficeSceneData = { world, onReady: resolve };
      game.scene.add(OfficeScene.KEY, OfficeScene, true, data);
    });
  });
}
