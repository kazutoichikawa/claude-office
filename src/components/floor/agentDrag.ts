import { bus } from '@/core/EventBus';
import type { OfficeScene } from '@/game/scenes/OfficeScene';

/** これだけ動かしたらドラッグ（それまでに離せばクリック） */
const DRAG_FROM = 5;
/** 表示枠の上下の端からこの幅（px）に入ったら、その向きに動かす */
const EDGE = 48;
/** 端での動く速さ（ドット/フレーム） */
const EDGE_SPEED = 4;

/**
 * Claude を押したときの受け付け。
 * - 動かさずに離す＝クリック（工場ではタスクを開く。オフィスでは何もしない）
 * - 動かす＝つまみ上げ、フロアの部屋の上で離すと、その部署に入れる（部署にいた Claude は移す）。部屋の外の通路で離すと、部署から外す。どちらも、離した場所に現れる。右下の出口で離すと、削除の確認を開く。工場なら、離した持ち場のステータスにする。Esc でやめる
 *
 * assign は落とす先（scene.dropAt の値）を受け取り、移せたら true。戻り値を呼ぶと受け付けをやめる。
 */
export function attachAgentDrag(wrap: HTMLElement, scene: OfficeScene, assign: (agentId: string, target: string) => Promise<boolean>): () => void {
  let stop: (() => void) | null = null;
  // Phaser は押したことを次のフレームで伝えてくる。それまでに離されていたら（素早いクリック）、すぐクリックにする
  let down = false;
  const watch = new AbortController();
  window.addEventListener('pointerdown', () => { down = true; }, { signal: watch.signal, capture: true });
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { down = false; }, { signal: watch.signal, capture: true });

  const off = bus.on('agent:press', ({ agentId, sessionId, clientX, clientY }) => {
    stop?.();
    const agent = scene.agents.get(agentId);
    if (!agent || agent.leaving) return;
    if (!down) return bus.emit('agent:click', { agentId, sessionId });
    const ac = new AbortController();
    const at = { x: clientX, y: clientY };
    let dragging = false;

    /** 画面上の位置 → フロアの中の位置。表示枠の外なら inside=false */
    const locate = () => {
      const r = wrap.getBoundingClientRect();
      return {
        ...scene.toWorld((at.x - r.left) / r.width, (at.y - r.top) / r.height),
        inside: at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom,
        fromTop: at.y - r.top,
        fromBottom: r.bottom - at.y,
      };
    };

    /** 毎フレーム：カーソルについていき、落とす先を光らせる */
    const follow = () => {
      if (!dragging) return;
      if (scene.agents.get(agentId) !== agent || agent.leaving) return finish(); // 削除などでいなくなった
      let p = locate();
      if (p.inside && (p.fromTop < EDGE || p.fromBottom < EDGE)) {
        scene.scrollBy(0, p.fromTop < EDGE ? -EDGE_SPEED : EDGE_SPEED);
        p = locate();
      }
      agent.hold(p.x, p.y);
      scene.setDropZone(p.inside ? scene.dropAt(p.x, p.y) : null);
    };
    const offFrame = scene.onFrame(follow);

    const finish = () => {
      ac.abort();
      offFrame();
      scene.setDropZone(null);
      document.body.style.cursor = '';
      stop = null;
    };
    stop = () => {
      finish();
      agent.release();
    };

    const { signal } = ac;
    window.addEventListener(
      'pointermove',
      (e) => {
        at.x = e.clientX;
        at.y = e.clientY;
        if (dragging || Math.hypot(at.x - clientX, at.y - clientY) < DRAG_FROM) return;
        dragging = true;
        document.body.style.cursor = 'grabbing';
      },
      { signal },
    );
    window.addEventListener(
      'pointerup',
      (e) => {
        if (!dragging) {
          finish();
          bus.emit('agent:click', { agentId, sessionId });
          return;
        }
        at.x = e.clientX;
        at.y = e.clientY;
        follow();
        const target = scene.dropZone;
        finish();
        if (target === scene.homeOf(agent)) return scene.land(agent); // 同じ部屋・持ち場の中で動かしただけ
        if (!target) return agent.release();
        // 入れ終わるまでつまんだまま待ち、だめなら元の場所へ帰す
        scene.drop(agent, target);
        void assign(agentId, target).then((ok) => {
          // 工場では同じ Claude が次の持ち場へ歩くので、離す。オフィスでは入れ替わる（dropped は、入れ替えた useOfficeScene が消す）
          if (ok && !agent.job) return;
          scene.dropped = null;
          agent.release();
        });
      },
      { signal },
    );
    window.addEventListener('pointercancel', () => stop?.(), { signal });
    window.addEventListener('blur', () => stop?.(), { signal });
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape' || !dragging) return;
        e.preventDefault();
        stop?.();
      },
      { signal },
    );
  });

  return () => {
    off();
    watch.abort();
    stop?.();
  };
}
