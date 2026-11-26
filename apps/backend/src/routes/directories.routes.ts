// --- apps/backend/src/routes/directories.routes.ts ---
import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { dictionaries, customFieldDefinitions } from '../db/schema.js';
import { CustomFieldDefSchema } from '@post/shared';

export const directoriesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/',
    {
      schema: {
        tags: ['No-Code Directories'],
        summary: 'Получить все настраиваемые справочники (типы ОПС, оборудование, работы)',
      },
    },
    async () => db.select().from(dictionaries)
  );

  app.post(
    '/',
    {
      schema: {
        tags: ['No-Code Directories'],
        summary: 'Добавить элемент в справочник без программиста',
        body: z.object({
          category: z.enum(['office_type', 'equipment_type', 'work_type', 'resource_type']),
          code: z.string().min(2),
          name: z.string().min(2),
          meta: z.record(z.any()).default({}),
        }),
      },
    },
    async (request, reply) => {
      const [item] = await db.insert(dictionaries).values(request.body).returning();
      return reply.code(201).send(item);
    }
  );

  app.get(
    '/custom-fields',
    {
      schema: {
        tags: ['No-Code Directories'],
        summary: 'Получить схему пользовательских полей (для динамической отрисовки форм на фронте)',
        querystring: z.object({ entityType: z.string().optional() }),
      },
    },
    async (request) => {
      return request.query.entityType
        ? db
            .select()
            .from(customFieldDefinitions)
            .where(eq(customFieldDefinitions.entityType, request.query.entityType))
        : db.select().from(customFieldDefinitions);
    }
  );

  app.post(
    '/custom-fields',
    {
      schema: {
        tags: ['No-Code Directories'],
        summary: 'Создать новое пользовательское поле (текст, число, дата, да/нет, список)',
        body: CustomFieldDefSchema,
      },
    },
    async (request, reply) => {
      const [created] = await db
        .insert(customFieldDefinitions)
        .values({
          entityType: request.body.entityType,
          key: request.body.key,
          label: request.body.label,
          fieldType: request.body.fieldType,
          required: request.body.required,
          options: request.body.options ?? [],
        })
        .returning();
      return reply.code(201).send(created);
    }
  );
};