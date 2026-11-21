import type { Product } from '../../domain/types';
import { el } from '../dom';

/** プロダクト1件（アイコン・名前・説明）。押すとプロダクトの詳細を開く */
export class ProductCard {
  readonly el: HTMLLIElement;

  constructor(product: Product, onOpen: (productId: string, opener: HTMLElement) => void) {
    this.el = el('li');
    const b = el('button', 'pbtn');
    b.type = 'button';
    b.setAttribute('aria-haspopup', 'dialog');
    b.dataset.productId = product.id;
    const box = el('div');
    box.append(el('div', 'pn', product.name));
    if (product.description) box.append(el('div', 'pd', product.description));
    b.append(el('div', 'pic', product.icon), box);
    b.onclick = () => onOpen(product.id, b);
    this.el.append(b);
  }
}
