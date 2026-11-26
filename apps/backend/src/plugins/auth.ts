import { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import * as fastifyJwt from '@fastify/jwt';
import { UserRole } from '@post/shared';
import { env } from '../config/env.js';

export interface JwtUserPayload {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  region?: string | null;
  officeId?: string | null;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JwtUserPayload;
    user: JwtUserPayload;
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireRoles: (
      roles: UserRole[]
    ) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

const jwtPlugin = (fastifyJwt as any).default ?? fastifyJwt;

const authPluginCallback: FastifyPluginAsync = async (app) => {
  await app.register(jwtPlugin, {
    secret: env.JWT_SECRET,
  });

  app.decorate('authenticate', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await request.jwtVerify();
    } catch {
      return reply.code(401).send({ error: 'UNAUTHORIZED', message: 'Требуется авторизация' });
    }
  });

  app.decorate('requireRoles', (allowedRoles: UserRole[]) => {
    return async (request: FastifyRequest, reply: FastifyReply) => {
      await request.jwtVerify();
      if (!allowedRoles.includes(request.user.role)) {
        return reply.code(403).send({
          error: 'FORBIDDEN',
          message: `Недостаточно прав. Требуется одна из ролей: ${allowedRoles.join(', ')}`,
        });
      }
    };
  });
};

(authPluginCallback as any)[Symbol.for('skip-override')] = true;

export const authPlugin = authPluginCallback;