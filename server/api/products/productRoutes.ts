import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { readJsonBody, sendError, sendJson } from '../../lib/http';
import type { LedgerKind, ProductInput } from '../../../src/domain/types';
import { validateLedgerInput, validateProductInput } from '../../../src/domain/rules';

const DUPLICATE_PRODUCT = 'この部署には同じ名前のプロダクトがあります';

/** POST /api/products — プロダクトの作成 { departmentId, name, description?, targetRevenue?, url? } */
export async function createProduct(ctx: RouterContext): Promise<void> {
  const body = readJsonBody(ctx);
  const departmentId = body?.departmentId;
  if (typeof departmentId !== 'string') return sendError(ctx, 400, 'departmentId は必須です');
  const check = validateProductInput(body, false);
  if (!check.ok) return sendError(ctx, 400, check.error);
  const res = await repo.createProduct(departmentId, check.value as ProductInput);
  if (res === 'no-department') return sendError(ctx, 404, '部署が見つかりません');
  if (res === 'duplicate') return sendError(ctx, 409, DUPLICATE_PRODUCT);
  sendJson(ctx, 201, res);
}

/** PATCH /api/products/:id — プロダクトの編集（送った項目だけ更新） */
export async function updateProduct(ctx: RouterContext): Promise<void> {
  const check = validateProductInput(readJsonBody(ctx), true);
  if (!check.ok) return sendError(ctx, 400, check.error);
  const res = await repo.updateProduct(ctx.params.id, check.value);
  if (res === 'duplicate') return sendError(ctx, 409, DUPLICATE_PRODUCT);
  if (!res) return sendError(ctx, 404, 'プロダクトが見つかりません');
  ctx.body = res;
}

/** DELETE /api/products/:id — プロダクトの削除（費用・売上実績も消える） */
export async function deleteProduct(ctx: RouterContext): Promise<void> {
  if (!(await repo.deleteProduct(ctx.params.id))) return sendError(ctx, 404, 'プロダクトが見つかりません');
  ctx.status = 204;
}

/** 費用（costs）・売上実績（sales）の行。kind がそれ以外なら null */
const ledgerKind = (k: string | undefined): LedgerKind | null => (k === 'costs' || k === 'sales' ? k : null);
const ledgerLabel = (k: LedgerKind) => (k === 'costs' ? '費用項目' : '売上項目');
const ROW_NOT_FOUND = '行が見つかりません';

/** POST /api/products/:id/:kind — 行の追加 { item, amount } */
export async function addLedgerRow(ctx: RouterContext): Promise<void> {
  const kind = ledgerKind(ctx.params.kind);
  if (!kind) return sendError(ctx, 404, 'Not Found');
  const check = validateLedgerInput(readJsonBody(ctx), ledgerLabel(kind));
  if (!check.ok) return sendError(ctx, 400, check.error);
  const row = await repo.addLedgerRow(kind, ctx.params.id, check.value);
  if (!row) return sendError(ctx, 404, 'プロダクトが見つかりません');
  sendJson(ctx, 201, row);
}

/** PATCH /api/products/:id/:kind/:rowId — 行の編集 { item, amount } */
export async function updateLedgerRow(ctx: RouterContext): Promise<void> {
  const kind = ledgerKind(ctx.params.kind);
  if (!kind) return sendError(ctx, 404, 'Not Found');
  const check = validateLedgerInput(readJsonBody(ctx), ledgerLabel(kind));
  if (!check.ok) return sendError(ctx, 400, check.error);
  const row = await repo.updateLedgerRow(kind, ctx.params.id, ctx.params.rowId, check.value);
  if (!row) return sendError(ctx, 404, ROW_NOT_FOUND);
  ctx.body = row;
}

/** DELETE /api/products/:id/:kind/:rowId — 行の削除 */
export async function deleteLedgerRow(ctx: RouterContext): Promise<void> {
  const kind = ledgerKind(ctx.params.kind);
  if (!kind) return sendError(ctx, 404, 'Not Found');
  if (!(await repo.deleteLedgerRow(kind, ctx.params.id, ctx.params.rowId))) return sendError(ctx, 404, ROW_NOT_FOUND);
  ctx.status = 204;
}
