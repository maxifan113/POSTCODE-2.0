import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { eq, and, ilike, or } from 'drizzle-orm';
import { db } from '../db/index.js';
import { postOffices, meters, meterReadings, maintenanceTasks, customFieldDefinitions } from '../db/schema.js';
import { CreateOfficeSchema, buildDynamicZodSchema } from '@post/shared';
import { uploadFileToMinio } from '../plugins/minio.js';

export const officesRoutes: FastifyPluginAsyncZod = async (app) => {
  // Список отделений с фильтрами
  app.get(
    '/',
    {
      schema: {
        tags: ['Offices'],
        summary: 'Реестр отделений почтовой связи с фильтрацией по региону, типу и поиску',
        querystring: z.object({
          region: z.string().optional(),
          officeType: z.string().optional(),
          search: z.string().optional(),
        }),
      },
    },
    async (request) => {
      const { region, officeType, search } = request.query;
      const conditions = [];

      if (region) conditions.push(eq(postOffices.region, region));
      if (officeType) conditions.push(eq(postOffices.officeType, officeType));
      if (search) {
        conditions.push(
          or(
            ilike(postOffices.name, `%${search}%`),
            ilike(postOffices.code, `%${search}%`),
            ilike(postOffices.address, `%${search}%`)
          )
        );
      }

      const items =
        conditions.length > 0
          ? await db.select().from(postOffices).where(and(...conditions))
          : await db.select().from(postOffices);

      return { items, total: items.length };
    }
  );

  // Детальная карточка ОПС (счётчики, последние показания, задачи ППР, 2D-план)
  app.get(
    '/:id',
    {
      schema: {
        tags: ['Offices'],
        summary: 'Полная карточка отделения (паспорт, 2D-план, счётчики, история показаний и ППР)',
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request, reply) => {
      const [office] = await db.select().from(postOffices).where(eq(postOffices.id, request.params.id));
      if (!office) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Отделение не найдено' });

      const officeMeters = await db.select().from(meters).where(eq(meters.officeId, office.id));
      const readings = await db.select().from(meterReadings).where(eq(meterReadings.officeId, office.id));
      const tasks = await db.select().from(maintenanceTasks).where(eq(maintenanceTasks.officeId, office.id));

      return {
        ...office,
        meters: officeMeters,
        readings,
        tasks,
      };
    }
  );

  // Создание ОПС с проверкой динамических No-Code полей
  app.post(
    '/',
    {
      schema: {
        tags: ['Offices'],
        summary: 'Создать новое отделение с проверкой пользовательских полей',
        body: CreateOfficeSchema,
      },
    },
    async (request, reply) => {
      const defs = await db
        .select()
        .from(customFieldDefinitions)
        .where(eq(customFieldDefinitions.entityType, 'office'));

      const dynamicSchema = buildDynamicZodSchema(defs as any);
      const validatedCustom = dynamicSchema.parse(request.body.customAttributes);

      const [created] = await db
        .insert(postOffices)
        .values({
          ...request.body,
          areaSqm: String(request.body.areaSqm),
          customAttributes: validatedCustom,
        })
        .returning();

      return reply.code(201).send(created);
    }
  );

  // Обновление 2D-плана и маркеров оборудования/счётчиков на схеме отделения
  app.patch(
    '/:id/floor-plan',
    {
      schema: {
        tags: ['Offices'],
        summary: 'Сохранить маркеры счётчиков и оборудования на 2D-плане отделения',
        params: z.object({ id: z.string().uuid() }),
        body: z.object({
          floorPlanUrl: z.string().optional(),
          markers: z.array(
            z.object({
              id: z.string(),
              x: z.number().min(0).max(100), // Проценты от ширины плана
              y: z.number().min(0).max(100), // Проценты от высоты плана
              type: z.enum(['METER', 'EQUIPMENT', 'ZONE']),
              label: z.string(),
              status: z.enum(['OK', 'WARNING', 'ANOMALY']).default('OK'),
            })
          ),
        }),
      },
    },
    async (request, reply) => {
      const [updated] = await db
        .update(postOffices)
        .set({
          ...(request.body.floorPlanUrl ? { floorPlanUrl: request.body.floorPlanUrl } : {}),
          floorPlanMarkers: request.body.markers,
        })
        .where(eq(postOffices.id, request.params.id))
        .returning();

      if (!updated) return reply.code(404).send({ error: 'NOT_FOUND' });
      return updated;
    }
  );

  // Загрузка фото фасада или 2D-плана в MinIO
  app.post(
    '/:id/upload',
    {
      schema: {
        tags: ['Offices'],
        summary: 'Загрузить фото отделения или файл 2D-плана (field: photo | floorPlan)',
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request, reply) => {
      const data = await request.file();
      if (!data) return reply.code(400).send({ error: 'NO_FILE', message: 'Файл не передан' });

      const buffer = await data.toBuffer();
      const url = await uploadFileToMinio(buffer, data.filename, data.mimetype);
      const targetField = (request.query as any)?.type === 'floorPlan' ? 'floorPlanUrl' : 'photoUrl';

      const [updated] = await db
        .update(postOffices)
        .set({ [targetField]: url })
        .where(eq(postOffices.id, request.params.id))
        .returning();

      return { url, office: updated };
    }
  );
};