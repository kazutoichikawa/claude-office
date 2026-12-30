import { Router } from '@koa/router';
import { getConnection, saveConnection, testConnection } from '@server/api/tickets/connectionRoutes';
import { moveTaskToTicket } from '@server/api/tickets/moveTaskToTicket';
import { getTicketPrompt, startTicket } from '@server/api/tickets/startTicket';
import { deleteTicket, listMoves, listTickets, moveTicket, syncNow, updateTicket } from '@server/api/tickets/ticketRoutes';
import { localOnly } from '@server/lib/middleware';

/** Jira のチケット。Jira を変えたり消したりできるので、この Mac からだけ使える */
export const ticketRouter = new Router();

ticketRouter
  .use(localOnly)
  .get('/tickets', listTickets)
  .post('/tickets/sync', syncNow)
  .patch('/tickets/:id', updateTicket)
  .delete('/tickets/:id', deleteTicket)
  .get('/tickets/:id/transitions', listMoves)
  .post('/tickets/:id/transitions', moveTicket)
  .get('/tickets/:id/prompt', getTicketPrompt)
  .post('/tickets/:id/start', startTicket)
  .post('/tasks/:id/move-to-ticket', moveTaskToTicket)
  .get('/ticket-connection', getConnection)
  .put('/ticket-connection', saveConnection)
  .post('/ticket-connection/test', testConnection);
