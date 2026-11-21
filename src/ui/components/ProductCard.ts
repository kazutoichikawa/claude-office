import type { Product } from '../../domain/types';
import { el } from '../dom';

/** プロダクト1件（アイコン・名前・説明） */
export class ProductCard {
  readonly el: HTMLLIElement;

  constructor(product: Product) {
    this.el = el('li');
    const box = el('div');
    box.append(el('div', 'pn', product.name), el('div', 'pd', product.description));
    this.el.append(el('div', 'pic', product.icon), box);
  }
}
