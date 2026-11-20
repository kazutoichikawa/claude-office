import type { Product } from '../domain/types';
import type { ZoneLayout } from '../game/world/officeLayout';
import { DEPARTMENT_NAME_MAX, validateDepartmentName } from '../domain/rules';
import { STATE_LOOK } from '../domain/sessionState';
import type { AgentState } from '../domain/types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export function setActiveCount(n: number): void {
  $('activeCount').textContent = `${n}人のClaudeが稼働中`;
}

/** 部署名の保存処理。成功なら保存後の名前、失敗ならエラーメッセージを返す */
export type RenameHandler = (zoneId: string, name: string) => Promise<{ ok: true; name: string } | { ok: false; error: string }>;

interface Card { req: HTMLElement; count: HTMLElement; name: HTMLElement; edit: HTMLButtonElement; more: HTMLButtonElement; agents: HTMLUListElement }

/** キャンバス下の部署カード。部署名は ✎ から変更、⋯ でメニュー */
export class ZoneCards {
  private cards = new Map<string, Card>();

  constructor(
    zones: ZoneLayout[],
    private readonly onRename: RenameHandler,
    private readonly onMenu: (zoneId: string, opener: HTMLElement) => void,
    private readonly onAgent: (agentId: string, opener: HTMLElement) => void,
    onAddDepartment: (opener: HTMLElement) => void,
  ) {
    const root = $('zones');
    root.replaceChildren();
    for (const z of zones) {
      const card = el('div', 'zc');
      card.style.setProperty('--zc', z.dept.color);
      const head = el('div', 'zn');
      const title = el('b');
      const name = el('span', 'zname', z.dept.name);
      const edit = el('button', 'zedit', '✎');
      edit.type = 'button';
      edit.title = '部署名を変更';
      edit.setAttribute('aria-label', `${z.dept.name}の名前を変更`);
      edit.onclick = () => this.beginEdit(z.dept.id);
      title.append(el('i', 'zcode', z.code), name, edit);
      const count = el('span', 'zcount');
      const more = el('button', 'zmore', '⋯');
      more.type = 'button';
      more.title = 'メニュー';
      more.setAttribute('aria-label', `${z.dept.name}のメニュー`);
      more.setAttribute('aria-haspopup', 'dialog');
      more.onclick = () => this.onMenu(z.dept.id, more);
      head.append(title, count, more);
      const req = el('div', 'zr');
      const agents = el('ul', 'zagents');
      agents.setAttribute('aria-label', `${z.dept.name}の Claude`);
      card.append(head, req, agents);
      root.append(card);
      this.cards.set(z.dept.id, { req, count, name, edit, more, agents });
    }
    // 一覧の最後に「部署を追加」
    const add = el('button', 'zc zadd');
    add.type = 'button';
    add.setAttribute('aria-haspopup', 'dialog');
    add.append(el('span', 'zaddicon', '＋'), el('span', undefined, '部署を追加'));
    add.onclick = () => onAddDepartment(add);
    root.append(add);
  }

  private beginEdit(zoneId: string): void {
    const c = this.cards.get(zoneId);
    if (!c || c.name.hidden) return;
    const before = c.name.textContent ?? '';
    const input = el('input', 'zinput');
    input.type = 'text';
    input.value = before;
    input.maxLength = DEPARTMENT_NAME_MAX;
    input.setAttribute('aria-label', '部署名');
    const err = el('span', 'zerr');
    err.setAttribute('role', 'alert');
    c.name.hidden = true;
    c.edit.hidden = true;
    c.name.after(input, err);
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
      this.setName(zoneId, name);
      c.name.hidden = false;
      c.edit.hidden = false;
      c.edit.focus();
    };
    const commit = async () => {
      if (state !== 'editing') return;
      const check = validateDepartmentName(input.value);
      if (!check.ok) return showError(check.error);
      if (check.name === before) return close(before);
      state = 'saving';
      input.disabled = true;
      const res = await this.onRename(zoneId, check.name);
      if (res.ok) {
        state = 'editing';
        return close(res.name);
      }
      state = 'editing';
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

  setName(zoneId: string, name: string): void {
    const c = this.cards.get(zoneId);
    if (!c) return;
    c.name.textContent = name;
    c.edit.setAttribute('aria-label', `${name}の名前を変更`);
    c.more.setAttribute('aria-label', `${name}のメニュー`);
  }

  /** 部署の Claude の一覧（状態つき）。押すと Claude のメニュー（作業を確認する）を開く */
  setAgents(zoneId: string, agents: { id: string; name: string; state: AgentState }[]): void {
    const c = this.cards.get(zoneId);
    if (!c) return;
    c.agents.replaceChildren(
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
        b.onclick = () => this.onAgent(a.id, b);
        li.append(b);
        return li;
      }),
    );
  }

  setCount(zoneId: string, n: number): void {
    const c = this.cards.get(zoneId);
    if (c) c.count.textContent = `Claude ×${n}`;
  }

  setRequest(zoneId: string, text: string): void {
    const c = this.cards.get(zoneId);
    if (c) c.req.textContent = `依頼:「${text}」`;
  }

}

/** プロダクト一覧。部署ごとに見出しを付けて、オフィスの並び順で表示する */
export function renderProducts(products: Product[], zones: ZoneLayout[]): void {
  const list = $('products');
  list.replaceChildren(
    ...zones.map((z) => {
      const group = el('li', 'pgroup');
      group.style.setProperty('--zc', z.dept.color);
      const head = el('h3', 'phead');
      const mine = products.filter((p) => p.departmentId === z.dept.id);
      head.append(el('i', 'zcode', z.code), el('span', undefined, z.dept.name), el('span', 'pcount', String(mine.length)));
      const items = el('ul', 'pitems');
      if (!mine.length) items.append(el('li', 'pempty', 'プロダクトはありません'));
      for (const p of mine) {
        const li = el('li');
        const box = el('div');
        box.append(el('div', 'pn', p.name), el('div', 'pd', p.description));
        li.append(el('div', 'pic', p.icon), box);
        items.append(li);
      }
      group.append(head, items);
      return group;
    }),
  );
  $('productCount').textContent = String(products.length);
}
