import type { Product } from '../../domain/types';
import type { ZoneLayout } from '../../game/world/officeLayout';
import { el } from '../dom';
import { DepartmentCard, type CardAgent, type DepartmentCardHandlers } from './DepartmentCard';

/**
 * フロアの下に並ぶ部署カードの一覧と、最後の「部署を追加」。部署が増減したら render で並べ直す。
 * カードの ⠿ をドラッグする（または ← → キー）と並び替え、フロアの部屋も同じ順に並ぶ
 */
export class DepartmentCardList {
  readonly el: HTMLDivElement;
  private cards = new Map<string, DepartmentCard>();
  /** 部署ごとの依頼文（並べ直しても消えないように覚えておく） */
  private requests = new Map<string, string>();
  /** 全部署のプロダクト（並べ直したときに各カードへ配り直す） */
  private products: Product[] = [];
  /** 一覧の最後の「部署を追加」。並べ直しても同じボタンを使い、フォーカスを失わないようにする */
  private readonly addButton: HTMLButtonElement;
  /** ドラッグ中のカード */
  private dragging: DepartmentCard | null = null;
  /** 並び替えを保存しているあいだは、次の並び替えを受け付けない */
  private saving = false;

  constructor(
    zones: ZoneLayout[],
    private readonly handlers: DepartmentCardHandlers,
    onAddDepartment: (opener: HTMLElement) => void,
  ) {
    this.el = el('div', 'zones');
    const add = el('button', 'zc zadd');
    add.type = 'button';
    add.setAttribute('aria-haspopup', 'dialog');
    add.append(el('span', 'zaddicon', '＋'), el('span', undefined, '部署を追加'));
    add.onclick = () => onAddDepartment(add);
    this.addButton = add;
    this.el.append(add);
    this.el.addEventListener('dragover', (e) => this.onDragOver(e));
    this.el.addEventListener('drop', (e) => this.onDrop(e));
    this.render(zones);
  }

  /** 部署の一覧からカードを作り直す。人数・Claude の一覧は呼び出し側が setCount / setAgents で入れ直す */
  render(zones: ZoneLayout[]): void {
    const ids = new Set(zones.map((z) => z.dept.id));
    for (const id of [...this.requests.keys()]) if (!ids.has(id)) this.requests.delete(id);
    this.cards.forEach((c) => c.el.remove());
    this.cards.clear();
    for (const z of zones) {
      const card = new DepartmentCard(z, this.handlers);
      this.attachReorder(card);
      const text = this.requests.get(z.dept.id);
      if (text !== undefined) card.setRequest(text);
      card.setProducts(this.productsOf(z.dept.id));
      this.cards.set(z.dept.id, card);
    }
    // 「部署を追加」は外さずに、その前にカードを入れる（押した直後のフォーカスを保つ）
    this.addButton.before(...[...this.cards.values()].map((c) => c.el));
  }

  // ---------- 並び替え ----------

  private order(): string[] {
    return [...this.cards.keys()];
  }

  private attachReorder(card: DepartmentCard): void {
    const { handle } = card;
    handle.addEventListener('dragstart', (e) => {
      if (this.saving) return e.preventDefault();
      this.dragging = card;
      card.el.classList.add('dragging');
      e.dataTransfer?.setData('text/plain', card.zoneId);
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setDragImage(card.el, 24, 16);
      }
    });
    handle.addEventListener('dragend', () => {
      card.el.classList.remove('dragging');
      this.clearDropMarks();
      this.dragging = null;
    });
    // ← ↑ で前へ、→ ↓ で後ろへ
    handle.addEventListener('keydown', (e) => {
      const delta = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
      if (!delta) return;
      e.preventDefault();
      const ids = this.order();
      const i = ids.indexOf(card.zoneId);
      const j = i + delta;
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      void this.commit(ids, card.zoneId);
    });
  }

  /** ドラッグ中のカードを、ポインタの下のカードの前後どちらに入れるか */
  private dropTarget(e: DragEvent): { card: DepartmentCard; after: boolean } | null {
    const target = (e.target as HTMLElement | null)?.closest('.zc');
    const card = [...this.cards.values()].find((c) => c.el === target);
    if (!card || card === this.dragging) return null;
    const r = card.el.getBoundingClientRect();
    return { card, after: e.clientX > r.left + r.width / 2 };
  }

  private onDragOver(e: DragEvent): void {
    if (!this.dragging) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    this.clearDropMarks();
    const t = this.dropTarget(e);
    if (t) t.card.el.classList.add(t.after ? 'drop-after' : 'drop-before');
  }

  private onDrop(e: DragEvent): void {
    const moving = this.dragging;
    if (!moving) return;
    e.preventDefault();
    const t = this.dropTarget(e);
    this.clearDropMarks();
    if (!t) return;
    const ids = this.order().filter((id) => id !== moving.zoneId);
    ids.splice(ids.indexOf(t.card.zoneId) + (t.after ? 1 : 0), 0, moving.zoneId);
    void this.commit(ids, moving.zoneId);
  }

  private clearDropMarks(): void {
    this.cards.forEach((c) => c.el.classList.remove('drop-before', 'drop-after'));
  }

  /** 並び順が変わっていれば保存する（保存後は呼び出し側が render で並べ直す）。動かしたカードのつまみにフォーカスを戻す */
  private async commit(ids: string[], movedZoneId: string): Promise<void> {
    if (this.saving || ids.join() === this.order().join()) return;
    this.saving = true;
    this.el.classList.add('busy');
    try {
      await this.handlers.onReorder(ids);
    } finally {
      this.saving = false;
      this.el.classList.remove('busy');
      this.cards.get(movedZoneId)?.handle.focus();
    }
  }

  /** プロダクトを部署ごとに分けて、各カードに表示する */
  setProducts(products: Product[]): void {
    this.products = products;
    this.cards.forEach((c, zoneId) => c.setProducts(this.productsOf(zoneId)));
  }

  private productsOf(zoneId: string): Product[] {
    return this.products.filter((p) => p.departmentId === zoneId);
  }

  setName(zoneId: string, name: string): void {
    this.cards.get(zoneId)?.setName(name);
  }

  setAgents(zoneId: string, agents: CardAgent[]): void {
    this.cards.get(zoneId)?.setAgents(agents);
  }

  setCount(zoneId: string, n: number): void {
    this.cards.get(zoneId)?.setCount(n);
  }

  setRequest(zoneId: string, text: string): void {
    this.requests.set(zoneId, text);
    this.cards.get(zoneId)?.setRequest(text);
  }
}
