import { Router } from '@koa/router';
import { getAttention } from '@server/api/getAttention';
import { getHealth } from '@server/api/getHealth';
import { listScenarios } from '@server/api/listScenarios';
import { listProducts } from '@server/api/listProducts';
import { streamEvents } from '@server/api/streamEvents';
import { listRecentHooks } from '@server/api/hooks/listRecentHooks';
import { listDepartments } from '@server/api/departments/listDepartments';
import { createDepartment } from '@server/api/departments/createDepartment';
import { renameDepartment } from '@server/api/departments/renameDepartment';
import { deleteDepartment } from '@server/api/departments/deleteDepartment';
import { linkDepartmentClaudeProject } from '@server/api/departments/linkDepartmentClaudeProject';
import { listSessions } from '@server/api/sessions/listSessions';
import { assignSessionDepartment } from '@server/api/sessions/assignSessionDepartment';
import { createSession } from '@server/api/sessions/createSession';
import { markSessionRead } from '@server/api/sessions/markSessionRead';
import { syncSessions } from '@server/api/sessions/syncSessions';
import { renameSession } from '@server/api/sessions/renameSession';
import { linkSessionClaudeSession } from '@server/api/sessions/linkSessionClaudeSession';
import { deleteSession } from '@server/api/sessions/deleteSession';
import { reorderDepartments } from '@server/api/departments/reorderDepartments';
import { getDepartmentFlow } from '@server/api/flow/getDepartmentFlow';
import { saveDepartmentFlow } from '@server/api/flow/saveDepartmentFlow';
import { runDepartmentFlow } from '@server/api/flow/runDepartmentFlow';
import { listDepartmentFlowRuns } from '@server/api/flow/listDepartmentFlowRuns';
import { listDepartmentSkills } from '@server/api/flow/listDepartmentSkills';
import {
  addLedgerRow,
  createProduct,
  deleteLedgerRow,
  deleteProduct,
  updateLedgerRow,
  updateProduct,
} from '@server/api/products/productRoutes';
import { linkTaskSession } from '@server/api/tasks/linkTaskSession';
import { linkTicketSession } from '@server/api/tickets/linkTicketSession';
import { startTask } from '@server/api/tasks/startTask';
import { addTaskFile, deleteTaskFile, getTaskFile } from '@server/api/tasks/taskFileRoutes';
import { createTask, deleteTask, listTasks, updateTask } from '@server/api/tasks/taskRoutes';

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
  .get('/tasks', listTasks)
  .post('/tasks', createTask)
  .patch('/tasks/:id', updateTask)
  .delete('/tasks/:id', deleteTask)
  .post('/tasks/:id/start', startTask)
  .put('/tasks/:id/claude-session', linkTaskSession)
  .put('/tickets/:id/claude-session', linkTicketSession)
  .post('/tasks/:id/files', addTaskFile)
  .get('/tasks/:id/files/:fileId', getTaskFile)
  .delete('/tasks/:id/files/:fileId', deleteTaskFile)
  .get('/hooks/recent', listRecentHooks)
  .get('/attention', getAttention)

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
  .put('/sessions/:id/department', assignSessionDepartment);
