import type { Product } from '../../domain/types';
import type { ZoneLayout } from '../../game/world/officeLayout';
import { el } from '../dom';
import { DepartmentCard, type CardAgent, type DepartmentCardHandlers } from './DepartmentCard';

/** フロアの下に並ぶ部署カードの一覧と、最後の「部署を追加」。部署が増減したら render で並べ直す */
export class DepartmentCardList {
  readonly el: HTMLDivElement;
  private cards = new Map<string, DepartmentCard>();
  /** 部署ごとの依頼文（並べ直しても消えないように覚えておく） */
  private requests = new Map<string, string>();
  /** 全部署のプロダクト（並べ直したときに各カードへ配り直す） */
  private products: Product[] = [];
  /** 一覧の最後の「部署を追加」。並べ直しても同じボタンを使い、フォーカスを失わないようにする */
  private readonly addButton: HTMLButtonElement;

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
      const text = this.requests.get(z.dept.id);
      if (text !== undefined) card.setRequest(text);
      card.setProducts(this.productsOf(z.dept.id));
      this.cards.set(z.dept.id, card);
    }
    // 「部署を追加」は外さずに、その前にカードを入れる（押した直後のフォーカスを保つ）
    this.addButton.before(...[...this.cards.values()].map((c) => c.el));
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
