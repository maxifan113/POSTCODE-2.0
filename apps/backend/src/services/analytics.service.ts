import { eq, and, desc, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { postOffices, meters, meterReadings, tariffs } from '../db/schema.js';
import { calculateEnPI } from '@post/shared';

export interface RecommendationItem {
  id: string;
  officeId: string;
  officeCode: string;
  officeName: string;
  region: string;
  resourceType: string;
  severity: 'HIGH' | 'MEDIUM';
  issue: string;
  explanation: string;
  action: string;
  overconsumptionRubMonth: number;
  estimatedSavingYearRub: number;
  estimatedCapexRub: number;
  paybackMonths: number;
}

/**
 * Проверка нового показания на аномалию (история ОПС + кластер по типу и региону)
 */
export async function detectReadingAnomaly(params: {
  officeId: string;
  meterId: string;
  resourceType: string;
  consumption: number;
}) {
  const [office] = await db.select().from(postOffices).where(eq(postOffices.id, params.officeId));
  if (!office) return { isAnomaly: false, reason: null };

  const area = Number(office.areaSqm) || 100;
  const currentSpecific = params.consumption / area;

  // 1. Историческое среднее по этому счётчику за последние 6 записей
  const history = await db
    .select({ consumption: meterReadings.consumption })
    .from(meterReadings)
    .where(eq(meterReadings.meterId, params.meterId))
    .orderBy(desc(meterReadings.readingDate))
    .limit(6);

  if (history.length >= 3) {
    const values = history.map((h) => Number(h.consumption));
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance = values.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / values.length;
    const stdDev = Math.sqrt(variance);

    if (stdDev > 0 && params.consumption > mean + 2 * stdDev && params.consumption > mean * 1.25) {
      const pct = Math.round(((params.consumption - mean) / mean) * 100);
      return {
        isAnomaly: true,
        reason: `Резкий скачок потребления на +${pct}% относительно среднего по данному ОПС (${mean.toFixed(1)} ед.)`,
      };
    }
  }

  // 2. Кластерный бенчмарк по региону и типу ОПС
  const clusterRows = await db
    .select({
      avgSpecific: sql<number>`AVG(CAST(${meterReadings.consumption} AS FLOAT) / NULLIF(CAST(${postOffices.areaSqm} AS FLOAT), 0))`,
    })
    .from(meterReadings)
    .innerJoin(meters, eq(meterReadings.meterId, meters.id))
    .innerJoin(postOffices, eq(meterReadings.officeId, postOffices.id))
    .where(
      and(
        eq(postOffices.region, office.region),
        eq(postOffices.officeType, office.officeType),
        eq(meters.resourceType, params.resourceType)
      )
    );

  const clusterAvg = Number(clusterRows[0]?.avgSpecific || 0);
  if (clusterAvg > 0 && currentSpecific > clusterAvg * 1.3) {
    const pct = Math.round(((currentSpecific - clusterAvg) / clusterAvg) * 100);
    return {
      isAnomaly: true,
      reason: `Удельное потребление (${currentSpecific.toFixed(2)}/м²) на +${pct}% выше нормы кластера «${office.officeType}»`,
    };
  }

  return { isAnomaly: false, reason: null };
}

/**
 * Формирование аналитического отчёта по сети и рекомендаций с оценкой в рублях
 */
export async function buildNetworkAnalytics(filters: { region?: string; period?: string }) {
  const offices = filters.region
    ? await db.select().from(postOffices).where(eq(postOffices.region, filters.region))
    : await db.select().from(postOffices);

  const allReadings = await db
    .select({
      id: meterReadings.id,
      officeId: meterReadings.officeId,
      readingDate: meterReadings.readingDate,
      consumption: meterReadings.consumption,
      costRub: meterReadings.costRub,
      isAnomaly: meterReadings.isAnomaly,
      anomalyReason: meterReadings.anomalyReason,
      resourceType: meters.resourceType,
    })
    .from(meterReadings)
    .innerJoin(meters, eq(meterReadings.meterId, meters.id))
    .orderBy(desc(meterReadings.readingDate));

  // Берём последний доступный месяц или указанный period (YYYY-MM)
  const targetPrefix = filters.period || (allReadings[0]?.readingDate?.slice(0, 7) ?? '2026-11');
  const periodReadings = allReadings.filter((r) => r.readingDate.startsWith(targetPrefix));

  const officeStats = offices.map((office) => {
    const oReadings = periodReadings.filter((r) => r.officeId === office.id);
    const totalCostRub = oReadings.reduce((sum, r) => sum + Number(r.costRub), 0);
    const elecConsumption = oReadings
      .filter((r) => r.resourceType === 'ELECTRICITY')
      .reduce((sum, r) => sum + Number(r.consumption), 0);
    const heatConsumption = oReadings
      .filter((r) => r.resourceType === 'HEAT')
      .reduce((sum, r) => sum + Number(r.consumption), 0);

    const anomalies = oReadings.filter((r) => r.isAnomaly);
    const areaSqm = Number(office.areaSqm);
    const enpiElec = calculateEnPI({
      consumption: elecConsumption,
      costRub: totalCostRub,
      areaSqm,
      visitors: office.monthlyVisitors,
    });

    return {
      officeId: office.id,
      code: office.code,
      name: office.name,
      region: office.region,
      officeType: office.officeType,
      areaSqm,
      monthlyVisitors: office.monthlyVisitors,
      totalCostRub: Number(totalCostRub.toFixed(2)),
      elecConsumption: Number(elecConsumption.toFixed(1)),
      heatConsumption: Number(heatConsumption.toFixed(2)),
      elecPerSqm: enpiElec.perSqm,
      costPerSqm: enpiElec.costPerSqm,
      costPerVisitor: enpiElec.costPerVisitor,
      hasAnomaly: anomalies.length > 0,
      anomaliesCount: anomalies.length,
      equipmentList: office.equipmentList as Array<{ name: string; count: number; isOld?: boolean }>,
    };
  });

  // Генерация объяснимых рекомендаций с расчётом ROI в рублях
  const recommendations: RecommendationItem[] = [];

  for (const st of officeStats) {
    if (!st.hasAnomaly && st.costPerSqm < 180) continue;

    const hasOldLights = st.equipmentList?.some(
      (e) => e.isOld && e.name.toLowerCase().includes('светильник')
    );
    const hasHeaters = st.equipmentList?.some(
      (e) => e.name.toLowerCase().includes('обогревател') || e.name.toLowerCase().includes('конвектор')
    );

    if (hasOldLights || st.elecPerSqm > 22) {
      const overMonth = Math.round(st.totalCostRub * 0.22);
      const savingYear = overMonth * 12;
      const capex = Math.round(st.areaSqm * 320); // ~320 ₽/м² на модернизацию LED + датчики
      recommendations.push({
        id: `rec-elec-${st.officeId}`,
        officeId: st.officeId,
        officeCode: st.code,
        officeName: st.name,
        region: st.region,
        resourceType: 'ELECTRICITY',
        severity: 'HIGH',
        issue: `Перерасход электроэнергии: ${st.elecPerSqm} кВт·ч/м² при норме кластера 16.5 кВт·ч/м²`,
        explanation: hasOldLights
          ? 'В паспорте объекта числятся устаревшие люминесцентные светильники без датчиков присутствия в подсобных зонах.'
          : 'Фиксируется повышенное базовое потребление в нерабочие часы и выходные дни.',
        action: 'Замена светильников на светодиодные (LED) и установка реле времени / датчиков движения в подсобке',
        overconsumptionRubMonth: overMonth,
        estimatedSavingYearRub: savingYear,
        estimatedCapexRub: capex,
        paybackMonths: Math.max(1, Math.round((capex / Math.max(1, savingYear)) * 12)),
      });
    }

    if (hasHeaters || st.heatConsumption > st.areaSqm * 0.035) {
      const overMonth = Math.round(st.totalCostRub * 0.18);
      const savingYear = overMonth * 7; // 7 месяцев отопительного сезона
      const capex = 24000;
      recommendations.push({
        id: `rec-heat-${st.officeId}`,
        officeId: st.officeId,
        officeName: st.name,
        officeCode: st.code,
        region: st.region,
        resourceType: 'HEAT',
        severity: 'MEDIUM',
        issue: `Повышенные теплопотери входной группы и зала (${st.costPerSqm} ₽/м² общих затрат)`,
        explanation: hasHeaters
          ? 'Используются электрообогреватели для догрева зала при открывании входной двери.'
          : 'Отсутствует автоматическое погодное регулирование и ночное снижение температуры.',
        action: 'Установка воздушно-тепловой завесы с термостатом и герметизация тамбура',
        overconsumptionRubMonth: overMonth,
        estimatedSavingYearRub: savingYear,
        estimatedCapexRub: capex,
        paybackMonths: Math.max(1, Math.round((capex / Math.max(1, savingYear)) * 12)),
      });
    }
  }

  recommendations.sort((a, b) => b.estimatedSavingYearRub - a.estimatedSavingYearRub);

  const totalCostRub = officeStats.reduce((s, o) => s + o.totalCostRub, 0);
  const potentialSavingYearRub = recommendations.reduce((s, r) => s + r.estimatedSavingYearRub, 0);
  const avgCostPerSqm =
    officeStats.length > 0
      ? Number((officeStats.reduce((s, o) => s + o.costPerSqm, 0) / officeStats.length).toFixed(2))
      : 0;

  return {
    period: targetPrefix,
    kpi: {
      officesCount: officeStats.length,
      totalCostRub: Number(totalCostRub.toFixed(2)),
      anomaliesCount: officeStats.filter((o) => o.hasAnomaly).length,
      potentialSavingYearRub,
      avgCostPerSqm,
    },
    officesRanking: officeStats.sort((a, b) => b.costPerSqm - a.costPerSqm),
    recommendations: recommendations.slice(0, 15),
  };
}