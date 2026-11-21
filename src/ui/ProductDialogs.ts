import type { LedgerKind, Product, ProductInput } from '../domain/types';
import type { ZoneLayout } from '../game/world/officeLayout';
import {
  DOC_PATH_MAX,
  formatYen,
  LEDGER_ITEM_MAX,
  obsidianFolderUrl,
  PRODUCT_DESCRIPTION_MAX,
  PRODUCT_NAME_MAX,
  validateLedgerInput,
  validateProductInput,
} from '../domain/rules';
import { el } from './dom';

type Result = { ok: true } | { ok: false; error: string };
type Row = { item: string; amount: number };

export interface ProductDialogDeps {
  zone(zoneId: string): ZoneLayout | undefined;
  /** 画面の最新のプロダクト */
  product(productId: string): Product | undefined;
  create(zoneId: string, input: ProductInput): Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  update(productId: string, input: ProductInput): Promise<Result>;
  remove(productId: string): Promise<Result>;
  addRow(kind: LedgerKind, productId: string, row: Row): Promise<Result>;
  updateRow(kind: LedgerKind, productId: string, rowId: string, row: Row): Promise<Result>;
  removeRow(kind: LedgerKind, productId: string, rowId: string): Promise<Result>;
}

const KIND = {
  costs: { name: '費用', item: '費用項目' as const },
  sales: { name: '売上', item: '売上項目' as const },
};

const sum = (rows: { amount: number }[]) => rows.reduce((t, r) => t + r.amount, 0);

/**
 * プロダクトのモーダル（1つの <dialog> を中身を入れ替えて使う）。
 *
 * - 詳細：名前・詳細・URL・資料（Obsidian で開く）・目標売上・費用合計・売上合計（合計を押すと内訳）・編集・削除
 * - 内訳：費用／売上実績の行の一覧。1行ずつ追加・編集・削除し、そのたびに保存する
 */
export class ProductDialogs {
  private dlg: HTMLDialogElement;
  private body: HTMLDivElement;
  /**
   * 閉じたときにフォーカスを戻す先（プロダクトのボタン、無ければ部署の「＋ プロダクトを追加」）。
   * 保存のたびに部署カードが描き直されてボタンが作り直されるので、要素ではなく ID で覚えて閉じるときに探す。
   */
  private returnTo: { zoneId: string; productId?: string } | null = null;
  /** 閉じるたびに増える。保存を待つあいだに閉じられたら、終わっても開き直さない */
  private closedCount = 0;

  constructor(private readonly deps: ProductDialogDeps) {
    this.dlg = el('dialog', 'dlg pdlg');
    this.dlg.setAttribute('aria-labelledby', 'pdlg-title');
    this.body = el('div', 'dbody');
    this.dlg.append(this.body);
    document.body.append(this.dlg);
    this.dlg.addEventListener('click', (e) => { if (e.target === this.dlg) this.close(); });
    this.dlg.addEventListener('close', () => {
      this.closedCount++;
      this.focusReturnTarget();
      this.returnTo = null;
    });
  }

  close(): void {
    if (this.dlg.open) this.dlg.close();
  }

  // ---------- 詳細 ----------

  openDetail(productId: string, opener?: HTMLElement, error?: string): void {
    const p = this.deps.product(productId);
    const zone = p && this.deps.zone(p.departmentId);
    if (!p || !zone) return this.close();
    if (opener || this.returnTo) this.returnTo = { zoneId: zone.dept.id, productId: p.id };

    const head = this.header(zone, 'プロダクトの詳細');
    const title = el('div', 'pdtitle');
    const name = el('h3', 'pdname');
    name.append(el('span', 'pdicon', p.icon), document.createTextNode(p.name));
    const edit = el('button', 'dbtn', '編集');
    edit.type = 'button';
    edit.onclick = () => this.openForm(zone.dept.id, p.id);
    title.append(name, edit);

    const parts: HTMLElement[] = [head, title];
    if (p.description) parts.push(el('p', 'pddesc', p.description));

    const facts = el('dl', 'pdfacts');
    const fact = (label: string, value: HTMLElement | string) => {
      const dd = el('dd');
      dd.append(value);
      facts.append(el('dt', undefined, label), dd);
    };
    if (p.url) {
      const a = el('a', 'pdurl', p.url);
      a.href = p.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      fact('URL', a);
    }
    if (p.docPath) {
      const box = el('div', 'pddoc');
      const open = el('button', 'dbtn', '📂 資料を見る');
      open.type = 'button';
      open.title = 'Obsidian で資料フォルダを開く';
      const docPath = p.docPath;
      open.onclick = () => { window.location.href = obsidianFolderUrl(docPath); };
      box.append(el('span', 'pddocpath', docPath), open);
      fact('資料', box);
    }
    fact('目標売上', formatYen(p.targetRevenue));
    parts.push(facts);

    const totals = el('div', 'dmenu');
    const total = (kind: LedgerKind) => {
      const rows = p[kind];
      const b = el('button', 'ditem pdtotal');
      b.type = 'button';
      const text = el('span', 'dtext');
      text.append(el('span', 'dlabel', `${KIND[kind].name}合計`), el('span', 'dsub', `${rows.length}件・押すと内訳`));
      b.append(text, el('span', 'pdamount', formatYen(sum(rows))), el('span', 'pdchev', '›'));
      b.onclick = () => this.openLedger(kind, p.id);
      return b;
    };
    const costs = total('costs');
    totals.append(costs, total('sales'));
    parts.push(totals, this.errorLine(error));

    const foot = el('div', 'dfoot');
    const del = el('button', 'dbtn danger', '削除');
    del.type = 'button';
    del.onclick = () => this.openDeleteConfirm(p.id);
    const close = el('button', 'dbtn', '閉じる');
    close.type = 'button';
    close.onclick = () => this.close();
    foot.append(del, close);
    parts.push(foot);

    this.show(parts, costs);
  }

  // ---------- 作成・編集 ----------

  /** 部署にプロダクトを作る */
  openCreate(zoneId: string, opener?: HTMLElement): void {
    if (opener) this.returnTo = { zoneId };
    this.openForm(zoneId);
  }

  private openForm(zoneId: string, productId?: string): void {
    const zone = this.deps.zone(zoneId);
    if (!zone) return this.close();
    const p = productId ? this.deps.product(productId) : undefined;
    if (productId && !p) return this.close();

    const form = el('form', 'dform');
    form.noValidate = true;
    const name = this.field('プロダクト名', 'input');
    name.input.maxLength = PRODUCT_NAME_MAX;
    name.input.value = p?.name ?? '';
    const desc = this.field('詳細', 'textarea');
    desc.input.maxLength = PRODUCT_DESCRIPTION_MAX;
    desc.input.rows = 5;
    desc.input.value = p?.description ?? '';
    const target = this.field('目標売上（円）', 'input');
    target.input.inputMode = 'numeric';
    target.input.placeholder = '例: 500000';
    target.input.value = p ? String(p.targetRevenue) : '';
    const url = this.field('URL', 'input');
    url.input.type = 'url';
    url.input.placeholder = 'https://…';
    url.input.value = p?.url ?? '';
    const doc = this.field('資料フォルダ（Obsidian の保管庫の中のパス）', 'input');
    doc.input.maxLength = DOC_PATH_MAX;
    doc.input.placeholder = '例: Claude Company/副業';
    doc.input.value = p?.docPath ?? '';
    const err = this.errorLine();

    const foot = el('div', 'dfoot');
    const back = el('button', 'dbtn', p ? '← 戻る' : 'キャンセル');
    back.type = 'button';
    back.onclick = () => (p ? this.openDetail(p.id) : this.close());
    const save = el('button', 'dbtn primary', p ? '保存する' : '追加する');
    save.type = 'submit';
    foot.append(back, save);

    const inputs = [name.input, desc.input, target.input, url.input, doc.input];
    const fail = (msg: string) => {
      err.textContent = msg;
      save.disabled = back.disabled = false;
      inputs.forEach((i) => (i.disabled = false));
      save.textContent = p ? '保存する' : '追加する';
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const check = validateProductInput(
        {
          name: name.input.value,
          description: desc.input.value,
          // 空欄は 0 として扱う
          targetRevenue: target.input.value.trim() === '' ? 0 : target.input.value,
          url: url.input.value,
          docPath: doc.input.value,
        },
        false,
      );
      if (!check.ok) return fail(check.error);
      save.disabled = back.disabled = true;
      inputs.forEach((i) => (i.disabled = true));
      save.textContent = '保存しています…';
      const input = check.value as ProductInput;
      if (p) {
        const res = await this.untilClosed(this.deps.update(p.id, input));
        if (!res) return;
        return res.ok ? this.openDetail(p.id) : fail(res.error);
      }
      const res = await this.untilClosed(this.deps.create(zoneId, input));
      if (!res) return;
      return res.ok ? this.openDetail(res.id) : fail(res.error);
    };
    form.oninput = () => (err.textContent = '');

    form.append(name.label, desc.label, target.label, url.label, doc.label, err, foot);
    this.show([this.header(zone, p ? 'プロダクトを編集' : 'プロダクトを追加'), form], name.input);
  }

  /** プロダクト削除の確認 */
  private openDeleteConfirm(productId: string, error?: string): void {
    const p = this.deps.product(productId);
    const zone = p && this.deps.zone(p.departmentId);
    if (!p || !zone) return this.close();
    const rows = p.costs.length + p.sales.length;
    const lead = el(
      'p',
      'dlead',
      `プロダクト「${p.name}」を削除します。${rows ? `費用・売上実績の ${rows} 行も削除されます。` : ''}この操作は元に戻せません。`,
    );
    this.confirm(zone, 'プロダクトを削除', lead, error, () => this.openDetail(p.id), async () => {
      const res = await this.untilClosed(this.deps.remove(p.id));
      if (!res) return;
      if (res.ok) return this.close();
      this.openDeleteConfirm(p.id, res.error);
    });
  }

  // ---------- 内訳 ----------

  private openLedger(kind: LedgerKind, productId: string, error?: string, focusRowId?: string): void {
    const p = this.deps.product(productId);
    const zone = p && this.deps.zone(p.departmentId);
    if (!p || !zone) return this.close();
    const rows = p[kind];

    const list = el('ul', 'pledger');
    list.setAttribute('aria-label', `${p.name}の${KIND[kind].name}`);
    let focus: HTMLElement | null = null;
    if (!rows.length) list.append(el('li', 'pempty', `${KIND[kind].name}はまだありません`));
    for (const r of rows) {
      const li = el('li');
      const edit = el('button', 'zedit', '✎');
      edit.type = 'button';
      edit.title = '編集';
      edit.setAttribute('aria-label', `${r.item}を編集`);
      edit.onclick = () => this.openRowForm(kind, p.id, r.id);
      const del = el('button', 'zedit', '🗑');
      del.type = 'button';
      del.title = '削除';
      del.setAttribute('aria-label', `${r.item}を削除`);
      del.onclick = () => this.openRowDeleteConfirm(kind, p.id, r.id);
      li.append(el('span', 'plitem', r.item), el('span', 'plamount', formatYen(r.amount)), edit, del);
      list.append(li);
      if (r.id === focusRowId) focus = edit;
    }

    const add = el('button', 'ditem padd', `＋ ${KIND[kind].name}を追加`);
    add.type = 'button';
    add.onclick = () => this.openRowForm(kind, p.id);

    const foot = el('div', 'dfoot');
    const back = el('button', 'dbtn', '← 戻る');
    back.type = 'button';
    back.onclick = () => this.openDetail(p.id);
    const total = el('span', 'pltotal');
    total.append(el('span', undefined, '合計 '), el('b', undefined, formatYen(sum(rows))));
    foot.append(back, total);

    const name = el('p', 'pdsub', p.name);
    this.show([this.header(zone, `${KIND[kind].name}の内訳`), name, list, add, this.errorLine(error), foot], focus ?? add);
  }

  /** 行の追加（rowId なし）・編集 */
  private openRowForm(kind: LedgerKind, productId: string, rowId?: string): void {
    const p = this.deps.product(productId);
    const zone = p && this.deps.zone(p.departmentId);
    if (!p || !zone) return this.close();
    const row = rowId ? p[kind].find((r) => r.id === rowId) : undefined;
    if (rowId && !row) return this.openLedger(kind, productId);

    const form = el('form', 'dform');
    form.noValidate = true;
    const item = this.field(KIND[kind].item, 'input');
    item.input.maxLength = LEDGER_ITEM_MAX;
    item.input.value = row?.item ?? '';
    const amount = this.field('金額（円）', 'input');
    amount.input.inputMode = 'numeric';
    amount.input.value = row ? String(row.amount) : '';
    const err = this.errorLine();

    const foot = el('div', 'dfoot');
    const back = el('button', 'dbtn', '← 戻る');
    back.type = 'button';
    back.onclick = () => this.openLedger(kind, productId);
    const label = row ? '保存する' : '追加する';
    const save = el('button', 'dbtn primary', label);
    save.type = 'submit';
    foot.append(back, save);

    const fail = (msg: string) => {
      err.textContent = msg;
      save.disabled = back.disabled = item.input.disabled = amount.input.disabled = false;
      save.textContent = label;
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const check = validateLedgerInput({ item: item.input.value, amount: amount.input.value }, KIND[kind].item);
      if (!check.ok) return fail(check.error);
      save.disabled = back.disabled = item.input.disabled = amount.input.disabled = true;
      save.textContent = '保存しています…';
      const res = await this.untilClosed(
        row ? this.deps.updateRow(kind, productId, row.id, check.value) : this.deps.addRow(kind, productId, check.value),
      );
      if (!res) return;
      if (!res.ok) return fail(res.error);
      this.openLedger(kind, productId, undefined, row?.id);
    };
    form.oninput = () => (err.textContent = '');

    form.append(el('p', 'pdsub', p.name), item.label, amount.label, err, foot);
    const title = row ? `${KIND[kind].name}を編集` : `${KIND[kind].name}を追加`;
    this.show([this.header(zone, title), form], item.input);
  }

  private openRowDeleteConfirm(kind: LedgerKind, productId: string, rowId: string, error?: string): void {
    const p = this.deps.product(productId);
    const zone = p && this.deps.zone(p.departmentId);
    const row = p?.[kind].find((r) => r.id === rowId);
    if (!p || !zone || !row) return this.openLedger(kind, productId);
    const lead = el('p', 'dlead', `「${row.item}」（${formatYen(row.amount)}）を削除します。この操作は元に戻せません。`);
    this.confirm(zone, `${KIND[kind].name}を削除`, lead, error, () => this.openLedger(kind, productId), async () => {
      const res = await this.untilClosed(this.deps.removeRow(kind, productId, rowId));
      if (!res) return;
      if (res.ok) return this.openLedger(kind, productId);
      this.openRowDeleteConfirm(kind, productId, rowId, res.error);
    });
  }

  // ---------- 部品 ----------

  /** 保存を待つ。待つあいだにダイアログが閉じられたら null（保存はそのまま進み、結果はトーストで知らせる） */
  private async untilClosed<T>(p: Promise<T>): Promise<T | null> {
    const at = this.closedCount;
    const res = await p;
    return this.closedCount === at ? res : null;
  }

  private focusReturnTarget(): void {
    const t = this.returnTo;
    if (!t) return;
    const byProduct = t.productId && document.querySelector<HTMLElement>(`.pbtn[data-product-id="${CSS.escape(t.productId)}"]`);
    const byZone = document.querySelector<HTMLElement>(`.padd[data-zone-id="${CSS.escape(t.zoneId)}"]`);
    (byProduct || byZone)?.focus();
  }

  private show(children: HTMLElement[], focus: HTMLElement | null): void {
    this.body.replaceChildren(...children);
    if (!this.dlg.open) this.dlg.showModal();
    focus?.focus();
  }

  private confirm(
    zone: ZoneLayout,
    title: string,
    lead: HTMLElement,
    error: string | undefined,
    onBack: () => void,
    onOk: () => Promise<void>,
  ): void {
    const foot = el('div', 'dfoot');
    const back = el('button', 'dbtn', '← 戻る');
    back.type = 'button';
    back.onclick = onBack;
    const ok = el('button', 'dbtn danger', '削除する');
    ok.type = 'button';
    ok.onclick = async () => {
      ok.disabled = back.disabled = true;
      ok.textContent = '削除しています…';
      await onOk();
    };
    foot.append(back, ok);
    this.show([this.header(zone, title), lead, this.errorLine(error), foot], back);
  }

  private field<K extends 'input' | 'textarea'>(name: string, tag: K) {
    const label = el('label', 'dfield');
    const input = el(tag, 'dinput') as HTMLElementTagNameMap[K];
    if (input instanceof HTMLInputElement) {
      input.type = 'text';
      input.autocomplete = 'off';
    }
    label.append(el('span', 'dfieldname', name), input);
    return { label, input };
  }

  private errorLine(error?: string): HTMLParagraphElement {
    const err = el('p', 'derr', error ?? '');
    err.setAttribute('role', 'alert');
    return err;
  }

  private header(zone: ZoneLayout, title: string): HTMLElement {
    const h = el('div', 'dhead');
    h.style.setProperty('--zc', zone.dept.color);
    const t = el('h2', 'dtitle');
    t.id = 'pdlg-title';
    t.append(el('i', 'zcode', zone.code), document.createTextNode(title));
    const x = el('button', 'dclose', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', '閉じる');
    x.onclick = () => this.close();
    h.append(t, x);
    return h;
  }
}
