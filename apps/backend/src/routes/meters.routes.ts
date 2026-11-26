import { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { eq, and, desc } from 'drizzle-orm';
import { db } from '../db/index.js';
import { meters, meterReadings, tariffs, postOffices } from '../db/schema.js';
import { SubmitReadingSchema, ResourceTypeSchema } from '@post/shared';
import { detectReadingAnomaly } from '../services/analytics.service.js';
import { recognizeMeterPhoto } from '../services/ai.service.js';
import { parseReadingsExcel } from '../services/excel.service.js';
import { uploadFileToMinio } from '../plugins/minio.js';

export const metersRoutes: FastifyPluginAsyncZod = async (app) => {
  // Список тарифов
  app.get(
    '/tariffs',
    { schema: { tags: ['Meters & Readings'], summary: 'Получить действующие тарифы по регионам' } },
    async () => db.select().from(tariffs)
  );

  // Передача показаний (ручная или после OCR) с проверкой монотонности и расчётом стоимости
  app.post(
    '/readings',
    {
      schema: {
        tags: ['Meters & Readings'],
        summary: 'Внести показания счётчика с расчётом стоимости и проверкой аномалий',
        body: SubmitReadingSchema,
      },
    },
    async (request, reply) => {
      const { meterId, readingDate, value, photoUrl, isReplacement } = request.body;

      const [meter] = await db.select().from(meters).where(eq(meters.id, meterId));
      if (!meter) return reply.code(404).send({ error: 'METER_NOT_FOUND', message: 'Счётчик не найден' });

      const [office] = await db.select().from(postOffices).where(eq(postOffices.id, meter.officeId));
      const [lastReading] = await db
        .select()
        .from(meterReadings)
        .where(eq(meterReadings.meterId, meterId))
        .orderBy(desc(meterReadings.readingDate))
        .limit(1);

      const prevValue = lastReading ? Number(lastReading.value) : 0;
      if (!isReplacement && lastReading && value < prevValue) {
        return reply.code(400).send({
          error: 'NON_MONOTONIC_READING',
          message: `Показание (${value}) меньше предыдущего (${prevValue}). Укажите замену прибора, если счётчик менялся.`,
        });
      }

      const consumption = isReplacement ? value : Math.max(0, value - prevValue);

      // Поиск актуального тарифа региона
      const [tariff] = await db
        .select()
        .from(tariffs)
        .where(and(eq(tariffs.region, office.region), eq(tariffs.resourceType, meter.resourceType)))
        .orderBy(desc(tariffs.validFrom))
        .limit(1);

      const rate = tariff ? Number(tariff.rateRub) : 6.2;
      const costRub = Number((consumption * rate).toFixed(2));

      const anomalyCheck = await detectReadingAnomaly({
        officeId: office.id,
        meterId: meter.id,
        resourceType: meter.resourceType,
        consumption,
      });

      const [saved] = await db
        .insert(meterReadings)
        .values({
          meterId,
          officeId: office.id,
          readingDate,
          value: String(value),
          consumption: String(consumption),
          costRub: String(costRub),
          isAnomaly: anomalyCheck.isAnomaly,
          anomalyReason: anomalyCheck.reason,
          photoUrl: photoUrl || null,
        })
        .returning();

      return reply.code(201).send(saved);
    }
  );

  // Распознавание фото счётчика (OCR)
  app.post(
    '/ocr-photo',
    {
      schema: {
        tags: ['Meters & Readings'],
        summary: 'Загрузить фото счётчика для автоматического распознавания показаний (Tesseract OCR)',
      },
    },
    async (request, reply) => {
      const file = await request.file();
      if (!file) return reply.code(400).send({ error: 'NO_FILE' });

      const buffer = await file.toBuffer();
      const [photoUrl, ocr] = await Promise.all([
        uploadFileToMinio(buffer, file.filename, file.mimetype),
        recognizeMeterPhoto(buffer),
      ]);

      return { photoUrl, ...ocr };
    }
  );

  // Массовый импорт показаний из Excel (.xlsx)
  app.post(
    '/import-excel',
    {
      schema: {
        tags: ['Meters & Readings'],
        summary: 'Массовая загрузка показаний из файла Excel (Колонки: Индекс ОПС | Ресурс | Дата | Показание)',
      },
    },
    async (request, reply) => {
      const file = await request.file();
      if (!file) return reply.code(400).send({ error: 'NO_FILE' });

      const buffer = await file.toBuffer();
      const parsedRows = await parseReadingsExcel(buffer);
      let imported = 0;
      const errors: string[] = [];

      for (const row of parsedRows) {
        const [office] = await db.select().from(postOffices).where(eq(postOffices.code, row.officeCode));
        if (!office) {
          errors.push(`ОПС ${row.officeCode} не найдено`);
          continue;
        }
        const [meter] = await db
          .select()
          .from(meters)
          .where(and(eq(meters.officeId, office.id), eq(meters.resourceType, row.resourceType)));
        if (!meter) {
          errors.push(`Счётчик ${row.resourceType} в ОПС ${row.officeCode} не найден`);
          continue;
        }

        const [last] = await db
          .select()
          .from(meterReadings)
          .where(eq(meterReadings.meterId, meter.id))
          .orderBy(desc(meterReadings.readingDate))
          .limit(1);

        const prevVal = last ? Number(last.value) : 0;
        const consumption = Math.max(0, row.value - prevVal);
        const costRub = Number((consumption * 6.2).toFixed(2));

        await db.insert(meterReadings).values({
          meterId: meter.id,
          officeId: office.id,
          readingDate: row.readingDate,
          value: String(row.value),
          consumption: String(consumption),
          costRub: String(costRub),
          isAnomaly: false,
        });
        imported++;
      }

      return { totalRows: parsedRows.length, imported, errors };
    }
  );
};