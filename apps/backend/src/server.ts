import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import {
  serializerCompiler,
  validatorCompiler,
  ZodTypeProvider,
  jsonSchemaTransform,
} from 'fastify-type-provider-zod';
import { env } from './config/env.js';
import { authPlugin } from './plugins/auth.js';
import { authRoutes } from './routes/auth.routes.js';
import { officesRoutes } from './routes/offices.routes.js';
import { metersRoutes } from './routes/meters.routes.js';
import { tasksRoutes } from './routes/tasks.routes.js';
import { directoriesRoutes } from './routes/directories.routes.js';
import { analyticsRoutes } from './routes/analytics.routes.js';
import { externalRoutes } from './routes/external.routes.js';

const app = Fastify({ logger: true }).withTypeProvider<ZodTypeProvider>();

app.setValidatorCompiler(validatorCompiler);
app.setSerializerCompiler(serializerCompiler);

await app.register(cors, { origin: true });
await app.register(multipart, { limits: { fileSize: 15 * 1024 * 1024 } });

await app.register(swagger, {
  openapi: {
    info: {
      title: 'API «Энергоэффективность отделений почтовой связи»',
      description: 'Веб-сервис учёта энергоресурсов, ППР и ИИ-аналитики сети ОПС (261-ФЗ, ГОСТ Р ИСО 50001)',
      version: '1.0.0',
    },
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      },
    },
  },
  transform: jsonSchemaTransform,
});

await app.register(swaggerUi, { routePrefix: '/docs' });
await app.register(authPlugin);

app.get('/api/v1/health', async () => ({ status: 'ok', time: new Date().toISOString() }));

await app.register(authRoutes, { prefix: '/api/v1/auth' });
await app.register(officesRoutes, { prefix: '/api/v1/offices' });
await app.register(metersRoutes, { prefix: '/api/v1/meters' });
await app.register(tasksRoutes, { prefix: '/api/v1/tasks' });
await app.register(directoriesRoutes, { prefix: '/api/v1/directories' });
await app.register(analyticsRoutes, { prefix: '/api/v1/analytics' });
await app.register(externalRoutes, { prefix: '/api/v1/external' });

const start = async () => {
  try {
    await app.listen({ port: env.PORT, host: '0.0.0.0' });
    console.log(`Backend ready: http://localhost:${env.PORT}`);
    console.log(`Swagger Docs: http://localhost:${env.PORT}/docs`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
};

start();