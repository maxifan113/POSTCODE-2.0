// --- apps/backend/src/routes/analytics.routes.ts ---
import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { buildNetworkAnalytics } from '../services/analytics.service.js';
import { askEnergyAssistant } from '../services/ai.service.js';
import { generateAnalyticsWorkbook } from '../services/excel.service.js';

export const analyticsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/summary',
    {
      schema: {
        tags: ['Analytics & AI'],
        summary: 'Сводная аналитика по сети ОПС, рейтинг удельного потребления и рекомендации в рублях',
        querystring: z.object({
          region: z.string().optional(),
          period: z.string().optional(),
        }),
      },
    },
    async (request) => buildNetworkAnalytics(request.query)
  );

  app.post(
    '/ai-assistant',
    {
      schema: {
        tags: ['Analytics & AI'],
        summary: 'Задать вопрос ИИ-ассистенту по экономии и аномалиям (GigaChat / YandexGPT / Core)',
        body: z.object({
          question: z.string().min(3),
          region: z.string().optional(),
        }),
      },
    },
    async (request) => askEnergyAssistant(request.body.question, request.body.region)
  );

  app.get(
    '/export-excel',
    {
      schema: {
        tags: ['Analytics & AI'],
        summary: 'Скачать отчёт по энергоэффективности и ROI мероприятий в формате Excel (.xlsx)',
        querystring: z.object({ region: z.string().optional() }),
      },
    },
    async (request, reply) => {
      const buffer = await generateAnalyticsWorkbook(request.query.region);
      reply
        .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .header('Content-Disposition', 'attachment; filename="post_energy_report.xlsx"');
      return reply.send(buffer);
    }
  );
};