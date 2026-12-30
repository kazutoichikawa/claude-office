import type { RouterContext } from '@koa/router';
import { subscribe, type LiveEvent } from '@server/lib/liveEvents';
import { getLatestRuns, getUnread } from '@server/lib/unread';

const PING_INTERVAL_MS = 25_000;

/**
 * GET /api/events — 画面がつなぎっぱなしにして、セッションの状態の変化を受け取る（Server-Sent Events）。
 * Koa に本文のストリームを渡すと、ブラウザが接続を切ったときに pipeline が ERR_STREAM_PREMATURE_CLOSE で失敗してログに出るので、
 * Koa の応答処理は使わず（ctx.respond = false）、Node の応答に直接書く
 */
export async function streamEvents(ctx: RouterContext): Promise<void> {
  const res = ctx.res;
  ctx.req.socket.setTimeout(0);
  ctx.req.socket.setNoDelay(true);
  ctx.req.socket.setKeepAlive(true);
  ctx.status = 200; // アクセスログ用（応答は下で直接書く）
  ctx.respond = false;
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });

  const write = (event: string, data: string) => {
    if (!res.writableEnded && !res.destroyed) res.write(`event: ${event}\ndata: ${data}\n\n`);
  };
  const send = (e: LiveEvent) => write(e.type, JSON.stringify(e));
  const unsubscribe = subscribe(send);
  send({ type: 'unread', unread: getUnread() }); // つないだ時点の未読
  send({ type: 'latest-runs', runs: getLatestRuns() });
  const timer = setInterval(() => write('ping', ''), PING_INTERVAL_MS);

  const close = () => {
    clearInterval(timer);
    unsubscribe();
    if (!res.writableEnded) res.end();
  };
  ctx.req.on('close', close);
}
