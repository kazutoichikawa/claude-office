/** 1部署（1部屋）の席数 = 部署に置けるセッションの上限（画面・API で共通） */
export const SEATS_PER_DEPARTMENT = 10;

/** オフィスの横の部屋数。部署は左上から右・下の順に空いている場所へ置く */
export const OFFICE_COLUMNS = 2;

/** 新しい部署に順に割り当てる色 */
export const DEPARTMENT_COLORS = ['#4aa3df', '#4fbf8f', '#f2b84b', '#e0705a', '#b06fd8', '#e86fa6', '#5fc6c1', '#c9a15b'];

/** 空いている最初の区画（左上から右・下の順） */
export function nextFreeCell(taken: { col: number; row: number }[]): { col: number; row: number } {
  const used = new Set(taken.map((t) => `${t.col},${t.row}`));
  for (let i = 0; ; i++) {
    const cell = { col: i % OFFICE_COLUMNS, row: Math.floor(i / OFFICE_COLUMNS) };
    if (!used.has(`${cell.col},${cell.row}`)) return cell;
  }
}

/** 部署名の上限文字数（画面・API・DB で共通） */
export const DEPARTMENT_NAME_MAX = 20;

export type NameCheck = { ok: true; name: string } | { ok: false; error: string };

/** 部署名を前後の空白を除いて検証する */
export function validateDepartmentName(raw: unknown): NameCheck {
  if (typeof raw !== 'string') return { ok: false, error: '部署名を入力してください' };
  const name = raw.trim();
  if (!name) return { ok: false, error: '部署名を入力してください' };
  if ([...name].length > DEPARTMENT_NAME_MAX) {
    return { ok: false, error: `部署名は${DEPARTMENT_NAME_MAX}文字以内にしてください` };
  }
  return { ok: true, name };
}

/** Claude の名前の上限文字数（画面・API・DB で共通） */
export const CLAUDE_NAME_MAX = 20;

/** Claude の名前を前後の空白を除いて検証する */
export function validateClaudeName(raw: unknown): NameCheck {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, error: 'Claude の名前を入力してください' };
  const name = raw.trim();
  if ([...name].length > CLAUDE_NAME_MAX) {
    return { ok: false, error: `Claude の名前は${CLAUDE_NAME_MAX}文字以内にしてください` };
  }
  return { ok: true, name };
}

/** Claude の体の色の候補。作成時にここからランダムに選ぶ */
export const CLAUDE_COLORS = [
  '#8f80ff', '#4aa3df', '#4fbf8f', '#f2b84b', '#e0705a', '#e86fa6', '#5fc6c1', '#c9a15b', '#b06fd8', '#7fb24a',
];

export const randomClaudeColor = (): string => CLAUDE_COLORS[Math.floor(Math.random() * CLAUDE_COLORS.length)];

export type ClaudeUrlCheck = { ok: true; url: string } | { ok: false; error: string };

/**
 * 部署・Claude に紐づける Claude（chat/cowork）の URL を検証する。
 * https://claude.ai/ で始まる URL なら受け付ける（/project/…、/cowork/project/…、/chat/… など）。
 * #以降は取り除いて返す。
 */
export function parseClaudeUrl(input: unknown): ClaudeUrlCheck {
  const bad: ClaudeUrlCheck = { ok: false, error: 'Claude の URL（https://claude.ai/…）を貼ってください' };
  if (typeof input !== 'string' || !input.trim()) return bad;
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return bad;
  }
  if (u.protocol !== 'https:' || u.hostname !== 'claude.ai' || u.port || u.username || u.password) return bad;
  u.hash = '';
  return { ok: true, url: u.toString() };
}

/** https://claude.ai/… を、Claude Desktop で同じ画面を開く claude://claude.ai/… に変える */
export function toClaudeDesktopUrl(webUrl: string): string {
  const u = new URL(webUrl);
  return `claude://claude.ai${u.pathname}${u.search}`;
}

/** Claude Desktop でプロジェクト一覧（「新規プロジェクト」ボタンがある画面）を開く URL */
export const CLAUDE_PROJECTS_URL = 'claude://claude.ai/projects';
