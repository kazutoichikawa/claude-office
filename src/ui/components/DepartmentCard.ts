import type { ZoneLayout } from '../../game/world/officeLayout';
import { DEPARTMENT_NAME_MAX, SEATS_PER_DEPARTMENT, validateDepartmentName } from '../../domain/rules';
import { STATE_LOOK } from '../../domain/sessionState';
import type { AgentState, Product } from '../../domain/types';
import { el } from '../dom';
import { ProductCard } from './ProductCard';

/** 部署名の保存処理。成功なら保存後の名前、失敗ならエラーメッセージを返す */
export type RenameHandler = (zoneId: string, name: string) => Promise<{ ok: true; name: string } | { ok: false; error: string }>;

export interface DepartmentCardHandlers {
  onRename: RenameHandler;
  /** 部署名（タイトル）→ 部署の詳細（Claude のプロジェクト） */
  onDetail: (zoneId: string, opener: HTMLElement) => void;
  /** 右上の × → 部署の削除 */
  onDelete: (zoneId: string, opener: HTMLElement) => void;
  /** ＋ セッションを追加 */
  onAddSession: (zoneId: string, opener: HTMLElement) => void;
  /** ⛓ フロー → フローの編集 */
  onFlow: (zoneId: string, opener: HTMLElement) => void;
  /** 並び替え（今ある部署の ID をすべて、新しい順に）。保存できたら true */
  onReorder: (ids: string[]) => Promise<boolean>;
  /** Claude の一覧の1人 → Claude メニュー */
  onAgent: (agentId: string, opener: HTMLElement) => void;
  /** プロダクト → プロダクトの詳細 */
  onProduct: (productId: string, opener: HTMLElement) => void;
  /** ＋ プロダクトを追加 */
  onAddProduct: (zoneId: string, opener: HTMLElement) => void;
}

export interface CardAgent {
  id: string;
  name: string;
  state: AgentState;
}

/**
 * 部署カード1枚。部署名を押すと部署の詳細、✎ で名前をその場で変更、右上の × で削除。
 * 下に依頼文・部署のプロダクト・Claude（セッション）の一覧と、それぞれの「＋ 追加」
 */
export class DepartmentCard {
  readonly el: HTMLDivElement;
  readonly zoneId: string;
  /** 並び替えのつまみ（ドラッグ、または ← → キー） */
  readonly handle: HTMLButtonElement;
  private readonly name: HTMLButtonElement;
  private readonly edit: HTMLButtonElement;
  private readonly del: HTMLButtonElement;
  private readonly addSession: HTMLButtonElement;
  private readonly count: HTMLSpanElement;
  private readonly req: HTMLDivElement;
  private readonly agents: HTMLUListElement;
  private readonly productCount: HTMLSpanElement;
  private readonly products: HTMLUListElement;

  constructor(zone: ZoneLayout, private readonly handlers: DepartmentCardHandlers) {
    const { dept } = zone;
    this.zoneId = dept.id;
    this.el = el('div', 'zc');
    this.el.style.setProperty('--zc', dept.color);

    const head = el('div', 'zn');
    this.handle = el('button', 'zgrip', '⠿');
    this.handle.type = 'button';
    this.handle.draggable = true;
    this.handle.title = 'ドラッグで並び替え（← → キーでも動かせます）';
    this.handle.dataset.zoneId = this.zoneId;
    const title = el('b');
    // 部署名を押す → 部署の詳細（Claude のプロジェクトを開く）
    this.name = el('button', 'zname', dept.name);
    this.name.type = 'button';
    this.name.title = '部署の詳細をみる';
    this.name.onclick = () => handlers.onDetail(this.zoneId, this.name);
    this.edit = el('button', 'zedit', '✎');
    this.edit.type = 'button';
    this.edit.title = '部署名を変更';
    this.edit.onclick = () => this.beginEdit();
    title.append(el('i', 'zcode', zone.code), this.name, this.edit);
    this.count = el('span', 'zcount');
    this.del = el('button', 'zdel', '×');
    this.del.type = 'button';
    this.del.title = '部署を削除';
    this.del.setAttribute('aria-haspopup', 'dialog');
    this.del.onclick = () => handlers.onDelete(this.zoneId, this.del);
    head.append(this.handle, title, this.count, this.del);

    this.req = el('div', 'zr');
    this.agents = el('ul', 'zagents');
    this.agents.setAttribute('aria-label', `${dept.name}の Claude`);

    // 部署のプロダクト
    const prod = el('section', 'zprod');
    const prodHead = el('h3', 'zprodh', 'プロダクト');
    this.productCount = el('span', 'pcount');
    prodHead.append(this.productCount);
    this.products = el('ul', 'pitems');
    this.products.setAttribute('aria-label', `${dept.name}のプロダクト`);
    const addProduct = el('button', 'padd');
    addProduct.type = 'button';
    addProduct.setAttribute('aria-haspopup', 'dialog');
    addProduct.dataset.zoneId = this.zoneId;
    addProduct.textContent = '＋ プロダクトを追加';
    addProduct.onclick = () => handlers.onAddProduct(this.zoneId, addProduct);
    prod.append(prodHead, this.products, addProduct);

    this.addSession = el('button', 'padd', '＋ セッションを追加');
    this.addSession.type = 'button';
    this.addSession.setAttribute('aria-haspopup', 'dialog');
    this.addSession.onclick = () => handlers.onAddSession(this.zoneId, this.addSession);

    const flow = el('button', 'padd pflow', '⛓ フロー（セッションをつないでスキルを順に実行）');
    flow.type = 'button';
    flow.setAttribute('aria-haspopup', 'dialog');
    flow.onclick = () => handlers.onFlow(this.zoneId, flow);

    this.el.append(head, this.req, prod, this.agents, this.addSession, flow);
    this.setName(dept.name);
    this.setProducts([]);
  }

  setName(name: string): void {
    this.name.textContent = name;
    this.name.setAttribute('aria-label', `${name}の詳細をみる`);
    this.handle.setAttribute('aria-label', `${name}を並び替え（← → キーで移動）`);
    this.edit.setAttribute('aria-label', `${name}の名前を変更`);
    this.del.setAttribute('aria-label', `${name}を削除`);
  }

  setCount(n: number): void {
    this.count.textContent = `Claude ×${n}`;
    const full = n >= SEATS_PER_DEPARTMENT;
    this.addSession.disabled = full;
    this.addSession.textContent = full ? `満席です（${SEATS_PER_DEPARTMENT}席）` : '＋ セッションを追加';
  }

  setRequest(text: string): void {
    this.req.textContent = `依頼:「${text}」`;
  }

  /** この部署のプロダクト */
  setProducts(products: Product[]): void {
    this.productCount.textContent = String(products.length);
    if (!products.length) {
      this.products.replaceChildren(el('li', 'pempty', 'プロダクトはありません'));
      return;
    }
    this.products.replaceChildren(...products.map((p) => new ProductCard(p, this.handlers.onProduct).el));
  }

  /** 部署の Claude の一覧（状態つき）。押すと Claude のメニュー（作業を確認する）を開く */
  setAgents(agents: CardAgent[]): void {
    this.agents.replaceChildren(
      ...agents.map((a) => {
        const li = el('li');
        const b = el('button', 'zagent');
        b.type = 'button';
        b.setAttribute('aria-haspopup', 'dialog');
        const look = STATE_LOOK[a.state];
        b.title = look.label;
        b.setAttribute('aria-label', `${a.name}（${look.label}）`);
        b.dataset.state = a.state;
        const dot = el('i', 'dot');
        dot.style.background = a.state === 'unlinked' ? 'transparent' : look.color;
        if (a.state === 'unlinked') dot.style.boxShadow = `inset 0 0 0 1.5px ${look.color}`;
        b.append(dot, document.createTextNode(a.name), el('span', 'zstate', look.label));
        b.onclick = () => this.handlers.onAgent(a.id, b);
        li.append(b);
        return li;
      }),
    );
  }

  /** 部署名をその場で編集する（Enter・外をクリックで保存、Esc で取り消し） */
  private beginEdit(): void {
    if (this.name.hidden) return;
    const before = this.name.textContent ?? '';
    const input = el('input', 'zinput');
    input.type = 'text';
    input.value = before;
    input.maxLength = DEPARTMENT_NAME_MAX;
    input.setAttribute('aria-label', '部署名');
    const err = el('span', 'zerr');
    err.setAttribute('role', 'alert');
    this.name.hidden = true;
    this.edit.hidden = true;
    this.name.after(input, err);
    input.focus();
    input.select();

    // editing → saving → closed。閉じた後の blur（input を消したときにも発火する）で保存しないようにする
    let state: 'editing' | 'saving' | 'closed' = 'editing';
    const showError = (msg: string) => {
      err.textContent = msg;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    };
    const close = (name: string) => {
      if (state === 'closed') return;
      state = 'closed';
      input.remove();
      err.remove();
      this.setName(name);
      this.name.hidden = false;
      this.edit.hidden = false;
      this.edit.focus();
    };
    const commit = async () => {
      if (state !== 'editing') return;
      const check = validateDepartmentName(input.value);
      if (!check.ok) return showError(check.error);
      if (check.name === before) return close(before);
      state = 'saving';
      input.disabled = true;
      const res = await this.handlers.onRename(this.zoneId, check.name);
      state = 'editing';
      if (res.ok) return close(res.name);
      input.disabled = false;
      showError(res.error);
    };
    input.onkeydown = (e) => {
      if (e.isComposing) return; // 日本語入力の変換確定の Enter は無視
      if (e.key === 'Enter') { e.preventDefault(); void commit(); }
      if (e.key === 'Escape' && state === 'editing') { e.preventDefault(); close(before); }
    };
    input.oninput = () => { err.textContent = ''; input.removeAttribute('aria-invalid'); };
    // 外をクリックしたら保存。ただし不正な入力なら破棄して元に戻す（入力欄に閉じ込めない）
    input.onblur = () => {
      if (state !== 'editing') return;
      if (validateDepartmentName(input.value).ok) void commit();
      else close(before);
    };
  }
}
