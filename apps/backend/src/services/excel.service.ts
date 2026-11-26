import ExcelJS from 'exceljs';
import { buildNetworkAnalytics } from './analytics.service.js';

export async function generateAnalyticsWorkbook(region?: string): Promise<Buffer> {
  const data = await buildNetworkAnalytics({ region });
  const workbook = new ExcelJS.Workbook();

  // Лист 1: Рейтинг отделений
  const sheetOffices = workbook.addWorksheet('Энергоэффективность ОПС');
  sheetOffices.columns = [
    { header: 'Индекс ОПС', key: 'code', width: 14 },
    { header: 'Наименование', key: 'name', width: 32 },
    { header: 'Регион', key: 'region', width: 22 },
    { header: 'Тип объекта', key: 'officeType', width: 20 },
    { header: 'Площадь, м²', key: 'areaSqm', width: 14 },
    { header: 'Посетителей/мес', key: 'monthlyVisitors', width: 16 },
    { header: 'Затраты, ₽', key: 'totalCostRub', width: 16 },
    { header: 'Уд. расход, ₽/м²', key: 'costPerSqm', width: 18 },
    { header: 'Э/Э, кВт·ч/м²', key: 'elecPerSqm', width: 16 },
    { header: 'Аномалия', key: 'hasAnomaly', width: 14 },
  ];

  sheetOffices.getRow(1).font = { bold: true };
  for (const row of data.officesRanking) {
    sheetOffices.addRow({
      ...row,
      hasAnomaly: row.hasAnomaly ? 'ДА (Перерасход)' : 'Норма',
    });
  }

  // Лист 2: План мероприятий с расчётом окупаемости
  const sheetRecs = workbook.addWorksheet('Рекомендации и ROI');
  sheetRecs.columns = [
    { header: 'Индекс ОПС', key: 'officeCode', width: 14 },
    { header: 'Отделение', key: 'officeName', width: 30 },
    { header: 'Ресурс', key: 'resourceType', width: 15 },
    { header: 'Выявленная проблема', key: 'issue', width: 42 },
    { header: 'Рекомендуемое мероприятие', key: 'action', width: 45 },
    { header: 'Экономия, ₽/год', key: 'estimatedSavingYearRub', width: 18 },
    { header: 'Затраты (CAPEX), ₽', key: 'estimatedCapexRub', width: 18 },
    { header: 'Окупаемость, мес.', key: 'paybackMonths', width: 18 },
  ];

  sheetRecs.getRow(1).font = { bold: true };
  for (const rec of data.recommendations) {
    sheetRecs.addRow(rec);
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function parseReadingsExcel(buffer: Buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as any);
  const sheet = workbook.worksheets[0];
  const rows: Array<{ officeCode: string; resourceType: string; readingDate: string; value: number }> = [];

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // Пропускаем заголовок
    const officeCode = String(row.getCell(1).value || '').trim();
    const resourceType = String(row.getCell(2).value || '').trim().toUpperCase();
    const readingDate = String(row.getCell(3).value || '').trim();
    const value = Number(row.getCell(4).value);

    if (officeCode && resourceType && readingDate && !Number.isNaN(value)) {
      rows.push({ officeCode, resourceType, readingDate, value });
    }
  });

  return rows;
}