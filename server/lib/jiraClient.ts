import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { KeychainError, readToken } from '@server/lib/keychain';
import { spaceStatuses, type JiraIssue, type JiraTransition, type JiraTypeMeta, type TicketConnection, type TicketConnectionInput, type TicketProbe, type TokenSource } from '@/domain/ticket';

/**
 * Jira Cloud の REST API（v3）。スコープ付きの API トークンを使うので、サイトではなく api.atlassian.com に送る。
 * トークンは Keychain（無ければ .env の JIRA_API_TOKEN）に置き、DB・API の返事・ログには出さない
 */
const GATEWAY = 'https://api.atlassian.com/ex/jira';
const TIMEOUT_MS = 20_000;
/** ファイルを送るとき */
const UPLOAD_TIMEOUT_MS = 180_000;

/** 画面にそのまま出せるエラー（errorHandler が status と message を返す） */
export class JiraError extends Error {
  readonly expose = true;
  constructor(message: string, readonly status: number, /** Jira が返したステータス。届かなければ 0 */ readonly jiraStatus: number, /** 断られた項目 */ readonly fields: string[] = []) {
    super(message);
  }
}

/**
 * トークンと、そのある場所。Keychain に無いときだけ .env を見る（読めないときは、古い .env のものを使わずにエラーにする）。
 * どちらも毎回読む（変えたあと、サーバーを起動し直さなくてよいように）
 */
export async function findToken(): Promise<{ token: string | null; source: TokenSource | null }> {
  const saved = await readToken().catch((e: unknown) => {
    throw e instanceof KeychainError ? new JiraError(e.message, e.status, 0) : e;
  });
  if (saved) return { token: saved, source: 'keychain' };
  const file = await readFile('.env', 'utf8').then(parseEnv).catch(() => ({}) as NodeJS.Dict<string>);
  const token = (file.JIRA_API_TOKEN ?? process.env.JIRA_API_TOKEN ?? '').trim() || null;
  return { token, source: token ? 'env' : null };
}

export const jiraToken = async (): Promise<string | null> => (await findToken()).token;

type Auth = Pick<TicketConnection, 'cloudId' | 'accountEmail'>;

async function send(url: string, init: RequestInit, what: string): Promise<Response> {
  try {
    return await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(init.body instanceof FormData ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS) });
  } catch {
    // 送ったあとに切れたときは、Jira では変わっているかもしれない
    const unsure = init.method && init.method !== 'GET' ? '。変更が届いているかもしれないので、Jira を確かめてください' : '';
    throw new JiraError(`Jira に接続できませんでした（${what}）${unsure}`, 502, 0);
  }
}

function errorOf(status: number, body: { errorMessages?: string[]; errors?: Record<string, string> } | null, what: string): JiraError {
  const fields = Object.keys(body?.errors ?? {});
  const detail = [...(body?.errorMessages ?? []), ...Object.values(body?.errors ?? {})].join(' / ').slice(0, 300);
  const more = detail ? `：${detail}` : '';
  if (status === 401) return new JiraError('Jira にログインできませんでした。メールアドレスと、設定ページの API トークン（期限切れ・権限）を確かめてください', 502, status);
  if (status === 403) return new JiraError(`Jira の権限がありません（${what}）${more}`, 502, status);
  if (status === 404) return new JiraError(`Jira で見つかりませんでした（${what}）`, 404, status);
  if (status === 413) return new JiraError(`Jira に添付できる大きさか数を超えています（${what}）${more}`, 409, status);
  if (status === 429) return new JiraError('Jira への問い合わせが多すぎます。しばらく待ってからやり直してください', 502, status);
  if (status === 400 || status === 409 || status === 422) return new JiraError(`Jira が受け付けませんでした（${what}）${more}`, 409, status, fields);
  return new JiraError(`Jira がエラーを返しました（${what}、${status}）`, 502, status);
}

async function call<T>(auth: Auth, method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, what: string, body?: unknown): Promise<T> {
  const token = await jiraToken();
  if (!token) throw new JiraError('Jira の API トークンがありません。設定ページで登録してください', 409, 0);
  const form = body instanceof FormData;
  const res = await send(
    `${GATEWAY}/${encodeURIComponent(auth.cloudId)}/rest/api/3${path}`,
    {
      method,
      headers: {
        authorization: `Basic ${Buffer.from(`${auth.accountEmail}:${token}`).toString('base64')}`,
        accept: 'application/json',
        // ファイルのときの content-type は fetch が付ける。X-Atlassian-Token が無いと Jira が断る
        ...(form ? { 'x-atlassian-token': 'no-check' } : body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
    },
    what,
  );
  const text = await res.text().catch(() => '');
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // JSON でない返事（エラーのページなど）
  }
  if (!res.ok) throw errorOf(res.status, json as Parameters<typeof errorOf>[1], what);
  return json as T;
}

const issuePath = (id: string) => `/issue/${encodeURIComponent(id)}`;

/** 条件に合うチケットを、最後のページまで集める。reconcile は、変えたばかりで検索に出ないかもしれないチケットの ID（最大50） */
export async function searchIssues(c: TicketConnection, jql: string, fields: string[], reconcile: string[]): Promise<JiraIssue[]> {
  const found = new Map<string, JiraIssue>();
  const seen = new Set<string>();
  let nextPageToken: string | undefined;
  for (;;) {
    const page = await call<{ issues?: JiraIssue[]; nextPageToken?: string | null; isLast?: boolean }>(c, 'POST', '/search/jql', 'チケットの検索', {
      jql,
      fields,
      maxResults: 100,
      ...(nextPageToken ? { nextPageToken } : {}),
      ...(reconcile.length ? { reconcileIssues: reconcile.slice(-50).map(Number) } : {}),
    });
    if (!Array.isArray(page?.issues)) throw new JiraError('Jira の返事を読めませんでした（チケットの検索）', 502, 200);
    for (const i of page.issues) found.set(i.id, i);
    if (page.isLast || !page.nextPageToken) return [...found.values()];
    // 同じページを返し続けることがあるので、途中までの結果を全部とみなさずにやめる
    if (seen.has(page.nextPageToken)) throw new JiraError('チケットを最後まで取得できませんでした', 502, 200);
    seen.add(page.nextPageToken);
    nextPageToken = page.nextPageToken;
  }
}

/** 条件に合うチケットを、はじめの limit 件だけ */
export const searchFirst = async (c: TicketConnection, jql: string, fields: string[], limit: number): Promise<JiraIssue[]> =>
  (await call<{ issues?: JiraIssue[] }>(c, 'POST', '/search/jql', 'チケットの検索', { jql, fields, maxResults: limit })).issues ?? [];

/** スペースで作れるチケットの種類 */
export const createTypes = async (auth: Auth, spaceKey: string): Promise<JiraTypeMeta[]> =>
  (await call<{ issueTypes?: JiraTypeMeta[] }>(auth, 'GET', `/issue/createmeta/${encodeURIComponent(spaceKey)}/issuetypes?maxResults=200`, 'チケットの種類')).issueTypes ?? [];

export const getIssue = (c: TicketConnection, id: string, fields: string[]) =>
  call<JiraIssue>(c, 'GET', `${issuePath(id)}?fields=${encodeURIComponent(fields.join(','))}`, 'チケットの取得');

export const createIssue = (c: TicketConnection, fields: Record<string, unknown>) =>
  call<{ id: string; key: string }>(c, 'POST', '/issue', 'チケットの作成', { fields });

export const editIssue = (c: TicketConnection, id: string, fields: Record<string, unknown>) =>
  call<null>(c, 'PUT', issuePath(id), 'チケットの変更', { fields });

export function addAttachment(c: TicketConnection, id: string, name: string, data: Blob): Promise<unknown> {
  const form = new FormData();
  form.append('file', data, name);
  return call(c, 'POST', `${issuePath(id)}/attachments`, `「${name}」の添付`, form);
}

/** 消すと元に戻せない。サブタスクがあるのに withSubtasks でなければ、Jira が 400 で断る */
export const deleteIssue = (c: TicketConnection, id: string, withSubtasks = false) =>
  call<null>(c, 'DELETE', `${issuePath(id)}${withSubtasks ? '?deleteSubtasks=true' : ''}`, 'チケットの削除');

export const listTransitions = async (c: TicketConnection, id: string): Promise<JiraTransition[]> =>
  (await call<{ transitions?: JiraTransition[] }>(c, 'GET', `${issuePath(id)}/transitions?expand=transitions.fields`, 'ステータスの候補')).transitions ?? [];

export const doTransition = (c: TicketConnection, id: string, transitionId: string) =>
  call<null>(c, 'POST', `${issuePath(id)}/transitions`, 'ステータスの変更', { transition: { id: transitionId } });

export const myAccountId = async (auth: Auth): Promise<{ accountId: string; displayName?: string }> => call(auth, 'GET', '/myself', 'アカウントの確認');

/** 設定の入力から、サイトの ID・自分の識別子・スペース・作れるチケットの種類・日付の項目・ステータスを調べる */
export async function probe(input: TicketConnectionInput): Promise<TicketProbe> {
  const res = await send(`${input.siteUrl}/_edge/tenant_info`, { headers: { accept: 'application/json' } }, 'サイトの確認');
  const { cloudId } = (res.ok ? await res.json().catch(() => ({})) : {}) as { cloudId?: string };
  if (!cloudId) throw new JiraError('サイトが見つかりませんでした。サイトの URL を確かめてください', 409, res.status);
  const auth = { cloudId, accountEmail: input.accountEmail };
  const me = await myAccountId(auth);
  const key = encodeURIComponent(input.spaceKey);
  const [space, types, fields, statuses] = await Promise.all([
    call<{ id: string; key: string; name: string }>(auth, 'GET', `/project/${key}`, `スペース ${input.spaceKey}`),
    createTypes(auth, input.spaceKey),
    call<{ id: string; name: string; untranslatedName?: string; schema?: { type?: string } }[]>(auth, 'GET', '/field', '項目の一覧'),
    call<Parameters<typeof spaceStatuses>[0]>(auth, 'GET', `/project/${key}/statuses`, 'ステータスの一覧'),
  ]);
  const dates = fields.filter((f) => f.schema?.type === 'date' && f.id !== 'duedate');
  const start = dates.find((f) => ['Start date', '開始日'].some((n) => n === f.name || n === f.untranslatedName));
  return {
    ...input,
    cloudId,
    accountId: me.accountId,
    accountName: me.displayName ?? '',
    spaceId: space.id,
    spaceKey: space.key,
    spaceName: space.name,
    issueTypes: types.filter((t) => !t.subtask).map(({ id, name }) => ({ id, name })),
    startDateFieldId: start?.id ?? null,
    dateFields: dates.map(({ id, name }) => ({ id, name })),
    statuses: spaceStatuses(statuses),
  };
}

