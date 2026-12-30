import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError, sendJson } from '@server/lib/http';
import { findReported } from '@server/lib/autoLink';

/**
 * POST /api/hooks/link — company-link スキルの受け口 { token }（Claude Desktop の拡張機能から届く）。
 * 目印の Claude に、いま始まったチャット・Cowork を紐づける。返答を待たせないよう、先に 202 を返す
 */
export async function receiveSkillLink(ctx: RouterContext): Promise<void> {
  const token = readJsonBody(ctx)?.token;
  if (typeof token !== 'string' || !/^[a-z0-9]{8}$/.test(token)) return sendError(ctx, 400, 'token の形が正しくありません');
  const session = await repo.findSessionByLinkToken(token);
  if (!session) return sendError(ctx, 404, '紐づけを待っている Claude がいません（すでに紐づいているか、削除されています）');
  findReported(token);
  sendJson(ctx, 202, { accepted: true });
}
