import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { watchOpened } from '@server/lib/autoLink';
import { readJsonBody, sendError, sendJson } from '@server/lib/http';
import { publish } from '@server/lib/liveEvents';
import type { SessionStatus, StartKind } from '@/domain/types';
import { CLAUDE_COLORS, parseClaudeUrl, randomClaudeColor, SEATS_PER_DEPARTMENT, validateClaudeName } from '@/domain/rules';
import { createLinkToken, newSessionOpenUrl } from '@/domain/sessionState';

const STATUSES: SessionStatus[] = ['idle', 'processing', 'awaiting_approval', 'awaiting_input'];
const KINDS: StartKind[] = ['code', 'chat', 'cowork', 'scheduler'];
const isStatus = (v: unknown): v is SessionStatus => STATUSES.includes(v as SessionStatus);
const isKind = (v: unknown): v is StartKind => KINDS.includes(v as StartKind);

/** POST /api/sessions — セッション作成 { departmentId, title, kind?, status?, url? }。種類があれば、紐づけの目印 linkToken と、始めるリンク openUrl も返す。departmentId が null なら、部署に属さない（未配属）。部署が満席なら 409 */
export async function createSession(ctx: RouterContext): Promise<void> {
  const body = readJsonBody(ctx);
  const departmentId = body?.departmentId;
  if (!body || (typeof departmentId !== 'string' && departmentId !== null)) return sendError(ctx, 400, 'departmentId は必須です');
  const name = validateClaudeName(body.title);
  if (!name.ok) return sendError(ctx, 400, name.error);
  // 色は指定が候補色ならそれ、なければランダム
  const color = typeof body.color === 'string' && CLAUDE_COLORS.includes(body.color) ? body.color : randomClaudeColor();
  let url: string | undefined;
  if (body.url !== undefined && body.url !== null) {
    const check = parseClaudeUrl(body.url);
    if (!check.ok) return sendError(ctx, 400, check.error);
    url = check.url;
  }
  const status = body.status;
  if (status !== undefined && !isStatus(status)) {
    return sendError(ctx, 400, `status は ${STATUSES.join(' / ')} のいずれか`);
  }
  const kind = body.kind;
  if (kind !== undefined && !isKind(kind)) return sendError(ctx, 400, `kind は ${KINDS.join(' / ')} のいずれか`);
  const department = departmentId === null ? null : (await repo.listDepartments()).find((d) => d.id === departmentId);
  if (department === undefined) return sendError(ctx, 404, '部署が見つかりません');
  if (department && (await repo.countSessions(department.id)) >= SEATS_PER_DEPARTMENT) {
    return sendError(ctx, 409, `この部署は満席です（${SEATS_PER_DEPARTMENT}席）`);
  }
  // 送信されたセッションと結びつける目印（最初のメッセージの [claude-office:<token>]）を発行する
  const linkToken = kind && !url ? createLinkToken() : undefined;
  // 受け取った項目のうち、使うものだけを渡す（id など任意の項目を DB に入れない）
  const session = await repo.createSession({ title: name.name, color, departmentId, status, url, kind: kind === 'scheduler' ? undefined : kind, linkToken });
  if (kind && linkToken) watchOpened(linkToken, kind);
  // 外（Claude の MCP）から足されたものも、開いている画面にすぐ出す
  publish({ type: 'session-added', session });
  if (!kind || !linkToken) return sendJson(ctx, 201, session);
  const openUrl = newSessionOpenUrl(kind, { department: department?.name, name: session.title, token: linkToken });
  sendJson(ctx, 201, { ...session, linkToken, openUrl });
}
