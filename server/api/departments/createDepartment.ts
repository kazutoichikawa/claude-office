import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { readJsonBody, sendError, sendJson } from '../../lib/http';
import { DEPARTMENT_COLORS, nextFreeCell, validateDepartmentName } from '../../../src/domain/rules';

/**
 * POST /api/departments — 部署の作成 { name }。
 * 位置はオフィスの空いている区画（左上から右・下の順）、色と台本は既存の部署数から順に割り当てる。
 */
export async function createDepartment(ctx: RouterContext): Promise<void> {
  const body = readJsonBody(ctx);
  const check = validateDepartmentName(body?.name);
  if (!check.ok) return sendError(ctx, 400, check.error);
  const existing = await repo.listDepartments();
  const scenarios = await repo.listScenarios();
  if (!scenarios.length) return sendError(ctx, 500, '台本（scenarios）がありません。db:seed を流してください');
  const cell = nextFreeCell(existing);
  const dept = await repo.createDepartment({
    id: `dept-${crypto.randomUUID().slice(0, 8)}`,
    name: check.name,
    color: DEPARTMENT_COLORS[existing.length % DEPARTMENT_COLORS.length],
    col: cell.col,
    row: cell.row,
    scenarioId: scenarios[existing.length % scenarios.length].id,
  });
  sendJson(ctx, 201, dept);
}
