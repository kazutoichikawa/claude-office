import * as repo from '@server/repository';
import { JiraError, getIssue, myAccountId, searchIssues } from '@server/lib/jiraClient';
import { publish } from '@server/lib/liveEvents';
import { childrenJql, EPIC_FIELDS, epicKeys, epicProgress, inScope, inSpace, levelOf, mergeSync, spaceJql, ticketFields, ticketJql, toOtherTask, toTicketTask, type JiraIssue, type TicketConnection, type TicketList } from '@/domain/ticket';
import type { EpicProgress } from '@/domain/types';
import { errorForLog } from '@/domain/secrets';

/**
 * Jira のチケットの取得。15分ごとと、このアプリから Jira を変えたあと（そのスペースだけ）に行う。
 * 中身はここ（メモリ）にだけ置き、DB には紐付けだけを残す。完了などで対象から外れたら、紐付けも消す
 */
const EVERY_MS = 15 * 60_000;
/** 変えたばかりのチケットが、検索の結果に正しく出るまでの時間（公式には「数秒から数分」） */
const FRESH_MS = 10 * 60_000;
/** 1回の検索に書くキーの数 */
const KEYS_AT_ONCE = 50;

/** 1つのスペースの、取得した中身と様子 */
interface SpaceCache {
  issues: Map<string, JiraIssue>;
  /** 自分の担当ではないチケット */
  others: Map<string, JiraIssue>;
  /** エピックのキー → 進み具合 */
  epics: Map<string, EpicProgress>;
  syncedAt: number | null;
  error: string | null;
  /** チケットの ID → このアプリから変えた時刻 / 消した時刻 */
  touched: Map<string, number>;
  deleted: Map<string, number>;
}
/** 接続設定の ID → 中身 */
const caches = new Map<string, SpaceCache>();
function cacheOf(connectionId: string): SpaceCache {
  let cache = caches.get(connectionId);
  if (!cache) {
    cache = { issues: new Map(), others: new Map(), epics: new Map(), syncedAt: null, error: null, touched: new Map(), deleted: new Map() };
    caches.set(connectionId, cache);
  }
  return cache;
}

const recent = (m: Map<string, number>): string[] => {
  for (const [id, at] of m) if (Date.now() - at > FRESH_MS) m.delete(id);
  return [...m.keys()];
};

/** Jira とのやり取りと紐付けの変更を、1つずつ順に行う（取得の途中に変えたものを、古い結果で上書きしないように） */
let tail: Promise<unknown> = Promise.resolve();
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = tail.then(work, work);
  tail = next.catch(() => {});
  return next;
}

export async function ticketList(): Promise<TicketList> {
  const [connections, links] = await Promise.all([repo.listTicketConnections(), repo.listTicketLinks()]);
  const byId = new Map(connections.map((c) => [c.id, c]));
  return {
    tickets: links.flatMap((l) => {
      const c = byId.get(l.connectionId);
      if (!c) return [];
      const { issues, epics } = cacheOf(c.id);
      return [toTicketTask(l, issues.get(l.issueId), c, epics)];
    }),
    others: connections.flatMap((c) => {
      const { others, epics } = cacheOf(c.id);
      return [...others.values()].map((i) => toOtherTask(i, c, epics));
    }),
    sync: mergeSync(
      connections.map((c) => {
        const { syncedAt, error } = cacheOf(c.id);
        return { space: { id: c.id, key: c.spaceKey, siteUrl: c.siteUrl }, syncedAt, error };
      }),
    ),
  };
}

async function announce(): Promise<void> {
  publish({ type: 'tickets', ...(await ticketList()) });
}

/** 紐付けを消し、部署に入っていない担当の Claude もアプリから外す */
export async function closeLink(id: string): Promise<void> {
  const sessionId = await repo.closeTicketLink(id);
  if (sessionId) publish({ type: 'session-removed', sessionId });
}

/**
 * sameSite は、同じサイトのほかの接続設定（チケットがスペースのあいだを移ったときに、紐付けを引き継ぐ）。
 * whole なら、ほかの人のチケットも取り直す。でなければ自分の担当だけにして、このアプリから変えたときに待たせない
 */
async function fetchSpace(c: TicketConnection, sameSite: TicketConnection[], whole: boolean): Promise<void> {
  const cache = cacheOf(c.id);
  const fields = ticketFields(c);
  const gone = new Set(recent(cache.deleted));
  const all = (await searchIssues(c, whole ? spaceJql(c) : ticketJql(c), fields, recent(cache.touched))).filter((i) => inSpace(i, c) && !gone.has(i.id));
  const found = all.filter((i) => inScope(i, c));
  const next = new Map(found.map((i) => [i.id, i]));
  await repo.addTicketLinks(c.id, found, sameSite.map((s) => s.id));

  // 結果に無い紐付けは、1件ずつ確かめてから消す。ログインできていないと「見つからない」になるので、先に自分だと確かめる
  const missing = (await repo.listTicketLinks()).filter((l) => l.connectionId === c.id && !next.has(l.issueId));
  if (missing.length && (await myAccountId(c)).accountId !== c.accountId) throw new JiraError('設定と違うアカウントのトークンです。設定をやり直してください', 409, 200);
  for (const link of missing) {
    let issue: JiraIssue | null = null;
    try {
      issue = gone.has(link.issueId) ? null : await getIssue(c, link.issueId, fields);
    } catch (e) {
      if (!(e instanceof JiraError && e.jiraStatus === 404)) throw e;
    }
    const at = issue && [c, ...sameSite].find((s) => inScope(issue, s));
    if (!issue || !at) await closeLink(link.id);
    else if (at.id === c.id) next.set(issue.id, issue);
    // 中身は、移った先のスペースの取得で入る（検索にすぐ出るように、変えたものとして覚えておく）
    else {
      await repo.addTicketLinks(at.id, [issue], [c.id]);
      cacheOf(at.id).touched.set(issue.id, Date.now());
    }
  }
  cache.issues = next;
  const others = whole ? all.filter((i) => !inScope(i, c)) : [...cache.others.values()];
  cache.others = new Map(others.filter((i) => !next.has(i.id)).map((i) => [i.id, i]));
}

/** 出しているエピックの子と孫を、担当も完了も問わずに集めて数える */
async function fetchEpics(c: TicketConnection, whole: boolean): Promise<void> {
  const cache = cacheOf(c.id);
  const epics = epicKeys([...cache.issues.values(), ...(whole ? cache.others.values() : [])]);
  const touched = recent(cache.touched);
  const gone = new Set(recent(cache.deleted));
  const search = async (keys: string[], withSelf: boolean) => {
    const found: JiraIssue[] = [];
    for (let i = 0; i < keys.length; i += KEYS_AT_ONCE) found.push(...(await searchIssues(c, childrenJql(keys.slice(i, i + KEYS_AT_ONCE), withSelf), EPIC_FIELDS, touched)));
    return found.filter((i) => !gone.has(i.id));
  };
  const near = await search(epics, true);
  const known = new Set(epics);
  const parents = near.filter((i) => !known.has(i.key) && levelOf(i.fields.issuetype) !== 'subtask').map((i) => i.key);
  const counted = epicProgress(epics, [...near, ...(await search(parents, false))]);
  cache.epics = whole ? counted : new Map([...cache.epics, ...counted]);
}

/**
 * inTurn の中から呼ぶ取得。only があればそのスペースだけ、無ければすべて。changed は、このアプリから変えたチケットの ID。
 * whole は、ほかの人のチケットも取り直すか（はじめての取得では、いつも取り直す）
 * 失敗しても投げず、わけを画面に出す（前に取得した中身は残し、ほかのスペースは続ける）
 */
export async function refresh(only?: TicketConnection, changed?: string, whole = !only): Promise<void> {
  if (only && changed) cacheOf(only.id).touched.set(changed, Date.now());
  const all = await repo.listTicketConnections();
  for (const c of all) {
    if (only && only.id !== c.id) continue;
    const cache = cacheOf(c.id);
    const full = whole || cache.syncedAt === null;
    try {
      await fetchSpace(c, all.filter((o) => o.id !== c.id && o.cloudId === c.cloudId && o.accountId === c.accountId), full);
      Object.assign(cache, { syncedAt: Date.now(), error: null });
      // 数えられなくても、チケットの一覧はそのまま使う（進み具合は、前に数えたものが残る）
      await fetchEpics(c, full).catch((e) => {
        if (!(e instanceof JiraError)) console.error('[tickets] エピックの進み具合を取得できませんでした', c.spaceKey, errorForLog(e));
        cache.error = `エピックの進み具合を取得できませんでした${e instanceof JiraError ? `（${e.message}）` : ''}`;
      });
    } catch (e) {
      if (!(e instanceof JiraError)) console.error('[tickets] チケットを取得できませんでした', c.spaceKey, errorForLog(e));
      cache.error = e instanceof JiraError ? e.message : 'チケットを取得できませんでした';
    }
  }
  if (all.length) await announce();
}

let waiting: Promise<void> | null = null;
/** 取得する。まだ始まっていない取得があれば、それにまとめる */
export function syncTickets(): Promise<void> {
  waiting ??= inTurn(() => {
    waiting = null;
    return refresh();
  });
  return waiting;
}

/** このアプリからチケットを消した */
export function forgetIssue(connectionId: string, issueId: string): void {
  const cache = cacheOf(connectionId);
  cache.deleted.set(issueId, Date.now());
  cache.touched.delete(issueId);
  cache.issues.delete(issueId);
  cache.others.delete(issueId);
}

/** 接続先を変えたとき・外すとき：そのスペースの中身と紐付けを捨てる */
export async function resetTickets(connectionId: string): Promise<void> {
  caches.delete(connectionId);
  for (const l of await repo.listTicketLinks()) if (l.connectionId === connectionId) await closeLink(l.id);
}

/** 連携を外す。Jira のチケットは変わらない */
export async function removeSpace(connectionId: string): Promise<void> {
  await resetTickets(connectionId);
  await repo.deleteTicketConnection(connectionId);
  caches.delete(connectionId);
  await announce();
}

export function watchTickets(): void {
  const run = () => void syncTickets().catch((e) => console.error('[tickets] 取得に失敗しました', errorForLog(e)));
  run();
  setInterval(run, EVERY_MS);
}
