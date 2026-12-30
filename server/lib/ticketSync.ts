import * as repo from '@server/repository';
import { JiraError, getIssue, myAccountId, searchIssues } from '@server/lib/jiraClient';
import { publish } from '@server/lib/liveEvents';
import { inScope, ticketFields, ticketJql, toTicketTask, type JiraIssue, type TicketConnection, type TicketList, type TicketSync } from '@/domain/ticket';

/**
 * Jira のチケットの取得。15分ごとと、このアプリから Jira を変えたあとに行う。
 * 中身はここ（メモリ）にだけ置き、DB には紐付けだけを残す。完了などで対象から外れたら、紐付けも消す
 */
const EVERY_MS = 15 * 60_000;
/** 変えたばかりのチケットが、検索の結果に正しく出るまでの時間（公式には「数秒から数分」） */
const FRESH_MS = 10 * 60_000;

let issues = new Map<string, JiraIssue>();
let status: Omit<TicketSync, 'configured'> = { syncedAt: null, error: null };
/** チケットの ID → このアプリから変えた時刻 / 消した時刻 */
const touched = new Map<string, number>();
const deleted = new Map<string, number>();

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
  const c = await repo.getTicketConnection();
  if (!c) return { tickets: [], sync: { configured: false, syncedAt: null, error: null } };
  const links = await repo.listTicketLinks();
  return { tickets: links.map((l) => toTicketTask(l, issues.get(l.issueId), c)), sync: { configured: true, ...status } };
}

async function announce(): Promise<void> {
  publish({ type: 'tickets', ...(await ticketList()) });
}

/** 紐付けを消し、部署に入っていない担当の Claude もアプリから外す */
export async function closeLink(id: string): Promise<void> {
  const sessionId = await repo.closeTicketLink(id);
  if (sessionId) publish({ type: 'session-removed', sessionId });
}

async function fetchAll(c: TicketConnection): Promise<void> {
  const fields = ticketFields(c);
  const gone = new Set(recent(deleted));
  const found = (await searchIssues(c, ticketJql(c), fields, recent(touched))).filter((i) => inScope(i, c) && !gone.has(i.id));
  const next = new Map(found.map((i) => [i.id, i]));
  await repo.addTicketLinks(found);

  // 結果に無い紐付けは、1件ずつ確かめてから消す。ログインできていないと「見つからない」になるので、先に自分だと確かめる
  const missing = (await repo.listTicketLinks()).filter((l) => !next.has(l.issueId));
  if (missing.length && (await myAccountId(c)).accountId !== c.accountId) throw new JiraError('設定と違うアカウントのトークンです。設定をやり直してください', 409, 200);
  for (const link of missing) {
    let issue: JiraIssue | null = null;
    try {
      issue = gone.has(link.issueId) ? null : await getIssue(c, link.issueId, fields);
    } catch (e) {
      if (!(e instanceof JiraError && e.jiraStatus === 404)) throw e;
    }
    if (issue && inScope(issue, c)) next.set(issue.id, issue);
    else await closeLink(link.id);
  }
  issues = next;
}

/** inTurn の中から呼ぶ取得。失敗しても投げず、わけを画面に出す（前に取得した中身は残す） */
export async function refresh(changed?: string): Promise<void> {
  if (changed) touched.set(changed, Date.now());
  const c = await repo.getTicketConnection();
  if (!c) return;
  try {
    await fetchAll(c);
    status = { syncedAt: Date.now(), error: null };
  } catch (e) {
    if (!(e instanceof JiraError)) console.error('[tickets] チケットを取得できませんでした', e);
    status = { ...status, error: e instanceof JiraError ? e.message : 'チケットを取得できませんでした' };
  }
  await announce();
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
export function forgetIssue(issueId: string): void {
  deleted.set(issueId, Date.now());
  touched.delete(issueId);
  issues.delete(issueId);
}

/** 接続先を変えたとき：前の接続先の中身と紐付けを捨てる */
export async function resetTickets(): Promise<void> {
  issues = new Map();
  touched.clear();
  deleted.clear();
  status = { syncedAt: null, error: null };
  for (const l of await repo.listTicketLinks()) await closeLink(l.id);
}

export function watchTickets(): void {
  const run = () => void syncTickets().catch((e) => console.error('[tickets] 取得に失敗しました', e));
  run();
  setInterval(run, EVERY_MS);
}
