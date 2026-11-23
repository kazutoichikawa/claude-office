/**
 * 部署内のセッションフロー（画面・サーバーで共通の決まり）。
 * 各セッションに実行するスキルを決め、矢印（from → to）でつなぐ。前のセッションがスキルの作業を終えたら、次のセッションがそのスキルを実行する。
 */

/** フローの1工程（部署の Claude Code のセッション1つ） */
export interface FlowStep {
  sessionId: string;
  /** 実行するスキル（/ を付けない名前。例 weekly-report、superpowers:brainstorming） */
  skill: string;
  /** スキルに添える追加の指示（任意） */
  args: string;
  /** この工程の Webhook のトークン（サーバーが発行。保存時は送らなくてよい） */
  webhookToken?: string;
}

/** 矢印：from が終わったら to を実行する */
export interface FlowEdge {
  from: string;
  to: string;
}

export interface DepartmentFlow {
  steps: FlowStep[];
  edges: FlowEdge[];
}

/**
 * 工程の実行のきっかけ：manual=アプリの「フローを実行」/ detected=Desktop で手で使い終えた（Code のフック）/
 * flow=前の工程から / webhook=工程の Webhook が叩かれた
 */
export type FlowTrigger = 'manual' | 'detected' | 'flow' | 'webhook';
/** waiting=承認待ち（スマホに通知済み）/ running=実行中 / succeeded=完了 / failed=失敗・取り消し */
export type FlowRunStatus = 'waiting' | 'running' | 'succeeded' | 'failed';

/**
 * 工程の動かし方：auto=Claude Code と連携済みで作業フォルダが分かる → 裏で自動実行 /
 * approval=それ以外で URL のあるセッション → スマホに通知して承認、そのセッションの中でスキルを実行してもらう / null=フローに入れられない
 */
export type StepMode = 'auto' | 'approval';

export function stepMode(s: { claudeCodeSessionId?: string; claudeCodeCwd?: string; url?: string }): StepMode | null {
  if (s.claudeCodeSessionId && s.claudeCodeCwd) return 'auto';
  return s.url ? 'approval' : null;
}

/** セッション自身に Webhook を叩いてもらう一文（工程のプロンプトの最後に入れる） */
export function webhookInstruction(url: string): string {
  return [
    '作業がすべて終わったら、最後に次のコマンドで結果を知らせてください（<結果の要約> を書き換えて実行）。',
    `curl -X POST '${url}' -H 'content-type: text/plain' --data-binary '<結果の要約>'`,
  ].join('\n');
}

/** 工程の実行記録 */
export interface FlowRun {
  id: string;
  departmentId: string;
  sessionId: string;
  skill: string;
  trigger: FlowTrigger;
  status: FlowRunStatus;
  parentRunId: string | null;
  /** 結果のファイルを置いたフォルダ（outputs/…） */
  outputDir: string | null;
  resultText: string | null;
  error: string | null;
  /** 工程で送る（送った）プロンプト */
  prompt: string | null;
  /** 承認ページのトークン（承認で動かす工程だけ）。/api/flow/approve/<token> */
  approvalToken: string | null;
  /** 許可されておらず断った操作の数 */
  deniedCount: number;
  startedAt: string;
  finishedAt: string | null;
}

/** スキル名の形（英数字・-・_・. と、プラグインの「名前:スキル」） */
export const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*(:[A-Za-z0-9][A-Za-z0-9._-]*)?$/;

/** from → to の矢印を足すと輪になるか（to から矢印をたどって from に戻れるなら輪）。自分自身への矢印も輪 */
export function wouldCreateCycle(edges: FlowEdge[], from: string, to: string): boolean {
  if (from === to) return true;
  const seen = new Set<string>();
  const stack = [to];
  for (let cur = stack.pop(); cur !== undefined; cur = stack.pop()) {
    if (cur === from) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    stack.push(...successors(edges, cur));
  }
  return false;
}

/** id が終わったら実行するセッション（矢印の先） */
export const successors = (edges: FlowEdge[], id: string): string[] => edges.filter((e) => e.from === id).map((e) => e.to);

/** フローの開始点（入ってくる矢印が無い工程） */
export function startNodes(stepIds: string[], edges: FlowEdge[]): string[] {
  const targets = new Set(edges.map((e) => e.to));
  return stepIds.filter((id) => !targets.has(id));
}

/**
 * フックから「スキルを使った」ことを読み取る。使ったスキル名、無ければ null。
 * - PreToolUse の Skill ツール（tool_input.skill）
 * - UserPromptSubmit の prompt が /スキル名 で始まる（スラッシュコマンドとして呼んだ）
 */
export function detectSkillUse(hook: { hook_event_name?: unknown; tool_name?: unknown; tool_input?: unknown; prompt?: unknown }): string | null {
  if (hook.hook_event_name === 'PreToolUse' && hook.tool_name === 'Skill') {
    const skill = (hook.tool_input as { skill?: unknown } | undefined)?.skill;
    return typeof skill === 'string' && SKILL_NAME.test(skill) ? skill : null;
  }
  if (hook.hook_event_name === 'UserPromptSubmit' && typeof hook.prompt === 'string') {
    const m = /^\/([^\s/]+)/.exec(hook.prompt.trimStart());
    return m && SKILL_NAME.test(m[1]) ? m[1] : null;
  }
  return null;
}

/** 工程で送るプロンプト：/スキル 追加の指示（＋前の工程の結果）（＋Webhook を叩く一文） */
export function buildStepPrompt(skill: string, args: string, prevResult: string | undefined, webhookUrl?: string): string {
  const head = args.trim() ? `/${skill} ${args.trim()}` : `/${skill}`;
  const parts = [head];
  if (prevResult?.trim()) parts.push(`前の工程の結果：\n${prevResult.trim()}`);
  if (webhookUrl) parts.push(webhookInstruction(webhookUrl));
  return parts.join('\n\n');
}

/** フォルダ名に使えない文字を _ にする（. だけの名前も _ にする） */
function safeName(s: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: ファイル名から制御文字を取り除くため、わざと制御文字を指定している
  const v = s.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '_').trim();
  if (!v) return '_';
  return /^\.+$/.test(v) ? v.replace(/\./g, '_') : v;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 工程の結果を置くフォルダ（アプリのフォルダからの相対パス）：outputs/<部署名>/<セッション名>_<YYYYMMDD-HHmmss> */
export function outputDirName(department: string, session: string, at: Date): string {
  const stamp = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`;
  return `outputs/${safeName(department)}/${safeName(session)}_${stamp}`;
}

/** 追加の指示の上限文字数 */
export const FLOW_ARGS_MAX = 2000;

type FlowCheck = { ok: true; value: DepartmentFlow } | { ok: false; error: string };

/**
 * 保存するフローを検証する。eligibleIds は、その部署でフローに入れられるセッション（stepMode が null でないもの）。
 * 工程は連携済みのセッションだけ・1セッション1工程・スキル名の形。矢印は工程どうしで、輪にならないこと（同じ矢印はまとめる）
 */
export function validateFlow(raw: unknown, eligibleIds: string[]): FlowCheck {
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: 'フローの形が正しくありません' };
  const r = raw as { steps?: unknown; edges?: unknown };
  if (!Array.isArray(r.steps) || !Array.isArray(r.edges)) return { ok: false, error: 'フローの形が正しくありません' };
  const code = new Set(eligibleIds);
  const steps: FlowStep[] = [];
  for (const s of r.steps as { sessionId?: unknown; skill?: unknown; args?: unknown }[]) {
    if (typeof s?.sessionId !== 'string' || !code.has(s.sessionId)) {
      return { ok: false, error: 'フローに入れられるのは、Claude Code と連携したか、URL を紐づけたセッションだけです' };
    }
    if (steps.some((x) => x.sessionId === s.sessionId)) return { ok: false, error: '同じセッションの工程が2つあります' };
    const skill = typeof s.skill === 'string' ? s.skill.trim() : '';
    if (!SKILL_NAME.test(skill)) return { ok: false, error: `スキル名「${skill}」を確認してください（/ は付けません）` };
    const args = typeof s.args === 'string' ? s.args.trim() : '';
    if ([...args].length > FLOW_ARGS_MAX) return { ok: false, error: `追加の指示は${FLOW_ARGS_MAX}文字以内にしてください` };
    steps.push({ sessionId: s.sessionId, skill, args });
  }
  const ids = new Set(steps.map((s) => s.sessionId));
  const edges: FlowEdge[] = [];
  for (const e of r.edges as { from?: unknown; to?: unknown }[]) {
    if (typeof e?.from !== 'string' || typeof e?.to !== 'string' || !ids.has(e.from) || !ids.has(e.to)) {
      return { ok: false, error: '矢印は、スキルを決めたセッションどうしでつないでください' };
    }
    if (edges.some((x) => x.from === e.from && x.to === e.to)) continue;
    if (wouldCreateCycle(edges, e.from, e.to)) return { ok: false, error: 'つなぎ方が輪になっています（同じセッションに戻らないようにしてください）' };
    edges.push({ from: e.from, to: e.to });
  }
  return { ok: true, value: { steps, edges } };
}
