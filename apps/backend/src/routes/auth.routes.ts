import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { users } from '../db/schema.js';
import { UserRoleSchema } from '@post/shared';

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  // Стандартный вход по email + пароль
  app.post(
    '/login',
    {
      schema: {
        tags: ['Auth'],
        summary: 'Вход в систему по логину и паролю',
        body: z.object({
          email: z.string().email(),
          password: z.string().min(3),
        }),
      },
    },
    async (request, reply) => {
      const [user] = await db.select().from(users).where(eq(users.email, request.body.email));
      if (!user || !(await bcrypt.compare(request.body.password, user.passwordHash))) {
        return reply.code(401).send({ error: 'INVALID_CREDENTIALS', message: 'Неверный email или пароль' });
      }

      const token = app.jwt.sign({
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role as any,
        region: user.region,
        officeId: user.officeId,
      });

      return { token, user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role, region: user.region, officeId: user.officeId } };
    }
  );

  // Быстрый демо-вход в 1 клик под любой из 5 ролей (удобно для жюри и тестирования фронта)
  app.post(
    '/demo-login',
    {
      schema: {
        tags: ['Auth'],
        summary: 'Быстрый вход под демо-пользователем выбранной роли (для презентации и жюри)',
        body: z.object({
          role: UserRoleSchema,
        }),
      },
    },
    async (request, reply) => {
      const [user] = await db.select().from(users).where(eq(users.role, request.body.role)).limit(1);
      if (!user) {
        return reply.code(404).send({ error: 'NOT_FOUND', message: 'Демо-пользователь для роли не найден' });
      }

      const token = app.jwt.sign({
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role as any,
        region: user.region,
        officeId: user.officeId,
      });

      return { token, user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role, region: user.region, officeId: user.officeId } };
    }
  );

  app.get(
    '/me',
    {
      preHandler: [app.authenticate],
      schema: { tags: ['Auth'], summary: 'Получить профиль текущего пользователя' },
    },
    async (request) => request.user
  );
};