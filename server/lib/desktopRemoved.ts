import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { setTimeout } from 'node:timers/promises';
import * as repo from '@server/repository';
import { readDesktopQueries } from '@server/lib/desktopCache';
import { listCodeRecordIds } from '@server/lib/desktopSession';
import { publish } from '@server/lib/liveEvents';
import { goneIds, listsFromCache, type SeenMap } from '@/domain/desktopRemoved';
import type { Session } from '@/domain/types';
import { errorForLog } from '@/domain/secrets';

/**
 * Claude Desktop で消したセッションを、オフィスからも外す。外すのはオフィスを開いたときだけ。
 * 一覧に載っているのを一度見たものだけを対象にし、少し待って読み直してもいなければ外す。
 * Desktop に戻したとき（アーカイブの解除など）にまた同期できるよう、「削除したことがある」とは覚えない。
 */
const FILE = process.env.DESKTOP_SEEN_FILE ?? path.join(homedir(), 'Library/Application Support/claude-company/seen.json');
/** いないのに気づいてから読み直すまで（書き換えの途中を消えたと間違えないように） */
const CONFIRM_MS = 5_000;

let seen: SeenMap | null = null;

async function save(): Promise<void> {
  await mkdir(path.dirname(FILE), { recursive: true });
  await writeFile(FILE, JSON.stringify(seen));
}

/** Desktop の一覧を読み、オフィスにいるものを覚える。覚えていたのに一覧からいなくなったものを返す（ID → セッション） */
async function look(): Promise<Map<string, Session[]>> {
  const [queries, codeIds, sessions] = await Promise.all([readDesktopQueries(), listCodeRecordIds(), repo.listSessions()]);
  seen ??= (await readFile(FILE, 'utf8').then(JSON.parse).catch(() => ({}))) as SeenMap;
  const before = JSON.stringify(seen);
  const lists = [
    ...(queries ? listsFromCache(queries) : []),
    { key: 'local-code', items: Object.fromEntries(codeIds.map((id) => [id, 0])), complete: true },
  ];
  const sessionsOf = (id: string) => sessions.filter((s) => s.claudeDesktopSessionId === id || (!!s.url && s.url.includes(id)));

  for (const id of Object.keys(seen)) if (!sessionsOf(id).length) delete seen[id];
  for (const l of lists) for (const [id, at] of Object.entries(l.items)) if (sessionsOf(id).length) seen[id] = { key: l.key, at };
  if (JSON.stringify(seen) !== before) await save();
  return new Map(goneIds(seen, lists).map((id) => [id, sessionsOf(id)]));
}

async function removeGone(): Promise<void> {
  const first = await look();
  if (!first.size) return;
  await setTimeout(CONFIRM_MS);
  for (const [id, sessions] of await look()) {
    if (!first.has(id)) continue; // いま気づいたものは、次に開いたときに確かめる
    for (const session of sessions) {
      if (!(await repo.removeSession(session.id))) continue;
      console.log('[desktop] Claude Desktop で消えたので、オフィスから外しました', JSON.stringify(session));
      publish({ type: 'session-removed', sessionId: session.id, title: session.title });
    }
  }
}

let last: Promise<void> = Promise.resolve();

/** 同期のあとに呼ぶ。opened=オフィスを開いたとき（いなくなったものを外す）。それ以外は、一覧に載っているものを覚えるだけ。重ならないように順に行う */
export function checkDesktopRemoved(opened: boolean): void {
  last = last
    .then(async () => {
      if (opened) await removeGone();
      else await look();
    })
    .catch((e) => console.error('[desktop] 消えたセッションを確かめられませんでした', errorForLog(e)));
}
