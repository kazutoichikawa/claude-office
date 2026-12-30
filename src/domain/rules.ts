/** 1部署（1部屋）の席数 = 部署に置けるセッションの上限（画面・API で共通） */
export const SEATS_PER_DEPARTMENT = 10;

/** 部署の並び順を grid_col / grid_row に入れるときの段数。画面での列の数は、枠の幅で決める（floorColumns） */
export const OFFICE_ROWS = 2;

/** フロアの枠がこの幅（px）以上なら3列、狭ければ2列 */
export const WIDE_FLOOR = 840;

/** フロアに並べる部屋の列の数。境目の幅で行ったり来たりしないよう、3列から2列に戻すのは少し狭くなってから */
export const floorColumns = (width: number, current: number): 2 | 3 => (width >= (current === 3 ? WIDE_FLOOR - 40 : WIDE_FLOOR) ? 3 : 2);

/** 新しい部署に順に割り当てる色 */
export const DEPARTMENT_COLORS = ['#4aa3df', '#4fbf8f', '#f2b84b', '#e0705a', '#b06fd8', '#e86fa6', '#5fc6c1', '#c9a15b'];

/** 並び順で i 番目（0 始まり）の部署の区画。左の列から、上の段・下の段の順 */
export const cellOf = (i: number): { col: number; row: number } => ({ col: Math.floor(i / OFFICE_ROWS), row: i % OFFICE_ROWS });

/** 空いている最初の区画（左の列から、上の段・下の段の順） */
export function nextFreeCell(taken: { col: number; row: number }[]): { col: number; row: number } {
  const used = new Set(taken.map((t) => `${t.col},${t.row}`));
  for (let i = 0; ; i++) {
    const cell = cellOf(i);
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

/** プロダクト名・費用項目・売上項目・詳細の上限文字数、金額の上限（画面・API・DB で共通） */
export const PRODUCT_NAME_MAX = 40;
export const PRODUCT_DESCRIPTION_MAX = 5000;
export const LEDGER_ITEM_MAX = 40;
/** Postgres の integer の上限 */
export const AMOUNT_MAX = 2147483647;

export type Check<T> = { ok: true; value: T } | { ok: false; error: string };

/** 前後の空白を除いて 1〜max 文字の文字列か */
function checkText(raw: unknown, label: string, max: number): Check<string> {
  const v = typeof raw === 'string' ? raw.trim() : '';
  if (!v) return { ok: false, error: `${label}を入力してください` };
  if ([...v].length > max) return { ok: false, error: `${label}は${max}文字以内にしてください` };
  return { ok: true, value: v };
}

export const validateProductName = (raw: unknown): Check<string> => checkText(raw, 'プロダクト名', PRODUCT_NAME_MAX);

export const validateLedgerItem = (raw: unknown, label: string): Check<string> => checkText(raw, label, LEDGER_ITEM_MAX);

/** 詳細（長文）。空でもよい。字下げや空行は入力のまま残し、空白だけなら空にする */
export function validateProductDescription(raw: unknown): Check<string> {
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  if (typeof raw !== 'string') return { ok: false, error: '詳細は文字で入力してください' };
  const v = raw.trim() ? raw : '';
  if ([...v].length > PRODUCT_DESCRIPTION_MAX) {
    return { ok: false, error: `詳細は${PRODUCT_DESCRIPTION_MAX}文字以内にしてください` };
  }
  return { ok: true, value: v };
}

/** 0 以上の整数（円）。数字の文字列も受け付け、全角数字は半角に、桁区切りの「,」は取り除く */
export function validateAmount(raw: unknown, label: string): Check<number> {
  const bad: Check<number> = { ok: false, error: `${label}は0以上の整数で入力してください` };
  let n: number;
  if (typeof raw === 'number') n = raw;
  else if (typeof raw === 'string') {
    const s = raw.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[,，]/g, '').trim();
    if (!/^\d+$/.test(s)) return bad;
    n = Number(s);
  } else return bad;
  if (!Number.isInteger(n) || n < 0) return bad;
  if (n > AMOUNT_MAX) return { ok: false, error: `${label}が大きすぎます` };
  return { ok: true, value: n };
}

/** プロダクトの URL。空なら null、それ以外は http(s) の URL のみ */
export function validateProductUrl(raw: unknown): Check<string | null> {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, error: 'URL を確認してください' };
  const v = raw.trim();
  if (!v) return { ok: true, value: null };
  try {
    const u = new URL(v);
    if (u.protocol === 'http:' || u.protocol === 'https:') return { ok: true, value: v };
  } catch {
    // 下でエラーにする
  }
  return { ok: false, error: 'URL は http:// か https:// で始まる形で入力してください' };
}

/** 資料を置く Obsidian の保管庫の名前（保管庫は1つ） */
export const OBSIDIAN_VAULT = 'Obsidian Vault';
export const DOC_PATH_MAX = 300;

/** Obsidian で開く URL（obsidian://open?vault=…&file=…）の保管庫とファイル。開く先が無い・形が違えば null */
function parseObsidianOpenUrl(v: string): { vault: string; file: string } | null {
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  if (u.protocol !== 'obsidian:' || u.host !== 'open') return null;
  const vault = u.searchParams.get('vault')?.trim() ?? '';
  const file = u.searchParams.get('file')?.trim() ?? '';
  return vault && file ? { vault, file } : null;
}

const isObsidianUrl = (v: string) => /^obsidian:/i.test(v);

/**
 * 保管庫の中のパスにする。Mac のフルパス（/Users/…/Obsidian Vault/…、~/Documents/Obsidian Vault/…）なら
 * 保管庫のフォルダ名より後ろを取り出す。区切りは / にそろえ、前後の空白と先頭・末尾の / を除く
 */
function vaultRelative(path: string): string {
  const segs = path.trim().replaceAll('\\', '/').split('/');
  const i = segs.indexOf(OBSIDIAN_VAULT);
  return (i >= 0 ? segs.slice(i + 1) : segs).join('/').replace(/^\/+|\/+$/g, '').trim();
}

/**
 * プロダクトの資料フォルダ（Obsidian の保管庫の中のパス。例：Claude Company/副業）。空なら null。.. は不可。
 * - Mac のフルパスで入れても、保管庫の中のパスにして保存する
 * - Obsidian の「Obsidian URL をコピー」で取った URL（ノートを指す）は、そのまま保存して、そのノートを開く
 */
export function validateDocPath(raw: unknown): Check<string | null> {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, error: '資料フォルダのパスを確認してください' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (isObsidianUrl(trimmed)) {
    if (!parseObsidianOpenUrl(trimmed)) {
      return { ok: false, error: 'Obsidian の URL は「Obsidian URL をコピー」で取ったもの（obsidian://open?vault=…&file=…）を入れてください' };
    }
    if ([...trimmed].length > DOC_PATH_MAX) return { ok: false, error: `資料フォルダのパスは${DOC_PATH_MAX}文字以内にしてください` };
    return { ok: true, value: trimmed };
  }
  const v = vaultRelative(trimmed);
  if (!v) return { ok: false, error: `「${OBSIDIAN_VAULT}」の中のフォルダを指定してください` };
  if (v.split('/').some((s) => s.trim() === '..')) return { ok: false, error: '資料フォルダのパスに .. は使えません' };
  if ([...v].length > DOC_PATH_MAX) return { ok: false, error: `資料フォルダのパスは${DOC_PATH_MAX}文字以内にしてください` };
  return { ok: true, value: v };
}

/**
 * 資料を Obsidian で開く URL。
 * - 保存した Obsidian の URL（ノート）は、そのまま開く
 * - フォルダは Obsidian の「開く」では開けないので、検索（path:"フォルダ"）で中のノートを一覧にする
 */
export function obsidianFolderUrl(docPath: string): string {
  if (isObsidianUrl(docPath)) return docPath;
  const query = `path:"${vaultRelative(docPath)}"`;
  return `obsidian://search?vault=${encodeURIComponent(OBSIDIAN_VAULT)}&query=${encodeURIComponent(query)}`;
}

/** 画面に出す資料フォルダ（URL は中のパス、別の保管庫なら「保管庫：パス」で見せる） */
export function docPathLabel(docPath: string): string {
  if (!isObsidianUrl(docPath)) return vaultRelative(docPath);
  const o = parseObsidianOpenUrl(docPath);
  if (!o) return docPath;
  return o.vault === OBSIDIAN_VAULT ? o.file : `${o.vault}：${o.file}`;
}

type ProductFields = { name?: string; description?: string; targetRevenue?: number; url?: string | null; docPath?: string | null };

/**
 * プロダクトの作成・編集の入力。partial=false（作成）なら name 必須で、省略した項目は既定値。
 * partial=true（編集）なら送られた項目だけを返す。
 */
export function validateProductInput(raw: unknown, partial: boolean): Check<ProductFields> {
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: '入力を確認してください' };
  const r = raw as Record<string, unknown>;
  const out: ProductFields = {};
  const has = (k: string) => k in r && r[k] !== undefined;
  if (!partial || has('name')) {
    const c = validateProductName(r.name);
    if (!c.ok) return c;
    out.name = c.value;
  }
  if (!partial || has('description')) {
    const c = validateProductDescription(r.description);
    if (!c.ok) return c;
    out.description = c.value;
  }
  if (!partial || has('targetRevenue')) {
    const c = has('targetRevenue') ? validateAmount(r.targetRevenue, '目標売上') : ({ ok: true, value: 0 } as const);
    if (!c.ok) return c;
    out.targetRevenue = c.value;
  }
  if (!partial || has('url')) {
    const c = validateProductUrl(r.url);
    if (!c.ok) return c;
    out.url = c.value;
  }
  if (!partial || has('docPath')) {
    const c = validateDocPath(r.docPath);
    if (!c.ok) return c;
    out.docPath = c.value;
  }
  return { ok: true, value: out };
}

/** 費用・売上実績の1行の入力 */
export function validateLedgerInput(raw: unknown, label: '費用項目' | '売上項目'): Check<{ item: string; amount: number }> {
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: '入力を確認してください' };
  const r = raw as Record<string, unknown>;
  const item = validateLedgerItem(r.item, label);
  if (!item.ok) return item;
  const amount = validateAmount(r.amount, '金額');
  if (!amount.ok) return amount;
  return { ok: true, value: { item: item.value, amount: amount.value } };
}

const yen = new Intl.NumberFormat('ja-JP');
/** 120000 → ¥120,000 */
export const formatYen = (n: number): string => `¥${yen.format(n)}`;

/** 部署の並び順（部署 ID の配列）。今ある部署をちょうど1回ずつ含むこと */
export function validateDepartmentOrder(raw: unknown, existingIds: string[]): Check<string[]> {
  const bad: Check<string[]> = { ok: false, error: '部署の並び順が正しくありません。画面を読み込み直してください' };
  if (!Array.isArray(raw) || raw.length !== existingIds.length || !raw.every((x) => typeof x === 'string')) return bad;
  const ids = raw as string[];
  const known = new Set(existingIds);
  if (new Set(ids).size !== ids.length || !ids.every((id) => known.has(id))) return bad;
  return { ok: true, value: ids };
}
