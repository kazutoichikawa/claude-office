import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import * as repo from '@server/repository';
import { readDesktopQueries } from '@server/lib/desktopCache';
import { listCodeUpdates } from '@server/lib/desktopSession';
import { publish } from '@server/lib/liveEvents';
import { findRuns, latestRunsOf, runKinds, type KnownRuns, type LatestRuns } from '@/domain/latestRun';
import { unreadOf, updatesFromCache, type UnreadMap } from '@/domain/unread';
import { errorForLog } from '@/domain/secrets';

/**
 * まだ読んでいない返答。Claude Desktop の記録（見た時刻・未読フラグ）から決めるので、Desktop で直接読んでも消える。
 * Desktop の記録に出るまでの間と、開いたまま返答を見ていた分は、読んだ時刻をこのアプリでも持つ（Mac の中の小さなファイル）
 */
const FILE = process.env.UNREAD_FILE ?? path.join(homedir(), 'Library/Application Support/claude-company/reads.json');
const CHECK_EVERY_MS = 3_000;

interface Saved {
  /** 使い始めた時刻。この Mac の Code は、これより前の返答を未読にしない */
  since: number;
  /** セッション ID → 読んだ時刻 */
  reads: Record<string, number>;
  /** 見つけた、スケジュールのタスクの最新の回（Desktop の記録は消えることがあるので覚えておく） */
  runs: KnownRuns;
}

let saved: Saved | null = null;
let current: UnreadMap = {};
let runs: LatestRuns = {};
let kinds: ReturnType<typeof runKinds> = {};

async function load(): Promise<Saved> {
  if (saved) return saved;
  const j = await readFile(FILE, 'utf8').then(JSON.parse).catch(() => null) as Partial<Saved> | null;
  saved = { since: typeof j?.since === 'number' ? j.since : Date.now(), reads: j?.reads ?? {}, runs: j?.runs ?? {} };
  if (!j) await save();
  return saved;
}

async function save(): Promise<void> {
  await mkdir(path.dirname(FILE), { recursive: true });
  await writeFile(FILE, JSON.stringify(saved));
}

export const getUnread = (): UnreadMap => current;
/** スケジュールのタスクの動く種類と最新の回（見た目と開く先に使う） */
export const getLatestRuns = (): LatestRuns => runs;

/** 読んだことにする（このアプリから開いたとき） */
export async function markRead(sessionId: string): Promise<void> {
  const s = await load();
  s.reads[sessionId] = Date.now();
  await save();
  const { [sessionId]: gone, ...rest } = current;
  if (gone) set(rest);
}

function set(next: UnreadMap): void {
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  publish({ type: 'unread', unread: current });
}

function setRuns(next: LatestRuns): void {
  if (JSON.stringify(next) === JSON.stringify(runs)) return;
  runs = next;
  publish({ type: 'latest-runs', runs });
}

const run = promisify(execFile);
/** いちばん手前のアプリが Claude Desktop か */
async function desktopInFront(): Promise<boolean> {
  try {
    const front = (await run('/usr/bin/lsappinfo', ['front'])).stdout.trim();
    return (await run('/usr/bin/lsappinfo', ['info', '-only', 'bundleid', front])).stdout.includes('"com.anthropic.claudefordesktop"');
  } catch {
    return false;
  }
}

async function check(): Promise<void> {
  const state = await load();
  const { since, reads } = state;
  const [queries, code, sessions] = await Promise.all([readDesktopQueries(), listCodeUpdates(), repo.listSessions()]);
  // 読めなかったときは、前のまま
  const found = queries ? findRuns(queries, state.runs) : state.runs;
  if (JSON.stringify(found) !== JSON.stringify(state.runs)) {
    state.runs = found;
    await save();
  }
  if (queries) kinds = runKinds(queries);
  setRuns(latestRunsOf(sessions, found, kinds));
  const fresh = code.filter((u) => u.at > since);
  const updates = [...fresh, ...(queries ? updatesFromCache(queries) : [])];
  let next = unreadOf(sessions, updates, reads);
  // Desktop の Code の「見た時刻」は、セッションを表示した瞬間だけ変わる。
  // 最後に表示したセッションで返答が来て、Desktop が手前にあるなら、開いたまま見ているので読んだことにする
  const shown = code.reduce<(typeof code)[number] | null>((a, b) => (a && a.readAt >= b.readAt ? a : b), null);
  const seen = shown && sessions.find((s) => s.claudeDesktopSessionId === shown.id && next[s.id]);
  if (seen && (await desktopInFront())) {
    reads[seen.id] = Date.now();
    await save();
    next = unreadOf(sessions, updates, reads);
  }
  set(next);
}

/** 数秒ごとに確かめ、変わったら画面に知らせる */
export function watchUnread(): void {
  const loop = async () => {
    await check().catch((e) => console.error('[unread] 未読を確かめられませんでした', errorForLog(e)));
    setTimeout(loop, CHECK_EVERY_MS);
  };
  void loop();
}
