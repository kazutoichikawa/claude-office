import type { Product } from '../../domain/types';
import type { ZoneLayout } from '../../game/world/officeLayout';
import { el } from '../dom';
import { ProductCard } from './ProductCard';

/** プロダクト一覧。部署ごとに見出しを付けて、オフィスの並び順で表示する */
export class ProductList {
  readonly el: HTMLDivElement;
  private readonly count: HTMLSpanElement;
  private readonly list: HTMLUListElement;

  constructor() {
    this.el = el('div', 'sec prod');
    const title = el('h2', undefined, 'プロダクト一覧 ');
    this.count = el('span');
    title.append(this.count);
    this.list = el('ul', 'plist');
    this.el.append(title, this.list);
  }

  render(products: Product[], zones: ZoneLayout[]): void {
    this.list.replaceChildren(...zones.map((z) => this.group(z, products.filter((p) => p.departmentId === z.dept.id))));
    this.count.textContent = String(products.length);
  }

  /** 部署1つぶんの見出しとプロダクト */
  private group(z: ZoneLayout, mine: Product[]): HTMLLIElement {
    const group = el('li', 'pgroup');
    group.style.setProperty('--zc', z.dept.color);
    const head = el('h3', 'phead');
    head.append(el('i', 'zcode', z.code), el('span', undefined, z.dept.name), el('span', 'pcount', String(mine.length)));
    const items = el('ul', 'pitems');
    if (!mine.length) items.append(el('li', 'pempty', 'プロダクトはありません'));
    items.append(...mine.map((p) => new ProductCard(p).el));
    group.append(head, items);
    return group;
  }
}
