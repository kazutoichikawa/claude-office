import type { Agent } from '../game/objects/Agent';
import type { OfficeScene } from '../game/scenes/OfficeScene';
import { furnitureRect } from '../game/world/officeLayout';

interface AgentUI {
  root: HTMLDivElement;
  emote: HTMLDivElement;
  name: HTMLSpanElement;
}

/**
 * キャンバスの上に重ねる DOM（部署の看板・名札・絵文字吹き出し・トースト）。
 * 文字はドット絵の解像度に縛られないよう DOM で描き、--u（1ドットあたりの px）で拡縮する。
 */
export class Overlay {
  private items = new Map<string, AgentUI>();
  private bubbleHandler: ((agentId: string, el: HTMLElement) => void) | null = null;
  private zoneLabels: { el: HTMLElement; x: number; y: number }[] = [];
  private scrollbars!: { v: { track: HTMLElement; thumb: HTMLElement }; h: { track: HTMLElement; thumb: HTMLElement } };
  private zoneNames = new Map<string, Text>();
  /** 部屋の本棚の絵に重ねる透明なボタン（押すと本棚パネル） */
  private shelves: { el: HTMLButtonElement; zoneId: string; x: number; y: number; w: number; h: number }[] = [];
  private shelfHandler: ((zoneId: string, el: HTMLElement) => void) | null = null;
  private toastEl: HTMLElement;
  private toastTimer = 0;

  constructor(private readonly root: HTMLElement, wrap: HTMLElement, private readonly scene: OfficeScene) {
    this.toastEl = root.querySelector('.toast')!;
    this.updateUnit = () => wrap.style.setProperty('--u', ((wrap.clientWidth / this.scene.world.view.width) * this.scene.zoom).toFixed(3));
    new ResizeObserver(this.updateUnit).observe(wrap);
    this.scrollbars = this.mountScrollbars();
    this.mountZoneLabels();
    scene.onFrame(() => this.sync());
  }

  private readonly updateUnit: () => void;

  /** 部署の増減でオフィスの形が変わったあとに、看板と文字の大きさを組み直す */
  relayout(): void {
    this.zoneLabels.forEach((l) => l.el.remove());
    this.zoneLabels = [];
    this.shelves.forEach((s) => s.el.remove());
    this.shelves = [];
    this.zoneNames.clear();
    this.mountZoneLabels();
    this.updateUnit();
    this.sync();
  }

  /** オフィス全体の座標 → 表示枠の中の位置（%）。表示枠のスクロール分をずらす */
  /** オフィス全体の矩形 → 表示枠の中の位置と大きさ（%） */
  private pctRect(x: number, y: number, w: number, h: number) {
    const { width, height } = this.scene.visibleSize;
    return { ...this.pct(x, y), width: `${((w / width) * 100).toFixed(2)}%`, height: `${((h / height) * 100).toFixed(2)}%` };
  }

  private pct(x: number, y: number): { left: string; top: string } {
    const { width, height } = this.scene.visibleSize;
    const s = this.scene.scrollPos;
    return { left: `${(((x - s.x) / width) * 100).toFixed(2)}%`, top: `${(((y - s.y) / height) * 100).toFixed(2)}%` };
  }

  /** 表示枠より広いときだけ出す細いスクロールバー（縦・横） */
  private mountScrollbars() {
    const make = (cls: string) => {
      const track = document.createElement('div');
      track.className = `sbar ${cls}`;
      const thumb = document.createElement('i');
      track.append(thumb);
      this.root.append(track);
      return { track, thumb };
    };
    return { v: make('v'), h: make('h') };
  }

  private syncScrollbars(): void {
    const { width: W, height: H } = this.scene.world;
    const view = this.scene.visibleSize;
    const s = this.scene.scrollPos;
    const { v, h } = this.scrollbars;
    v.track.hidden = H <= view.height;
    h.track.hidden = W <= view.width;
    if (!v.track.hidden) {
      v.thumb.style.height = `${(view.height / H) * 100}%`;
      v.thumb.style.top = `${(s.y / H) * 100}%`;
    }
    if (!h.track.hidden) {
      h.thumb.style.width = `${(view.width / W) * 100}%`;
      h.thumb.style.left = `${(s.x / W) * 100}%`;
    }
  }

  private mountZoneLabels(): void {
    for (const z of this.scene.world.zones) {
      const lb = document.createElement('div');
      lb.className = 'zlabel';
      lb.style.setProperty('--zc', z.dept.color);
      this.zoneLabels.push({ el: lb, x: z.ox + 6, y: z.oy + 3 });
      const code = document.createElement('i');
      code.textContent = z.code;
      const name = document.createTextNode(z.dept.name);
      this.zoneNames.set(z.dept.id, name);
      lb.append(code, name);
    }
    const [sx, sy, sw, sh] = furnitureRect('shelf', 0);
    for (const z of this.scene.world.zones) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'shelf';
      b.setAttribute('aria-haspopup', 'dialog');
      b.dataset.zoneId = z.dept.id;
      this.setShelfLabel(b, z.dept.name);
      b.onclick = () => this.shelfHandler?.(z.dept.id, b);
      this.shelves.push({ el: b, zoneId: z.dept.id, x: z.ox + sx, y: z.oy + sy, w: sw, h: sh });
    }
    // 名札・吹き出しより下に重なるよう、スクロールバーのすぐ後ろに並べる（本棚 → 看板の順）
    this.scrollbars.h.track.after(...this.shelves.map((s) => s.el), ...this.zoneLabels.map((l) => l.el));
  }

  private ensure(agent: Agent): AgentUI {
    let ui = this.items.get(agent.id);
    if (ui) return ui;
    const root = document.createElement('div');
    root.className = 'av';
    // 吹き出しはボタン：押すと紐づいたセッションへ（onBubbleClick）
    const emote = document.createElement('div');
    emote.className = 'em';
    emote.setAttribute('role', 'button');
    emote.tabIndex = 0;
    emote.setAttribute('aria-label', `${agent.name}のセッションを開く`);
    emote.title = 'セッションを開く';
    const activate = () => this.bubbleHandler?.(agent.id, emote);
    emote.addEventListener('click', activate);
    emote.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    });
    const tag = document.createElement('div');
    tag.className = 'tag';
    const dot = document.createElement('i');
    dot.className = 'dot';
    const name = document.createElement('span');
    name.textContent = agent.name;
    tag.append(dot, name);
    root.append(emote, tag);

    this.root.append(root);
    ui = { root, emote, name };
    this.items.set(agent.id, ui);
    return ui;
  }

  /** 毎フレーム：名札を Claude の位置に追従させ、退席した Claude の DOM を消す */
  private sync(): void {
    for (const [id, ui] of this.items) {
      if (!this.scene.agents.has(id)) {
        ui.root.remove();
        this.items.delete(id);
      }
    }
    this.scene.agents.forEach((a) => {
      const ui = this.ensure(a);
      Object.assign(ui.root.style, this.pct(a.x, a.y - 12));
    });
    for (const l of this.zoneLabels) Object.assign(l.el.style, this.pct(l.x, l.y));
    for (const s of this.shelves) Object.assign(s.el.style, this.pctRect(s.x, s.y, s.w, s.h));
    this.syncScrollbars();
    if (this.scene.zoom !== this.lastZoom) {
      this.lastZoom = this.scene.zoom;
      this.updateUnit(); // 拡大率に合わせて文字の大きさも変える
    }
  }

  private lastZoom = 1;

  /** 名札の名前を変える */
  setAgentName(agent: Agent): void {
    const ui = this.ensure(agent);
    ui.name.textContent = agent.name;
    ui.emote.setAttribute('aria-label', `${agent.name}のセッションを開く`);
  }

  /** 吹き出しを押したときの処理 */
  onBubbleClick(fn: (agentId: string, el: HTMLElement) => void): void {
    this.bubbleHandler = fn;
  }

  setZoneName(zoneId: string, name: string): void {
    const t = this.zoneNames.get(zoneId);
    if (t) t.data = name;
    const shelf = this.shelves.find((s) => s.zoneId === zoneId);
    if (shelf) this.setShelfLabel(shelf.el, name);
  }

  /** 本棚を押したときの処理 */
  onBookshelfClick(fn: (zoneId: string, el: HTMLElement) => void): void {
    this.shelfHandler = fn;
  }

  /** 部署の本棚のボタン（本棚パネルを閉じたときのフォーカスの戻り先） */
  shelfButton(zoneId: string): HTMLButtonElement | undefined {
    return this.shelves.find((s) => s.zoneId === zoneId)?.el;
  }

  private setShelfLabel(b: HTMLButtonElement, deptName: string): void {
    b.title = `${deptName}の本棚（資料）`;
    b.setAttribute('aria-label', `${deptName}の本棚（資料）を開く`);
  }

  emote(agent: Agent, emoji: string | null, variant?: 'alert'): void {
    const e = this.ensure(agent).emote;
    e.classList.toggle('alert', variant === 'alert');
    if (!emoji) {
      e.style.display = 'none';
      e.textContent = '';
      return;
    }
    e.textContent = emoji;
    e.style.display = 'block';
    e.classList.remove('pop');
    void e.offsetWidth;
    e.classList.add('pop');
  }

  toast(text: string): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), 2200);
  }
}
