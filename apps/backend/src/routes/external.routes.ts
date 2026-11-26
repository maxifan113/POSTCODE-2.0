// --- apps/backend/src/routes/external.routes.ts ---
import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { env } from '../config/env.js';
import { buildNetworkAnalytics } from '../services/analytics.service.js';

export const externalRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/1c/consumption-report',
    {
      schema: {
        tags: ['External API (1C)'],
        summary: 'Открытый REST API для интеграции с 1С:Бухгалтерия / 1С:ЖКХ',
        headers: z.object({ 'x-api-key': z.string() }),
        querystring: z.object({ period: z.string().optional(), region: z.string().optional() }),
      },
    },
    async (request, reply) => {
      if (request.headers['x-api-key'] !== env.EXTERNAL_API_KEY) {
        return reply.code(401).send({ error: 'INVALID_API_KEY' });
      }
      const data = await buildNetworkAnalytics(request.query);
      return {
        integrationSystem: '1C:Enterprise',
        exportedAt: new Date().toISOString(),
        period: data.period,
        totalRub: data.kpi.totalCostRub,
        items: data.officesRanking.map((o) => ({
          officeIndex: o.code,
          officeName: o.name,
          region: o.region,
          electricityKwh: o.elecConsumption,
          heatGcal: o.heatConsumption,
          accruedRub: o.totalCostRub,
        })),
      };
    }
  );
};