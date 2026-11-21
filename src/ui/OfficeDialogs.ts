import type { NewSessionKind, Session } from '../domain/types';
import { desktopOpenUrl, STATE_LOOK, type HookCandidate } from '../domain/sessionState';
import type { ZoneLayout } from '../game/world/officeLayout';
import { CLAUDE_NAME_MAX, CLAUDE_PROJECTS_URL, DEPARTMENT_NAME_MAX, toClaudeDesktopUrl, validateClaudeName, validateDepartmentName } from '../domain/rules';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

type Result = { ok: true } | { ok: false; error: string };

/** メニューに出す Claude（画面のアバター）の情報 */
export interface AgentInfo {
  id: string;
  name: string;
  zoneId: string;
  session?: Session;
}

export interface OfficeDialogDeps {
  zone(zoneId: string): ZoneLayout | undefined;
  agent(agentId: string): AgentInfo | undefined;
  /** 部署のセッション（席数の表示に使う） */
  sessions(zoneId: string): Session[];
  /** claude:// の URL を開く（Claude Desktop が起動する） */
  openUrl(url: string): void;
  /** 部署に Claude プロジェクトを紐づける（https://claude.ai/… の URL） */
  linkProject(zoneId: string, url: string): Promise<Result>;
  /** Claude に Claude の chat/cowork セッションを紐づける（https://claude.ai/… の URL） */
  linkSession(agentId: string, url: string, open?: boolean): Promise<Result>;
  /** 連携先として選べる Claude Code のセッション */
  claudeCodeCandidates(): Promise<HookCandidate[]>;
  /** Claude を Claude Code のセッションと連携する（null で解除） */
  linkClaudeCode(agentId: string, claudeCodeSessionId: string | null): Promise<Result>;
  /** このアプリのセッションの Claude の名前（連携済みの表示に使う） */
  sessionTitle(sessionId: string): string | undefined;
  /** セッション（Claude）を1つ増やす */
  addSession(
    zoneId: string,
    name: string,
    kind: NewSessionKind,
  ): Promise<{ ok: true; agentId: string; openUrl: string } | { ok: false; error: string }>;
  /** Claude の名前を変える */
  renameAgent(agentId: string, name: string): Promise<Result>;
  /** 新しい Claude の名前の初期値 */
  suggestName(zoneId: string): string;
  /** Claude（セッション）を削除する */
  deleteSession(agentId: string): Promise<Result>;
  /** 部署を作る */
  createDepartment(name: string): Promise<Result>;
  /** 部署を削除する（座っている Claude も消える） */
  deleteDepartment(zoneId: string): Promise<Result>;
}

interface UrlFormOptions {
  zone: ZoneLayout;
  title: string;
  lead: string;
  fieldName: string;
  back: () => void;
  submit: (url: string) => Promise<Result>;
  /** 保存に成功したあと（省略時は閉じる） */
  done?: () => void;
  /** 「クリップボードから貼る」ボタンを出す */
  clipboard?: boolean;
  /** 戻るボタンの文言（省略時は「← 戻る」） */
  backLabel?: string;
}

const KIND_LABEL: Record<NewSessionKind, string> = { code: 'Code', chat: 'チャット', cowork: 'Cowork' };

/**
 * オフィスのメニューのモーダル（1つの <dialog> を中身を入れ替えて使う）。
 *
 * 部署カード
 * - 部署名 → 部署の詳細：部署の Claude プロジェクトを Claude Desktop で開く（未紐づけなら作成して URL を貼る）
 * - ＋ セッションを追加 → 種類を選んで Claude を1人追加し、Claude Desktop で始める
 * - 右上の × → 確認してから、座っている Claude ごと部署を削除
 *
 * Claude（画面のアバター / 部署カードの Claude の一覧）
 * - セッションを削除 → 確認してから削除（Claude Desktop 側は開くので手動で削除）
 * - 作業を確認する → その Claude の chat/cowork セッションを Claude Desktop で開く。
 *   未紐づけなら部署のプロジェクトを開き、そこで始めたセッションの URL を貼って紐づける
 *   （部署のプロジェクトも未紐づけなら、先にプロジェクトを紐づける）
 */
export class OfficeDialogs {
  private dlg: HTMLDialogElement;
  private body: HTMLDivElement;
  private returnFocus: HTMLElement | null = null;
  /** Code のセッションの送信（紐づけ）を待っている Claude */
  private waitingAgentId: string | null = null;

  constructor(private readonly deps: OfficeDialogDeps) {
    this.dlg = el('dialog', 'dlg');
    this.dlg.setAttribute('aria-labelledby', 'dlg-title');
    this.body = el('div', 'dbody');
    this.dlg.append(this.body);
    document.body.append(this.dlg);
    // 背景（::backdrop）のクリックで閉じる
    this.dlg.addEventListener('click', (e) => { if (e.target === this.dlg) this.close(); });
    this.dlg.addEventListener('close', () => {
      this.waitingAgentId = null;
      this.returnFocus?.focus();
      this.returnFocus = null;
    });
  }

  close(): void {
    if (this.dlg.open) this.dlg.close();
  }

  private show(children: HTMLElement[], focus: HTMLElement | null): void {
    this.body.replaceChildren(...children);
    if (!this.dlg.open) this.dlg.showModal();
    focus?.focus();
  }

  // ---------- Claude の名前（追加・変更） ----------

  private openNameForm(
    o: {
      zoneId: string;
      title: string;
      lead: string;
      initial: string;
      submitLabel: string;
      back: () => void;
      submit: (name: string) => Promise<Result>;
    },
    error?: string,
    value?: string,
  ): void {
    const zone = this.deps.zone(o.zoneId);
    if (!zone) return;
    const form = el('form', 'dform');
    form.noValidate = true;
    const label = el('label', 'dfield');
    label.append(el('span', 'dfieldname', 'Claude の名前'));
    const input = el('input', 'dinput');
    input.type = 'text';
    input.maxLength = CLAUDE_NAME_MAX;
    input.autocomplete = 'off';
    input.value = value ?? o.initial;
    label.append(input);
    const err = this.errorLine(error);
    if (error) input.setAttribute('aria-invalid', 'true');

    const foot = el('div', 'dfoot');
    const back = el('button', 'dbtn', '← 戻る');
    back.type = 'button';
    back.onclick = o.back;
    const save = el('button', 'dbtn primary', o.submitLabel);
    save.type = 'submit';
    foot.append(back, save);

    form.onsubmit = async (e) => {
      e.preventDefault();
      const check = validateClaudeName(input.value);
      if (!check.ok) return this.openNameForm(o, check.error, input.value);
      save.disabled = back.disabled = input.disabled = true;
      save.textContent = '保存しています…';
      const res = await o.submit(check.name);
      if (res.ok) return this.close();
      this.openNameForm(o, res.error, input.value);
    };
    input.oninput = () => {
      err.textContent = '';
      input.removeAttribute('aria-invalid');
    };

    form.append(el('p', 'dlead', o.lead), label, err, foot);
    this.show([this.header(zone, o.title), form], input);
    input.select();
  }

  // ---------- 部署の追加 ----------

  openCreateDepartment(opener?: HTMLElement, error?: string, value = ''): void {
    if (opener) this.returnFocus = opener;
    const form = el('form', 'dform');
    form.noValidate = true;
    const label = el('label', 'dfield');
    label.append(el('span', 'dfieldname', '部署名'));
    const input = el('input', 'dinput');
    input.type = 'text';
    input.maxLength = DEPARTMENT_NAME_MAX;
    input.placeholder = '例: 営業部';
    input.autocomplete = 'off';
    input.value = value;
    label.append(input);
    const err = this.errorLine(error);
    if (error) input.setAttribute('aria-invalid', 'true');

    const foot = el('div', 'dfoot');
    const cancel = el('button', 'dbtn', 'キャンセル');
    cancel.type = 'button';
    cancel.onclick = () => this.close();
    const save = el('button', 'dbtn primary', '追加する');
    save.type = 'submit';
    foot.append(cancel, save);

    form.onsubmit = async (e) => {
      e.preventDefault();
      const check = validateDepartmentName(input.value);
      if (!check.ok) return this.openCreateDepartment(undefined, check.error, input.value);
      save.disabled = cancel.disabled = input.disabled = true;
      save.textContent = '追加しています…';
      const res = await this.deps.createDepartment(check.name);
      if (res.ok) return this.close();
      this.openCreateDepartment(undefined, res.error, input.value);
    };
    input.oninput = () => {
      err.textContent = '';
      input.removeAttribute('aria-invalid');
    };

    const head = el('div', 'dhead');
    head.style.setProperty('--zc', 'var(--acc)');
    const t = el('h2', 'dtitle', '部署を追加');
    t.id = 'dlg-title';
    const x = el('button', 'dclose', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', '閉じる');
    x.onclick = () => this.close();
    head.append(t, x);

    form.append(
      el('p', 'dlead', '新しい部署（部屋）をオフィスの空いている場所に作ります。色と仕事は自動で決まります。'),
      label,
      err,
      foot,
    );
    this.show([head, form], input);
  }

  // ---------- 部署（カードの部署名・×） ----------

  /** 部署の詳細：紐づいた Claude のプロジェクトを開く。未紐づけなら作成して URL を貼ってもらう */
  openDepartmentDetail(zoneId: string, opener?: HTMLElement): void {
    const zone = this.deps.zone(zoneId);
    if (!zone) return;
    const projectUrl = zone.dept.claudeProjectUrl;
    if (projectUrl) return this.deps.openUrl(toClaudeDesktopUrl(projectUrl));
    if (opener) this.returnFocus = opener;
    this.openProjectForm(zoneId, () => this.close(), undefined, 'キャンセル');
  }

  /** 部署の削除（確認してから） */
  openDeleteDepartment(zoneId: string, opener?: HTMLElement): void {
    if (opener) this.returnFocus = opener;
    this.openDeleteDepartmentConfirm(zoneId);
  }

  /** 部署削除の確認 */
  private openDeleteDepartmentConfirm(zoneId: string, error?: string): void {
    const zone = this.deps.zone(zoneId);
    if (!zone) return;
    const list = this.deps.sessions(zoneId);
    const linked = !!zone.dept.claudeProjectUrl || list.some((s) => s.url);
    const lead = el(
      'p',
      'dlead',
      list.length
        ? `部署「${zone.dept.name}」を削除します。座っている Claude ${list.length}人（とそのセッション）も削除されます。この操作は元に戻せません。`
        : `部署「${zone.dept.name}」を削除します。この操作は元に戻せません。`,
    );
    const note = el(
      'p',
      'dnote',
      linked
        ? 'Claude Desktop 側のプロジェクトやセッションは削除されません。不要なら Claude Desktop で削除してください。'
        : '削除すると部屋がなくなり、空いた場所には次に追加する部署が入ります。',
    );
    const foot = el('div', 'dfoot');
    const back = el('button', 'dbtn', 'キャンセル');
    back.type = 'button';
    back.onclick = () => this.close();
    const ok = el('button', 'dbtn danger', '削除する');
    ok.type = 'button';
    ok.onclick = async () => {
      ok.disabled = back.disabled = true;
      ok.textContent = '削除しています…';
      const res = await this.deps.deleteDepartment(zoneId);
      if (res.ok) return this.close();
      this.openDeleteDepartmentConfirm(zoneId, res.error);
    };
    foot.append(back, ok);
    this.show([this.header(zone, zone.dept.name), lead, note, this.errorLine(error), foot], back);
  }

  // ---------- Claude メニュー ----------

  openAgentMenu(agentId: string, opener?: HTMLElement, error?: string): void {
    const agent = this.deps.agent(agentId);
    const zone = agent && this.deps.zone(agent.zoneId);
    if (!agent || !zone) return;
    if (opener) this.returnFocus = opener;

    const menu = el('div', 'dmenu');
    menu.setAttribute('role', 'menu');
    const sessionUrl = agent.session?.url;
    const projectUrl = zone.dept.claudeProjectUrl;
    const check = this.menuItem(
      '👀',
      '作業を確認する',
      sessionUrl
        ? 'Claude のセッションを開く'
        : projectUrl
          ? 'プロジェクトでセッションを作成して紐づける'
          : '部署のプロジェクトを紐づけてから、セッションを作成',
    );
    check.disabled = !agent.session;
    check.onclick = () => {
      if (sessionUrl) {
        this.deps.openUrl(desktopOpenUrl(sessionUrl));
        return this.close();
      }
      if (projectUrl) return this.openSessionForm(agentId);
      // 部署のプロジェクトがまだ無い → 先にプロジェクトを紐づけ、続けてセッションへ
      this.openProjectForm(zone.dept.id, () => this.openAgentMenu(agentId), () => this.openSessionForm(agentId));
    };

    const ccId = agent.session?.claudeCodeSessionId;
    const code = this.menuItem(
      '🕶',
      'Claude Code と連携',
      ccId ? `連携中（${ccId.slice(0, 8)}…）・状態がリアルタイムで変わる` : '動いている Claude Code のセッションを選ぶ',
    );
    code.disabled = !agent.session;
    code.onclick = () => void this.openClaudeCodePicker(agentId);

    const rename = this.menuItem('✎', '名前を変更', `今の名前：${agent.name}`);
    rename.onclick = () =>
      this.openNameForm({
        zoneId: zone.dept.id,
        title: `${agent.name}（${zone.dept.name}）`,
        lead: 'この Claude の新しい名前を入力してください。',
        initial: agent.name,
        submitLabel: '変更する',
        back: () => this.openAgentMenu(agentId),
        submit: (name) => this.deps.renameAgent(agentId, name),
      });

    const del = this.menuItem('🗑', 'セッションを削除', 'この Claude と机を消す');
    del.classList.add('danger');
    del.disabled = !agent.session;
    del.onclick = () => this.openDeleteConfirm(agentId);

    menu.append(check, code, rename, del);
    this.show([this.header(zone, `${agent.name}（${zone.dept.name}）`), menu, this.errorLine(error)], check);
  }

  /** セッション削除の確認 */
  private openDeleteConfirm(agentId: string, error?: string): void {
    const agent = this.deps.agent(agentId);
    const zone = agent && this.deps.zone(agent.zoneId);
    if (!agent || !zone) return;
    const linked = !!agent.session?.url;
    const lead = el('p', 'dlead');
    lead.append(
      document.createTextNode(`「${agent.name}」（${zone.dept.name}）のセッションを削除します。Claude と机も消えます。この操作は元に戻せません。`),
    );
    const note = el(
      'p',
      'dnote',
      linked
        ? 'Claude Desktop 側のセッションは自動では削除できません。削除後に Claude Desktop でそのセッションを開くので、そこで削除してください。'
        : 'この Claude には Claude Desktop のセッションが紐づいていないので、このアプリの記録だけを削除します。',
    );
    const foot = el('div', 'dfoot');
    const back = el('button', 'dbtn', '← 戻る');
    back.type = 'button';
    back.onclick = () => this.openAgentMenu(agentId);
    const ok = el('button', 'dbtn danger', '削除する');
    ok.type = 'button';
    ok.onclick = async () => {
      ok.disabled = back.disabled = true;
      ok.textContent = '削除しています…';
      const res = await this.deps.deleteSession(agentId);
      if (res.ok) return this.close();
      this.openDeleteConfirm(agentId, res.error);
    };
    foot.append(back, ok);
    this.show([this.header(zone, `${agent.name}（${zone.dept.name}）`), lead, note, this.errorLine(error), foot], back);
  }

  // ---------- URL を貼って紐づけるフォーム ----------

  /** 部署のプロジェクト：Claude Desktop でプロジェクト一覧を開き、作ったプロジェクトの URL を貼る */
  private openProjectForm(zoneId: string, back: () => void, done?: () => void, backLabel?: string): void {
    const zone = this.deps.zone(zoneId);
    if (!zone) return;
    this.deps.openUrl(CLAUDE_PROJECTS_URL);
    this.openUrlForm({
      zone,
      title: zone.dept.name,
      lead: `Claude Desktop でプロジェクト一覧を開きました。「新規プロジェクト」で「${zone.dept.name}」のプロジェクトを作成したら、その URL をここに貼ってください。`,
      fieldName: 'プロジェクトの URL',
      back,
      backLabel,
      submit: (url) => this.deps.linkProject(zoneId, url),
      done,
    });
  }

  /** Claude Code のセッションを選んで連携する（直近にフックを送ってきたセッションの一覧） */
  private async openClaudeCodePicker(agentId: string, error?: string): Promise<void> {
    const agent = this.deps.agent(agentId);
    const zone = agent && this.deps.zone(agent.zoneId);
    if (!agent?.session || !zone) return;
    const session = agent.session;
    const header = this.header(zone, `${agent.name} を Claude Code と連携`);
    const lead = el('p', 'dlead', 'この Claude の見た目を、選んだ Claude Code のセッションの状態（処理中・承認待ちなど）に合わせてリアルタイムで変えます。');
    const loading = el('p', 'dnote', '読み込んでいます…');
    this.show([header, lead, loading], null);

    let list: HookCandidate[];
    try {
      list = await this.deps.claudeCodeCandidates();
    } catch (e) {
      loading.textContent = e instanceof Error ? e.message : '一覧を読み込めませんでした';
      return;
    }
    if (!this.dlg.open) return;

    const menu = el('div', 'dmenu');
    menu.setAttribute('role', 'menu');
    const pick = async (ccId: string | null, b: HTMLButtonElement) => {
      menu.querySelectorAll('button').forEach((x) => (x.disabled = true));
      b.querySelector('.dsub')!.textContent = '保存しています…';
      const res = await this.deps.linkClaudeCode(agentId, ccId);
      if (res.ok) return this.openAgentMenu(agentId);
      void this.openClaudeCodePicker(agentId, res.error);
    };
    for (const c of list) {
      const mine = c.claudeCodeSessionId === session.claudeCodeSessionId || c.linkedTo === session.id;
      const other = !mine && c.linkedTo ? this.deps.sessionTitle(c.linkedTo) : undefined;
      const folder = c.cwd ? c.cwd.split('/').filter(Boolean).pop() ?? c.cwd : 'フォルダ不明';
      const state = c.status ? STATE_LOOK[c.status].label : c.lastEvent;
      const sub = [
        c.cwd ?? '',
        `${state}・${timeAgo(c.lastAt)}`,
        mine ? 'この Claude と連携中' : other ? `「${other}」と連携中` : '',
      ].filter(Boolean).join('\n');
      const b = this.menuItem(mine ? '✅' : '🕶', `${folder}（${c.claudeCodeSessionId.slice(0, 8)}…）`, sub);
      b.querySelector('.dsub')!.classList.add('dpre');
      b.disabled = mine || !!other;
      b.onclick = () => void pick(c.claudeCodeSessionId, b);
      menu.append(b);
    }
    if (session.claudeCodeSessionId) {
      const off = this.menuItem('⛓', '連携を解除', '状態の連動をやめ、未連携に戻す');
      off.classList.add('danger');
      off.onclick = () => void pick(null, off);
      menu.append(off);
    }
    const parts: HTMLElement[] = [header, lead];
    if (!list.length) {
      parts.push(el('p', 'dnote', 'まだ Claude Code からのフックが届いていません。連携したい Claude Code のセッションで何か操作する（メッセージを送るなど）と、ここに出てきます。'));
    }
    const foot = el('div', 'dfoot');
    const back = el('button', 'dbtn', '← 戻る');
    back.type = 'button';
    back.onclick = () => this.openAgentMenu(agentId);
    const reload = el('button', 'dbtn', '更新');
    reload.type = 'button';
    reload.onclick = () => void this.openClaudeCodePicker(agentId);
    foot.append(back, reload);
    parts.push(menu, this.errorLine(error), foot);
    this.show(parts, menu.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? back);
  }

  // ---------- セッションを増やす（種類を選んで Claude Desktop で始める） ----------

  /** ＋ セッションを追加 */
  openAddSession(zoneId: string, opener?: HTMLElement): void {
    if (opener) this.returnFocus = opener;
    this.openAddSessionForm(zoneId);
  }

  private openAddSessionForm(zoneId: string, error?: string, value?: string, kind: NewSessionKind = 'code'): void {
    const zone = this.deps.zone(zoneId);
    if (!zone) return;
    const form = el('form', 'dform');
    form.noValidate = true;
    const label = el('label', 'dfield');
    label.append(el('span', 'dfieldname', 'Claude の名前'));
    const input = el('input', 'dinput');
    input.type = 'text';
    input.maxLength = CLAUDE_NAME_MAX;
    input.autocomplete = 'off';
    input.value = value ?? this.deps.suggestName(zoneId);
    label.append(input);

    const kinds = el('fieldset', 'dkinds');
    kinds.append(el('legend', 'dfieldname', '種類'));
    const hint: Record<NewSessionKind, string> = {
      code: 'Claude Code（送信すると自動で紐づく）',
      chat: 'チャット（URL を貼って紐づける）',
      cowork: 'Cowork（URL を貼って紐づける）',
    };
    for (const k of ['code', 'chat', 'cowork'] as const) {
      const opt = el('label', 'dkind');
      const radio = el('input');
      radio.type = 'radio';
      radio.name = 'kind';
      radio.value = k;
      radio.checked = k === kind;
      const text = el('span', 'dtext');
      text.append(el('span', 'dlabel', KIND_LABEL[k]), el('span', 'dsub', hint[k]));
      opt.append(radio, text);
      kinds.append(opt);
    }
    const err = this.errorLine(error);
    if (error) input.setAttribute('aria-invalid', 'true');

    const foot = el('div', 'dfoot');
    const back = el('button', 'dbtn', 'キャンセル');
    back.type = 'button';
    back.onclick = () => this.close();
    const save = el('button', 'dbtn primary', '追加して Desktop で開く');
    save.type = 'submit';
    foot.append(back, save);

    const chosen = () => (kinds.querySelector<HTMLInputElement>('input:checked')?.value ?? 'code') as NewSessionKind;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const check = validateClaudeName(input.value);
      if (!check.ok) return this.openAddSessionForm(zoneId, check.error, input.value, chosen());
      const k = chosen();
      save.disabled = back.disabled = input.disabled = true;
      save.textContent = '追加しています…';
      const res = await this.deps.addSession(zoneId, check.name, k);
      if (!res.ok) return this.openAddSessionForm(zoneId, res.error, input.value, k);
      this.deps.openUrl(res.openUrl);
      if (k === 'code') return this.openCodeWaiting(res.agentId, res.openUrl);
      this.openNewChatUrlForm(res.agentId, k, res.openUrl);
    };
    input.oninput = () => {
      err.textContent = '';
      input.removeAttribute('aria-invalid');
    };

    form.append(
      el('p', 'dlead', '新しい Claude の名前と種類を決めてください。Claude Desktop に新しいセッションを開きます（最初のメッセージは入力欄に入るので、送信してください）。'),
      label,
      kinds,
      err,
      foot,
    );
    this.show([this.header(zone, `${zone.dept.name} に Claude を追加`), form], input);
    input.select();
  }

  /** Code：送信されるのを待つ（フックで紐づいたら sessionLinked で閉じる） */
  private openCodeWaiting(agentId: string, openUrl: string): void {
    const agent = this.deps.agent(agentId);
    const zone = agent && this.deps.zone(agent.zoneId);
    if (!agent || !zone) return this.close();
    this.waitingAgentId = agentId;
    const wait = el('p', 'dnote dwait', '⏳ 送信を待っています…');
    wait.setAttribute('role', 'status');
    const foot = el('div', 'dfoot');
    const again = el('button', 'dbtn', 'Desktop をもう一度開く');
    again.type = 'button';
    again.onclick = () => this.deps.openUrl(openUrl);
    const close = el('button', 'dbtn primary', '閉じる');
    close.type = 'button';
    close.onclick = () => this.close();
    foot.append(again, close);
    this.show(
      [
        this.header(zone, `${agent.name}（${zone.dept.name}）`),
        el('p', 'dlead', `Claude Desktop に新しい Code セッションを開きました。入力欄のメッセージを送信すると、自動で「${agent.name}」に紐づきます。`),
        wait,
        el('p', 'dnote', '閉じても、送信すれば裏で紐づきます。メッセージ末尾の [claude-company:…] は紐づけの目印なので消さないでください。'),
        foot,
      ],
      close,
    );
  }

  /** Code のセッションが紐づいた（待っている画面なら閉じる） */
  sessionLinked(agentId: string): void {
    if (this.waitingAgentId === agentId && this.dlg.open) this.close();
  }

  /** チャット・Cowork：開いたセッションの URL を貼ってもらう */
  private openNewChatUrlForm(agentId: string, kind: NewSessionKind, openUrl: string): void {
    const agent = this.deps.agent(agentId);
    const zone = agent && this.deps.zone(agent.zoneId);
    if (!agent || !zone) return this.close();
    const what = kind === 'cowork' ? 'Cowork のタスク' : 'チャット';
    this.openUrlForm({
      zone,
      title: `${agent.name}（${zone.dept.name}）`,
      lead: `Claude Desktop に新しい${what}を開きました。入力欄のメッセージを送信して会話が始まったら、その URL をここに貼ってください（最初の返答でも案内されます）。`,
      fieldName: `${what}の URL`,
      backLabel: 'あとで',
      back: () => this.close(),
      clipboard: true,
      submit: (url) => this.deps.linkSession(agentId, url, false),
    });
    const reopen = el('button', 'dbtn dlinkbtn', 'Desktop をもう一度開く');
    reopen.type = 'button';
    reopen.onclick = () => this.deps.openUrl(openUrl);
    this.body.querySelector('.dfield')?.after(reopen);
  }

  /** Claude のセッション：部署のプロジェクトを開き、そこで始めたセッションの URL を貼る */
  private openSessionForm(agentId: string): void {
    const agent = this.deps.agent(agentId);
    const zone = agent && this.deps.zone(agent.zoneId);
    if (!agent || !zone) return;
    if (zone.dept.claudeProjectUrl) this.deps.openUrl(toClaudeDesktopUrl(zone.dept.claudeProjectUrl));
    this.openUrlForm({
      zone,
      title: `${agent.name}（${zone.dept.name}）`,
      lead: `Claude Desktop で「${zone.dept.name}」のプロジェクトを開きました。そこで新しいチャット（Cowork ならタスク）を始めたら、その URL をここに貼ってください。「${agent.name}」のセッションとして紐づけます。`,
      fieldName: 'セッションの URL',
      back: () => this.openAgentMenu(agentId),
      submit: (url) => this.deps.linkSession(agentId, url),
    });
  }

  private openUrlForm(o: UrlFormOptions, error?: string, value = ''): void {
    const form = el('form', 'dform');
    form.noValidate = true;
    const label = el('label', 'dfield');
    label.append(el('span', 'dfieldname', o.fieldName));
    const input = el('input', 'dinput');
    input.type = 'url';
    input.placeholder = 'https://claude.ai/…';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.value = value;
    label.append(input);
    const err = this.errorLine(error);
    if (error) input.setAttribute('aria-invalid', 'true');

    const foot = el('div', 'dfoot');
    const back = el('button', 'dbtn', o.backLabel ?? '← 戻る');
    back.type = 'button';
    back.onclick = o.back;
    const save = el('button', 'dbtn primary', '紐づける');
    if (o.clipboard && navigator.clipboard?.readText) {
      // クリップボードの URL を入れる（読めなければ、手で貼ってもらう）
      const paste = el('button', 'dbtn dpaste', '📋 クリップボードから貼る');
      paste.type = 'button';
      paste.onclick = async () => {
        try {
          input.value = (await navigator.clipboard.readText()).trim();
          input.dispatchEvent(new Event('input'));
          input.focus();
        } catch {
          err.textContent = 'クリップボードを読めませんでした。入力欄に貼り付けてください';
        }
      };
      label.append(paste);
    }
    save.type = 'submit';
    foot.append(back, save);

    form.onsubmit = async (e) => {
      e.preventDefault();
      save.disabled = back.disabled = input.disabled = true;
      save.textContent = '保存しています…';
      const res = await o.submit(input.value);
      if (!res.ok) {
        this.openUrlForm(o, res.error, input.value);
        this.body.querySelector<HTMLInputElement>('.dinput')?.select();
        return;
      }
      if (o.done) o.done();
      else this.close();
    };
    input.oninput = () => {
      err.textContent = '';
      input.removeAttribute('aria-invalid');
    };

    form.append(el('p', 'dlead', o.lead), label, err, foot);
    this.show([this.header(o.zone, o.title), form], input);
  }

  // ---------- 部品 ----------

  private errorLine(error?: string): HTMLParagraphElement {
    const err = el('p', 'derr', error ?? '');
    err.setAttribute('role', 'alert');
    return err;
  }

  private header(zone: ZoneLayout, title: string): HTMLElement {
    const h = el('div', 'dhead');
    h.style.setProperty('--zc', zone.dept.color);
    const t = el('h2', 'dtitle');
    t.id = 'dlg-title';
    t.append(el('i', 'zcode', zone.code), document.createTextNode(title));
    const x = el('button', 'dclose', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', '閉じる');
    x.onclick = () => this.close();
    h.append(t, x);
    return h;
  }

  private menuItem(icon: string, label: string, sub: string): HTMLButtonElement {
    const b = el('button', 'ditem');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    const text = el('span', 'dtext');
    text.append(el('span', 'dlabel', label), el('span', 'dsub', sub));
    b.append(el('span', 'dicon', icon), text);
    return b;
  }
}

/** 「3分前」のような表示 */
function timeAgo(iso: string): string {
  const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 60) return 'たった今';
  if (sec < 3600) return `${Math.floor(sec / 60)}分前`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}時間前`;
  return `${Math.floor(sec / 86400)}日前`;
}
