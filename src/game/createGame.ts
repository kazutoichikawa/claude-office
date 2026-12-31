import Phaser from 'phaser';
import { OfficeScene, RESOLUTION, type OfficeSceneData } from '@/game/scenes/OfficeScene';
import type { WorldLayout } from '@/game/world/officeLayout';

/** Phaser を起動し、OfficeScene の準備ができたら resolve する */
export function createGame(parent: HTMLElement, world: WorldLayout): Promise<OfficeScene> {
  return new Promise((resolve) => {
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent,
      width: world.width * RESOLUTION,
      height: world.height * RESOLUTION,
      backgroundColor: '#161a33',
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
