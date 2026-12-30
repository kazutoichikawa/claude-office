import { bus } from '../../core/EventBus';
import type { OfficeScene } from '../../game/scenes/OfficeScene';

/** これだけ動かしたらドラッグ（それまでに離せばクリック） */
const DRAG_FROM = 5;
/** 表示枠の端からこの幅（px）に入ったら、その向きに動かす */
const EDGE = 48;
/** 端での動く速さ（ドット/フレーム） */
const EDGE_SPEED = 4;

/**
 * Claude を押したときの受け付け。
 * - 動かさずに離す＝クリック（Claude のメニュー）
 * - 動かす＝つまみ上げ、フロアの部屋か部署カードの上で離すと、その部署に入れる（部署にいた Claude は移す）。Esc でやめる
 *
 * assign は部署に入れられたら true。戻り値を呼ぶと受け付けをやめる。
 */
export function attachAgentDrag(wrap: HTMLElement, scene: OfficeScene, assign: (agentId: string, zoneId: string) => Promise<boolean>): () => void {
  let stop: (() => void) | null = null;
  // Phaser は押したことを次のフレームで伝えてくる。それまでに離されていたら（素早いクリック）、すぐクリックにする
  let down = false;
  const watch = new AbortController();
  window.addEventListener('pointerdown', () => { down = true; }, { signal: watch.signal, capture: true });
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { down = false; }, { signal: watch.signal, capture: true });

  const off = bus.on('agent:press', ({ agentId, sessionId, clientX, clientY }) => {
    stop?.();
    const agent = scene.agents.get(agentId);
    if (!agent) return;
    if (!down) return bus.emit('agent:click', { agentId, sessionId });
    const ac = new AbortController();
    const at = { x: clientX, y: clientY };
    let dragging = false;
    let card: HTMLElement | null = null;

    /** 画面上の位置 → フロアの中の位置。表示枠の外なら inside=false */
    const locate = () => {
      const r = wrap.getBoundingClientRect();
      const { width, height } = scene.visibleSize;
      const s = scene.scrollPos;
      return {
        x: s.x + ((at.x - r.left) / r.width) * width,
        y: s.y + ((at.y - r.top) / r.height) * height,
        inside: at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom,
        fromTop: at.y - r.top,
        fromBottom: r.bottom - at.y,
      };
    };

    const setCard = (next: HTMLElement | null) => {
      if (card === next) return;
      card?.removeAttribute('data-drop');
      card = next;
      card?.setAttribute('data-drop', '');
    };

    /** 毎フレーム：カーソルについていき、落とす先を光らせる */
    const follow = () => {
      if (!dragging) return;
      if (scene.agents.get(agentId) !== agent) return finish(); // 削除などでいなくなった
      let p = locate();
      if (p.inside && (p.fromTop < EDGE || p.fromBottom < EDGE)) {
        scene.scrollBy(0, p.fromTop < EDGE ? -EDGE_SPEED : EDGE_SPEED);
        p = locate();
      }
      agent.hold(p.x, p.y);
      scene.setDropZone(p.inside ? (scene.zoneAt(p.x, p.y) ?? null) : null);
      const el = p.inside ? null : document.elementFromPoint(at.x, at.y);
      setCard(el?.closest<HTMLElement>('.zc[data-zone-card]') ?? null);
    };
    const offFrame = scene.onFrame(follow);

    const finish = () => {
      ac.abort();
      offFrame();
      setCard(null);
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
        const zoneId = card?.dataset.zoneCard ?? scene.dropZone;
        finish();
        if (zoneId === agent.zoneId) return agent.release(!card); // 同じ部屋の中で動かしただけ
        if (!zoneId) return agent.release();
        // 入れ終わるまでつまんだまま待ち、だめなら元の場所へ帰す
        if (!card) scene.dropped = { agentId, x: agent.x, y: agent.y };
        void assign(agentId, zoneId).then((ok) => {
          scene.dropped = null;
          if (!ok) agent.release();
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
