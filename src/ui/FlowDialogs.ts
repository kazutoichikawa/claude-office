import type { Session } from '../domain/types';
import type { ZoneLayout } from '../game/world/officeLayout';
import { FLOW_ARGS_MAX, validateFlow, type DepartmentFlow, type FlowRun } from '../domain/flow';
import type { FlowInfo } from '../services/dataSource';
import { el } from './dom';

type Result = { ok: true } | { ok: false; error: string };

export interface FlowDialogDeps {
  zone(zoneId: string): ZoneLayout | undefined;
  /** 部署のセッション（席の順） */
  sessions(zoneId: string): Session[];
  load(zoneId: string): Promise<FlowInfo>;
  skills(zoneId: string): Promise<string[]>;
  runs(zoneId: string): Promise<FlowRun[]>;
  save(zoneId: string, flow: DepartmentFlow): Promise<Result>;
  run(zoneId: string): Promise<Result>;
}

const TRIGGER_LABEL: Record<FlowRun['trigger'], string> = { manual: 'アプリから', detected: '手で実行', flow: '前の工程から', webhook: 'Webhook' };
const STATUS_LOOK: Record<FlowRun['status'], { icon: string; label: string }> = {
  waiting: { icon: '📱', label: '承認待ち' },
  running: { icon: '⏳', label: '実行中' },
  succeeded: { icon: '✅', label: '完了' },
  failed: { icon: '⚠️', label: '失敗' },
};

const time = (iso: string) =>
  new Date(iso).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

/**
 * 部署のフローの編集ダイアログ。
 * 部署の Claude Code のセッションごとに「実行するスキル」「追加の指示」「次のセッション」を決めて保存し、
 * 「フローを実行」で開始点の工程から順に動かす。下に直近の実行記録（結果は outputs/ のフォルダ）を出す
 */
export class FlowDialogs {
  private dlg: HTMLDialogElement;
  private body: HTMLDivElement;
  private returnFocus: HTMLElement | null = null;
  /** 開いている部署（実行記録の更新に使う） */
  private zoneId: string | null = null;
  private runsBox: HTMLElement | null = null;

  constructor(private readonly deps: FlowDialogDeps) {
    this.dlg = el('dialog', 'dlg fdlg');
    this.dlg.setAttribute('aria-labelledby', 'fdlg-title');
    this.body = el('div', 'dbody');
    this.dlg.append(this.body);
    document.body.append(this.dlg);
    this.dlg.addEventListener('click', (e) => { if (e.target === this.dlg) this.close(); });
    this.dlg.addEventListener('close', () => {
      this.zoneId = null;
      this.runsBox = null;
      this.returnFocus?.focus();
      this.returnFocus = null;
    });
  }

  close(): void {
    if (this.dlg.open) this.dlg.close();
  }

  async open(zoneId: string, opener?: HTMLElement): Promise<void> {
    const zone = this.deps.zone(zoneId);
    if (!zone) return;
    if (opener) this.returnFocus = opener;
    this.zoneId = zoneId;
    this.show([this.header(zone), el('p', 'dnote', '読み込んでいます…')], null);
    let flow: FlowInfo;
    let skills: string[];
    try {
      [flow, skills] = await Promise.all([this.deps.load(zoneId), this.deps.skills(zoneId)]);
    } catch (e) {
      this.show([this.header(zone), el('p', 'derr', e instanceof Error ? e.message : 'フローを読み込めませんでした')], null);
      return;
    }
    if (!this.dlg.open || this.zoneId !== zoneId) return;
    this.render(zone, flow, skills);
  }

  /** 実行が始まった・終わった（開いている部署なら記録を読み直す） */
  runChanged(run: FlowRun): void {
    if (this.zoneId === run.departmentId) void this.refreshRuns(run.departmentId);
  }

  private render(zone: ZoneLayout, flow: FlowInfo, skills: string[], error?: string): void {
    const sessions = this.deps.sessions(zone.dept.id);
    const eligible = new Set(flow.eligible);
    const code = sessions.filter((s) => eligible.has(s.id));
    const listId = `fskills-${zone.dept.id}`;
    const datalist = el('datalist');
    datalist.id = listId;
    datalist.append(...skills.map((s) => Object.assign(el('option'), { value: s })));

    const rows = el('div', 'frows');
    const inputs = new Map<string, { skill: HTMLInputElement; args: HTMLInputElement; next: Map<string, HTMLInputElement> }>();
    for (const s of sessions) {
      const row = el('section', 'frow');
      const title = el('h3', 'fname', s.title);
      const mode = flow.modes[s.id];
      if (mode) title.append(el('span', `fmode ${mode}`, mode === 'auto' ? '自動（Code）' : 'スマホで承認'));
      row.append(title);
      if (!eligible.has(s.id)) {
        row.classList.add('fdisabled');
        row.append(el('p', 'fnote', 'フローに入れられません（Claude Code と連携するか、セッションの URL を紐づけてください）'));
        rows.append(row);
        continue;
      }
      const step = flow.steps.find((x) => x.sessionId === s.id);
      const skill = el('input', 'dinput');
      skill.type = 'text';
      skill.placeholder = 'スキル名（空ならフローに入れない）';
      skill.autocomplete = 'off';
      skill.spellcheck = false;
      skill.setAttribute('list', listId);
      skill.setAttribute('aria-label', `${s.title}が実行するスキル`);
      skill.value = step?.skill ?? '';
      const args = el('input', 'dinput');
      args.type = 'text';
      args.placeholder = '追加の指示（任意）';
      args.maxLength = FLOW_ARGS_MAX;
      args.setAttribute('aria-label', `${s.title}への追加の指示`);
      args.value = step?.args ?? '';
      const skillRow = el('div', 'fskill');
      skillRow.append(el('span', 'fslash', '/'), skill);

      const next = new Map<string, HTMLInputElement>();
      const nextBox = el('div', 'fnext');
      nextBox.append(el('span', 'dfieldname', '終わったら →'));
      for (const t of code) {
        if (t.id === s.id) continue;
        const lab = el('label', 'fchip');
        const cb = el('input');
        cb.type = 'checkbox';
        cb.checked = flow.edges.some((e) => e.from === s.id && e.to === t.id);
        lab.append(cb, document.createTextNode(t.title));
        nextBox.append(lab);
        next.set(t.id, cb);
      }
      if (!next.size) nextBox.append(el('span', 'fnote', 'つなげるほかのセッションがありません'));
      row.append(skillRow, args, nextBox);
      const hook = flow.webhooks[s.id];
      if (hook) row.append(this.webhookBox(s.title, hook));
      rows.append(row);
      inputs.set(s.id, { skill, args, next });
    }

    const collect = (): DepartmentFlow => {
      const steps = [...inputs].filter(([, i]) => i.skill.value.trim()).map(([id, i]) => ({
        sessionId: id,
        skill: i.skill.value.trim().replace(/^\//, ''),
        args: i.args.value,
      }));
      const inFlow = new Set(steps.map((x) => x.sessionId));
      const edges = [...inputs].flatMap(([from, i]) =>
        [...i.next].filter(([to, cb]) => cb.checked && inFlow.has(from) && inFlow.has(to)).map(([to]) => ({ from, to })),
      );
      return { steps, edges };
    };

    const err = el('p', 'derr', error ?? '');
    err.setAttribute('role', 'alert');
    const foot = el('div', 'dfoot');
    const close = el('button', 'dbtn', '閉じる');
    close.type = 'button';
    close.onclick = () => this.close();
    const actions = el('div', 'factions');
    const save = el('button', 'dbtn', '保存');
    save.type = 'button';
    const run = el('button', 'dbtn primary', '保存して実行');
    run.type = 'button';
    actions.append(save, run);
    foot.append(close, actions);

    const submit = async (andRun: boolean) => {
      const f = collect();
      const check = validateFlow(f, code.map((s) => s.id));
      if (!check.ok) return void (err.textContent = check.error);
      if (andRun && !check.value.steps.length) return void (err.textContent = 'スキルを決めたセッションがありません');
      err.textContent = '';
      save.disabled = run.disabled = true;
      const saved = await this.deps.save(zone.dept.id, check.value);
      if (saved.ok && andRun) {
        const started = await this.deps.run(zone.dept.id);
        if (!started.ok) err.textContent = started.error;
      } else if (!saved.ok) err.textContent = saved.error;
      save.disabled = run.disabled = false;
      void this.refreshRuns(zone.dept.id);
    };
    save.onclick = () => void submit(false);
    run.onclick = () => void submit(true);
    rows.addEventListener('input', () => (err.textContent = ''));

    const lead = el(
      'p',
      'dlead',
      'セッションごとに実行するスキルを決め、終わったら次に動くセッションを選びます。前のセッションの作業が終わる（Webhook が叩かれる・Code が使い終える）と、次のセッションが動きます。次が Code なら裏で自動実行、それ以外はスマホに通知して、承認ページからそのセッションで実行してもらいます。',
    );
    const note = el(
      'p',
      'dnote',
      '自動（Code）の工程は裏で実行し、そのセッションで許可済みの操作だけ行います。スマホで承認の工程は、プロンプトを作ってスマホ（ntfy）に通知し、承認ページからそのセッションを開いて実行してもらいます。各工程の Webhook が叩かれると完了になり、次へ進みます。前の工程の結果は次に渡し、outputs/ のフォルダにも残します。',
    );
    if (!flow.notify) {
      note.append(el('br'), el('strong', undefined, 'NTFY_TOPIC が未設定のため、スマホには通知されません（承認ページは実行の記録から開けます）。'));
    }
    this.runsBox = el('section', 'fruns');
    this.runsBox.append(el('h3', 'zprodh', '実行の記録'));
    this.show([this.header(zone), lead, rows, datalist, err, foot, note, this.runsBox], rows.querySelector('input'));
    void this.refreshRuns(zone.dept.id);
  }

  private async refreshRuns(zoneId: string): Promise<void> {
    const box = this.runsBox;
    if (!box) return;
    let runs: FlowRun[];
    try {
      runs = await this.deps.runs(zoneId);
    } catch {
      return;
    }
    if (box !== this.runsBox) return;
    const names = new Map(this.deps.sessions(zoneId).map((s) => [s.id, s.title]));
    const list = el('ul', 'frunlist');
    if (!runs.length) list.append(el('li', 'pempty', 'まだ実行していません'));
    for (const r of runs) {
      const li = el('li', `frun ${r.status}`);
      const look = STATUS_LOOK[r.status];
      const head = el('div', 'frunhead');
      head.append(
        el('span', undefined, `${look.icon} ${names.get(r.sessionId) ?? '（削除済み）'}`),
        el('code', undefined, `/${r.skill}`),
        el('span', 'fmeta', `${look.label}・${TRIGGER_LABEL[r.trigger]}・${time(r.startedAt)}`),
      );
      li.append(head);
      if (r.outputDir) li.append(el('div', 'fpath', r.outputDir));
      if (r.approvalToken && (r.status === 'waiting' || r.status === 'running')) {
        const a = el('a', 'flink', '承認ページを開く');
        a.href = `/api/flow/approve/${encodeURIComponent(r.approvalToken)}`;
        a.target = '_blank';
        a.rel = 'noopener';
        li.append(a);
      }
      if (r.deniedCount) li.append(el('div', 'fmeta', `許可されていない操作を ${r.deniedCount} 件断りました`));
      if (r.error) li.append(el('div', 'ferr', r.error));
      list.append(li);
    }
    box.querySelector('.frunlist')?.remove();
    box.append(list);
  }

  /** 工程の Webhook の URL（コピー）と、セッションのスキルに書いておく一文（コピー） */
  private webhookBox(name: string, url: string): HTMLElement {
    const box = el('details', 'fhook');
    box.append(el('summary', undefined, 'この工程の Webhook'));
    const code = el('code', 'fpath', url);
    const copy = (label: string, text: string) => {
      const b = el('button', 'dbtn fcopy', label);
      b.type = 'button';
      b.onclick = async () => {
        try {
          await navigator.clipboard.writeText(text);
          b.textContent = 'コピーしました';
        } catch {
          b.textContent = 'コピーできませんでした';
        }
        setTimeout(() => (b.textContent = label), 1500);
      };
      return b;
    };
    const line = `作業がすべて終わったら、最後に次のコマンドで結果を知らせてください。\ncurl -X POST '${url}' -H 'content-type: text/plain' --data-binary '<結果の要約>'`;
    const btns = el('div', 'factions');
    btns.append(copy('URL をコピー', url), copy('スキルに書く一文をコピー', line));
    box.append(
      el('p', 'fnote', `「${name}」の作業が終わったときにこの URL に POST すると、次の工程へ進みます（本文が結果として次に渡ります）。同じ Wi-Fi の中から届きます。`),
      code,
      btns,
    );
    return box;
  }

  private show(children: HTMLElement[], focus: HTMLElement | null): void {
    this.body.replaceChildren(...children);
    if (!this.dlg.open) this.dlg.showModal();
    focus?.focus();
  }

  private header(zone: ZoneLayout): HTMLElement {
    const h = el('div', 'dhead');
    h.style.setProperty('--zc', zone.dept.color);
    const t = el('h2', 'dtitle');
    t.id = 'fdlg-title';
    t.append(el('i', 'zcode', zone.code), document.createTextNode(`${zone.dept.name} のフロー`));
    const x = el('button', 'dclose', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', '閉じる');
    x.onclick = () => this.close();
    h.append(t, x);
    return h;
  }
}
