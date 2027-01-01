import { Router } from '@koa/router';
import { deleteConnection, deleteToken, listConnections, saveConnection, saveToken, testConnection } from '@server/api/tickets/connectionRoutes';
import { moveTaskToTicket } from '@server/api/tickets/moveTaskToTicket';
import { getTicketPrompt, startTicket } from '@server/api/tickets/startTicket';
import { listIssueTypes, listParents } from '@server/api/tickets/ticketParents';
import { deleteTicket, listMoves, listSubtasks, listTickets, moveTicket, syncNow, updateTicket } from '@server/api/tickets/ticketRoutes';

/** Jira のチケット */
export const ticketRouter = new Router();

ticketRouter
  .get('/tickets', listTickets)
  .post('/tickets/sync', syncNow)
  .patch('/tickets/:id', updateTicket)
  .delete('/tickets/:id', deleteTicket)
  .get('/tickets/:id/subtasks', listSubtasks)
  .get('/tickets/:id/transitions', listMoves)
  .post('/tickets/:id/transitions', moveTicket)
  .get('/tickets/:id/prompt', getTicketPrompt)
  .post('/tickets/:id/start', startTicket)
  .post('/tasks/:id/move-to-ticket', moveTaskToTicket)
  .get('/ticket-connections', listConnections)
  .post('/ticket-connections', saveConnection)
  .post('/ticket-connections/test', testConnection)
  .get('/ticket-connections/:id/issue-types', listIssueTypes)
  .get('/ticket-connections/:id/parents', listParents)
  .put('/ticket-connections/:id', saveConnection)
  .delete('/ticket-connections/:id', deleteConnection)
  .put('/ticket-token', saveToken)
  .delete('/ticket-token', deleteToken);
