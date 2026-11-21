import type { Product } from '../domain/types';
import type { ZoneLayout } from '../game/world/officeLayout';
import { obsidianFolderUrl } from '../domain/rules';
import { el } from './dom';

export interface BookshelfDeps {
  zone(zoneId: string): ZoneLayout | undefined;
  /** 画面の最新のプロダクト */
  products(): Product[];
  /** 閉じたときにフォーカスを戻す本棚のボタン */
  shelfButton(zoneId: string): HTMLElement | undefined;
}

/**
 * 部署の本棚パネル。部屋の本棚を押すとそばに浮かぶ（モーダルにしない）。
 * プロダクト名を押すと Obsidian でその資料フォルダを開く。見出しをつかんで動かせ、× か Esc で閉じる。
 * 同時に開くのは1つで、別の部署の本棚を押すと中身が入れ替わる。
 */
export class Bookshelf {
  private readonly panel: HTMLElement;
  private readonly title: HTMLElement;
  private readonly list: HTMLUListElement;
  private zoneId: string | null = null;

  constructor(private readonly deps: BookshelfDeps) {
    this.panel = el('section', 'shelfp');
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-modal', 'false');
    this.panel.setAttribute('aria-labelledby', 'shelfp-title');
    this.panel.hidden = true;
    this.panel.tabIndex = -1;

    const head = el('header', 'shelfph');
    this.title = el('h2', 'shelfpt');
    this.title.id = 'shelfp-title';
    const close = el('button', 'shelfpx', '×');
    close.type = 'button';
    close.setAttribute('aria-label', '本棚を閉じる');
    close.onclick = () => this.close();
    head.append(this.title, close);
    this.list = el('ul', 'shelfpl');
    this.panel.append(head, this.list);
    document.body.append(this.panel);

    this.enableDrag(head);
    this.panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      }
    });
  }

  get openZoneId(): string | null {
    return this.zoneId;
  }

  /** 部署の本棚を開く（開いていれば中身を入れ替える）。anchor のそばに出す */
  open(zoneId: string, anchor: HTMLElement): void {
    const wasOpen = !this.panel.hidden;
    this.zoneId = zoneId;
    if (!this.render()) return;
    this.panel.hidden = false;
    if (!wasOpen) this.placeNear(anchor);
    (this.list.querySelector<HTMLElement>('button:not(:disabled)') ?? this.panel).focus();
  }

  /** プロダクト・部署名の変更や部署の削除のあとに描き直す（部署が無くなったら閉じる） */
  refresh(): void {
    if (this.zoneId && !this.panel.hidden) this.render();
  }

  close(): void {
    if (this.panel.hidden) return;
    const zoneId = this.zoneId;
    const hadFocus = this.panel.contains(document.activeElement);
    this.panel.hidden = true;
    this.zoneId = null;
    if (hadFocus && zoneId) this.deps.shelfButton(zoneId)?.focus();
  }

  /** 中身を描く。部署が無ければ閉じて false */
  private render(): boolean {
    const zone = this.zoneId ? this.deps.zone(this.zoneId) : undefined;
    if (!zone) {
      this.close();
      return false;
    }
    this.panel.style.setProperty('--zc', zone.dept.color);
    this.title.textContent = `📚 ${zone.dept.name}の本棚`;
    const products = this.deps.products().filter((p) => p.departmentId === zone.dept.id);
    if (!products.length) {
      this.list.replaceChildren(el('li', 'shelfpempty', 'プロダクトはありません'));
      return true;
    }
    this.list.replaceChildren(
      ...products.map((p) => {
        const li = el('li');
        const b = el('button', 'shelfpi');
        b.type = 'button';
        const text = el('span', 'shelfptext');
        text.append(el('span', 'shelfpn', p.name), el('span', 'shelfpp', p.docPath ?? 'パス未設定'));
        b.append(el('span', 'shelfpic', p.icon), text);
        if (p.docPath) {
          const docPath = p.docPath;
          b.title = 'Obsidian で資料フォルダを開く';
          b.onclick = () => { window.location.href = obsidianFolderUrl(docPath); };
        } else {
          b.disabled = true;
          b.title = 'プロダクトの編集で資料フォルダを設定してください';
        }
        li.append(b);
        return li;
      }),
    );
    return true;
  }

  /** 本棚のボタンの右（入らなければ左）に出し、画面の中に収める */
  private placeNear(anchor: HTMLElement): void {
    const a = anchor.getBoundingClientRect();
    const w = this.panel.offsetWidth;
    const gap = 8;
    let left = a.right + gap;
    if (left + w > window.innerWidth - gap) left = a.left - gap - w;
    this.moveTo(left, a.top);
  }

  private moveTo(left: number, top: number): void {
    const { offsetWidth: w, offsetHeight: h } = this.panel;
    const gap = 8;
    const x = Math.min(Math.max(gap, left), Math.max(gap, window.innerWidth - w - gap));
    const y = Math.min(Math.max(gap, top), Math.max(gap, window.innerHeight - h - gap));
    this.panel.style.left = `${x}px`;
    this.panel.style.top = `${y}px`;
  }

  /** 見出しをつかんで動かす（× ボタンの上では始めない） */
  private enableDrag(handle: HTMLElement): void {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      const start = this.panel.getBoundingClientRect();
      const dx = e.clientX - start.left;
      const dy = e.clientY - start.top;
      handle.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => this.moveTo(ev.clientX - dx, ev.clientY - dy);
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });
  }
}
