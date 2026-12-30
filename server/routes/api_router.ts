import { Router } from '@koa/router';
import { getAttention } from '../api/getAttention';
import { getHealth } from '../api/getHealth';
import { listScenarios } from '../api/listScenarios';
import { listProducts } from '../api/listProducts';
import { streamEvents } from '../api/streamEvents';
import { listRecentHooks } from '../api/hooks/listRecentHooks';
import { listDepartments } from '../api/departments/listDepartments';
import { createDepartment } from '../api/departments/createDepartment';
import { renameDepartment } from '../api/departments/renameDepartment';
import { deleteDepartment } from '../api/departments/deleteDepartment';
import { linkDepartmentClaudeProject } from '../api/departments/linkDepartmentClaudeProject';
import { listSessions } from '../api/sessions/listSessions';
import { assignSessionDepartment } from '../api/sessions/assignSessionDepartment';
import { createSession } from '../api/sessions/createSession';
import { markSessionRead } from '../api/sessions/markSessionRead';
import { syncSessions } from '../api/sessions/syncSessions';
import { renameSession } from '../api/sessions/renameSession';
import { linkSessionClaudeSession } from '../api/sessions/linkSessionClaudeSession';
import { deleteSession } from '../api/sessions/deleteSession';
import { linkSessionClaudeCode } from '../api/sessions/linkSessionClaudeCode';
import { listClaudeCodeCandidates } from '../api/hooks/listHookCandidatesRoute';
import { reorderDepartments } from '../api/departments/reorderDepartments';
import { getDepartmentFlow } from '../api/flow/getDepartmentFlow';
import { saveDepartmentFlow } from '../api/flow/saveDepartmentFlow';
import { runDepartmentFlow } from '../api/flow/runDepartmentFlow';
import { listDepartmentFlowRuns } from '../api/flow/listDepartmentFlowRuns';
import { listDepartmentSkills } from '../api/flow/listDepartmentSkills';
import {
  addLedgerRow,
  createProduct,
  deleteLedgerRow,
  deleteProduct,
  updateLedgerRow,
  updateProduct,
} from '../api/products/productRoutes';

/** 画面（フロントエンド）向けの API */
export const apiRouter = new Router();

apiRouter
  .get('/health', getHealth)
  .get('/events', streamEvents)
  .get('/scenarios', listScenarios)
  .get('/products', listProducts)
  .post('/products', createProduct)
  .patch('/products/:id', updateProduct)
  .delete('/products/:id', deleteProduct)
  .post('/products/:id/:kind', addLedgerRow)
  .patch('/products/:id/:kind/:rowId', updateLedgerRow)
  .delete('/products/:id/:kind/:rowId', deleteLedgerRow)
  .get('/hooks/recent', listRecentHooks)
  .get('/attention', getAttention)
  .get('/hooks/candidates', listClaudeCodeCandidates)

  .get('/departments', listDepartments)
  .post('/departments', createDepartment)
  .put('/departments/order', reorderDepartments)
  .patch('/departments/:id', renameDepartment)
  .delete('/departments/:id', deleteDepartment)
  .put('/departments/:id/claude-project', linkDepartmentClaudeProject)
  .get('/departments/:id/flow', getDepartmentFlow)
  .put('/departments/:id/flow', saveDepartmentFlow)
  .post('/departments/:id/flow/run', runDepartmentFlow)
  .get('/departments/:id/flow/runs', listDepartmentFlowRuns)
  .get('/departments/:id/skills', listDepartmentSkills)

  .get('/sessions', listSessions)
  .post('/sessions', createSession)
  .post('/sessions/sync', syncSessions)
  .post('/sessions/:id/read', markSessionRead)
  .patch('/sessions/:id', renameSession)
  .delete('/sessions/:id', deleteSession)
  .put('/sessions/:id/claude-session', linkSessionClaudeSession)
  .put('/sessions/:id/department', assignSessionDepartment)
  .put('/sessions/:id/claude-code', linkSessionClaudeCode);
