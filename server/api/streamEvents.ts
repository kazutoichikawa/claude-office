import type { RouterContext } from '@koa/router';
import { PassThrough } from 'node:stream';
import { subscribe, type LiveEvent } from '../lib/liveEvents';

const PING_INTERVAL_MS = 25_000;

/** GET /api/events — 画面がつなぎっぱなしにして、セッションの状態の変化を受け取る（Server-Sent Events） */
export async function streamEvents(ctx: RouterContext): Promise<void> {
  const stream = new PassThrough();
  const write = (event: string, data: string) => stream.write(`event: ${event}\ndata: ${data}\n\n`);

  ctx.req.socket.setTimeout(0);
  ctx.req.socket.setNoDelay(true);
  ctx.req.socket.setKeepAlive(true);
  ctx.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  ctx.status = 200;
  ctx.body = stream;

  const unsubscribe = subscribe((e: LiveEvent) => write(e.type, JSON.stringify(e)));
  write('ping', '');
  const timer = setInterval(() => write('ping', ''), PING_INTERVAL_MS);

  const close = () => {
    clearInterval(timer);
    unsubscribe();
    stream.end();
  };
  ctx.req.on('close', close);
}
