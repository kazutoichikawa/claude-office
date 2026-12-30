import { sql } from 'drizzle-orm';
import { db, pool, redactedUrl } from '@server/db/client';
import { departments, scenarios, sessions } from '@server/db/schema';
import { DEPARTMENTS, SESSIONS } from '@/domain/seedData';
import { SCENARIOS } from '@/domain/scenarios';

/** 初期データを投入（既存行は上書き）。何度流しても同じ状態になる */
await db.transaction(async (tx) => {
  await tx
    .insert(scenarios)
    .values(SCENARIOS.map((s) => ({ id: s.id, request: s.request, steps: s.steps })))
    .onConflictDoUpdate({
      target: scenarios.id,
      set: { request: sql`excluded.request`, steps: sql`excluded.steps` },
    });

  await tx
    .insert(departments)
    .values(DEPARTMENTS.map((d) => ({
      id: d.id, name: d.name, color: d.color, gridCol: d.col, gridRow: d.row, scenarioId: d.scenarioId,
    })))
    .onConflictDoUpdate({
      target: departments.id,
      set: {
        name: sql`excluded.name`, color: sql`excluded.color`, gridCol: sql`excluded.grid_col`,
        gridRow: sql`excluded.grid_row`, scenarioId: sql`excluded.scenario_id`,
      },
    });

  await tx
    .insert(sessions)
    .values(SESSIONS.map((s) => ({
      id: s.id, title: s.title, color: s.color, departmentId: s.departmentId, status: s.status, url: s.url ?? null,
    })))
    .onConflictDoUpdate({
      target: sessions.id,
      set: {
        title: sql`excluded.title`, departmentId: sql`excluded.department_id`,
        status: sql`excluded.status`, url: sql`excluded.url`,
      },
    });
});

console.log(`[db] seeded ${redactedUrl()}`);
await pool.end();
