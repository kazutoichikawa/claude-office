import type { RouterContext } from '@koa/router';
import * as repo from '../repository';
import { attentionOf } from '../../src/domain/sessionState';

/** GET /api/attention — 利用者の対応を待っている Claude（画面の下を歩く Claude くんの吹き出し用）。無ければ { attention: null } */
export async function getAttention(ctx: RouterContext): Promise<void> {
  ctx.body = { attention: attentionOf(await repo.listSessions()) };
}
