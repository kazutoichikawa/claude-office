import type { ShelfItemInput } from '@/domain/types';
/** 1部署（1部屋）の席数 = 部署に置けるセッションの上限（画面・API で共通） */
export const SEATS_PER_DEPARTMENT = 10;

/** 部署の並び順を grid_col / grid_row に入れるときの段数。画面での配置は floorPlan.ts で決める */
export const OFFICE_ROWS = 2;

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

/** ID から決まる、いつも同じ体の色（まだセッションの無いタスクの Claude） */
export const claudeColorOf = (id: string): string => CLAUDE_COLORS[[...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 0) % CLAUDE_COLORS.length];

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
/** 金額の上限（32ビットの整数に収まる範囲） */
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

export const SHELF_TITLE_MAX = 80;
export const SHELF_URL_MAX = 2000;
/** 本棚の資料に使える URL の種類。javascript: などは開くと危ないので、Web だけにする */
const SHELF_PROTOCOLS = ['http:', 'https:'];

/** 本棚の資料の追加・編集の入力 */
export function validateShelfItem(raw: unknown): Check<ShelfItemInput> {
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: '入力を確認してください' };
  const r = raw as Record<string, unknown>;
  const title = checkText(r.title, '資料の名前', SHELF_TITLE_MAX);
  if (!title.ok) return title;
  const url = checkText(r.url, 'URL', SHELF_URL_MAX);
  if (!url.ok) return url;
  if (!URL.canParse(url.value) || !SHELF_PROTOCOLS.includes(new URL(url.value).protocol)) {
    return { ok: false, error: 'URL は http:// か https:// で始まる形で入力してください' };
  }
  return { ok: true, value: { title: title.value, url: url.value } };
}

/** 資料の一覧に、名前の下に出す行き先（サイトとパス） */
export function shelfUrlLabel(url: string): string {
  const u = new URL(url);
  const path = u.pathname.replace(/\/$/, '');
  try {
    return u.host + decodeURIComponent(path);
  } catch {
    return u.host + path; // % の並びが文字に戻せない
  }
}

type ProductFields = { name?: string; description?: string; targetRevenue?: number; url?: string | null };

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
