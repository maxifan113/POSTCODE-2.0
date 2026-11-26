// --- apps/backend/src/routes/tasks.routes.ts ---
import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { eq, and } from 'drizzle-orm';
import { db } from '../db/index.js';
import { maintenanceTasks, postOffices, meters } from '../db/schema.js';
import { MaintenanceTypeSchema } from '@post/shared';

export const tasksRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/',
    {
      schema: {
        tags: ['Maintenance & SLA'],
        summary: 'Календарь и журнал работ (уборка, ТО, поверка ИПУ, ремонты)',
        querystring: z.object({
          officeId: z.string().uuid().optional(),
          taskType: MaintenanceTypeSchema.optional(),
          status: z.string().optional(),
        }),
      },
    },
    async (request) => {
      const conds = [];
      if (request.query.officeId) conds.push(eq(maintenanceTasks.officeId, request.query.officeId));
      if (request.query.taskType) conds.push(eq(maintenanceTasks.taskType, request.query.taskType));
      if (request.query.status) conds.push(eq(maintenanceTasks.status, request.query.status));

      const rows = await db
        .select({
          task: maintenanceTasks,
          officeCode: postOffices.code,
          officeName: postOffices.name,
          region: postOffices.region,
        })
        .from(maintenanceTasks)
        .innerJoin(postOffices, eq(maintenanceTasks.officeId, postOffices.id))
        .where(conds.length ? and(...conds) : undefined);

      return rows.map((r) => ({
        ...r.task,
        officeCode: r.officeCode,
        officeName: r.officeName,
        region: r.region,
      }));
    }
  );

  app.post(
    '/',
    {
      schema: {
        tags: ['Maintenance & SLA'],
        summary: 'Запланировать работу (уборка, ТО, поверка, ремонт)',
        body: z.object({
          officeId: z.string().uuid(),
          taskType: MaintenanceTypeSchema,
          title: z.string().min(3),
          contractorName: z.string().optional(),
          scheduledDate: z.string(),
        }),
      },
    },
    async (request, reply) => {
      const [created] = await db.insert(maintenanceTasks).values(request.body).returning();
      return reply.code(201).send(created);
    }
  );

  app.patch(
    '/:id/complete',
    {
      schema: {
        tags: ['Maintenance & SLA'],
        summary: 'Отметить выполнение работы в журнале',
        params: z.object({ id: z.string().uuid() }),
        body: z.object({ notes: z.string().optional() }),
      },
    },
    async (request, reply) => {
      const [updated] = await db
        .update(maintenanceTasks)
        .set({
          status: 'DONE',
          completedAt: new Date(),
          notes: request.body.notes,
        })
        .where(eq(maintenanceTasks.id, request.params.id))
        .returning();

      if (!updated) return reply.code(404).send({ error: 'NOT_FOUND' });
      return updated;
    }
  );

  // Список счётчиков с истекающим сроком поверки
  app.get(
    '/verifications/upcoming',
    {
      schema: {
        tags: ['Maintenance & SLA'],
        summary: 'Приборы учёта с ближайшим или просроченным сроком поверки',
      },
    },
    async () => {
      const rows = await db
        .select({
          meter: meters,
          officeCode: postOffices.code,
          officeName: postOffices.name,
        })
        .from(meters)
        .innerJoin(postOffices, eq(meters.officeId, postOffices.id));

      return rows
        .map((r) => ({ ...r.meter, officeCode: r.officeCode, officeName: r.officeName }))
        .sort((a, b) => a.nextVerificationDate.localeCompare(b.nextVerificationDate));
    }
  );
};