import { Router } from '@koa/router';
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
import { createSession } from '../api/sessions/createSession';
import { renameSession } from '../api/sessions/renameSession';
import { linkSessionClaudeSession } from '../api/sessions/linkSessionClaudeSession';
import { deleteSession } from '../api/sessions/deleteSession';

/** 画面（フロントエンド）向けの API */
export const apiRouter = new Router();

apiRouter
  .get('/health', getHealth)
  .get('/events', streamEvents)
  .get('/scenarios', listScenarios)
  .get('/products', listProducts)
  .get('/hooks/recent', listRecentHooks)

  .get('/departments', listDepartments)
  .post('/departments', createDepartment)
  .patch('/departments/:id', renameDepartment)
  .delete('/departments/:id', deleteDepartment)
  .put('/departments/:id/claude-project', linkDepartmentClaudeProject)

  .get('/sessions', listSessions)
  .post('/sessions', createSession)
  .patch('/sessions/:id', renameSession)
  .delete('/sessions/:id', deleteSession)
  .put('/sessions/:id/claude-session', linkSessionClaudeSession);
