import bcrypt from 'bcryptjs';
import { db } from './index.js';
import {
  users,
  dictionaries,
  customFieldDefinitions,
  postOffices,
  tariffs,
  meters,
  meterReadings,
  maintenanceTasks,
} from './schema.js';

async function seed() {
  const existing = await db.select().from(postOffices).limit(1);
  if (existing.length > 0) {
    console.log('Seed skipped: database already contains data.');
    process.exit(0);
  }

  console.log('Seeding synthetic data for Post Energy Efficiency...');
  const passwordHash = await bcrypt.hash('demo123', 10);

  // 1. 5 демо-пользователей под каждую роль из ТЗ
  await db.insert(users).values([
    { email: 'operator@post-energy.ru', passwordHash, fullName: 'Иванова Анна (Оператор ОПС)', role: 'OFFICE_STAFF', region: 'Москва и МО' },
    { email: 'chief@post-energy.ru', passwordHash, fullName: 'Петров Сергей (Начальник ОПС)', role: 'OFFICE_MANAGER', region: 'Москва и МО' },
    { email: 'engineer@post-energy.ru', passwordHash, fullName: 'Смирнов Олег (Главный энергетик)', role: 'MAINTENANCE_TEAM', region: 'Москва и МО' },
    { email: 'regional@post-energy.ru', passwordHash, fullName: 'Козлова Елена (Директор макрорегиона)', role: 'REGIONAL_MANAGER', region: 'Москва и МО' },
    { email: 'admin@post-energy.ru', passwordHash, fullName: 'Администратор системы', role: 'ADMIN', region: null },
  ]);

  // 2. Базовые справочники и No-Code поля
  await db.insert(dictionaries).values([
    { category: 'office_type', code: 'CITY_HUB', name: 'Городское ОПС 1 класса', meta: { normElecSqm: 16.5 } },
    { category: 'office_type', code: 'CITY_STD', name: 'Городское ОПС стандартное', meta: { normElecSqm: 15.0 } },
    { category: 'office_type', code: 'RURAL', name: 'Сельское ОПС', meta: { normElecSqm: 13.5 } },
    { category: 'equipment_type', code: 'LED_LAMP', name: 'Светильник светодиодный LED', meta: { powerW: 36 } },
    { category: 'equipment_type', code: 'OLD_LAMP', name: 'Люминесцентный светильник ЛПО', meta: { powerW: 72, isOld: true } },
    { category: 'equipment_type', code: 'CURTAIN', name: 'Воздушно-тепловая завеса', meta: { powerW: 3000 } },
  ]);

  await db.insert(customFieldDefinitions).values([
    { entityType: 'office', key: 'building_year', label: 'Год постройки здания', fieldType: 'number', required: false, options: [] },
    { entityType: 'office', key: 'has_heat_curtain', label: 'Наличие тепловой завесы', fieldType: 'boolean', required: false, options: [] },
    { entityType: 'office', key: 'heating_source', label: 'Тип отопления', fieldType: 'select', required: false, options: ['Центральное ТЭЦ', 'Газовый котёл', 'Электрокотёл'] },
  ]);

  // 3. Тарифы по 3 регионам
  const regions = ['Москва и МО', 'Санкт-Петербург и ЛО', 'Республика Татарстан'];
  for (const region of regions) {
    await db.insert(tariffs).values([
      { region, resourceType: 'ELECTRICITY', rateRub: '6.4500', unit: 'кВт·ч', validFrom: '2026-01-01' },
      { region, resourceType: 'HEAT', rateRub: '2450.0000', unit: 'Гкал', validFrom: '2026-01-01' },
      { region, resourceType: 'WATER', rateRub: '54.8000', unit: 'м³', validFrom: '2026-01-01' },
    ]);
  }

  // 4. Генерация 24 отделений в 3 регионах за 6 последних месяцев (июнь–ноябрь 2026)
  const months = ['2026-06-25', '2026-07-25', '2026-08-25', '2026-09-25', '2026-10-25', '2026-11-25'];
  const officeTypes = ['Городское ОПС 1 класса', 'Городское ОПС стандартное', 'Сельское ОПС'];

  for (let i = 1; i <= 24; i++) {
    const region = regions[i % regions.length];
    const officeType = officeTypes[i % officeTypes.length];
    const code = String(101000 + i * 17);
    const areaSqm = officeType === 'Сельское ОПС' ? 65 + (i % 25) : 120 + (i % 90);
    const isProblematic = i % 4 === 0; // Каждое 4-е отделение имеет зашитую аномалию перерасхода!

    const [office] = await db
      .insert(postOffices)
      .values({
        code,
        name: `ОПС №${code}`,
        region,
        officeType,
        address: `${region}, ул. Почтовая, д. ${i + 3}`,
        areaSqm: String(areaSqm),
        floors: areaSqm > 160 ? 2 : 1,
        workSchedule: officeType === 'Сельское ОПС' ? 'Вт-Сб 09:00-17:00' : 'Пн-Вс 08:00-21:00',
        monthlyVisitors: Math.round(areaSqm * 22),
        floorPlanMarkers: [
          { id: 'm1', x: 22, y: 30, type: 'METER', label: 'Щит учёта Э/Э', status: isProblematic ? 'ANOMALY' : 'OK' },
          { id: 'm2', x: 75, y: 65, type: 'EQUIPMENT', label: 'Входной тамбур / завеса', status: isProblematic ? 'WARNING' : 'OK' },
        ],
        equipmentList: isProblematic
          ? [
              { name: 'Люминесцентный светильник ЛПО', count: 24, isOld: true },
              { name: 'Электрообогреватель без термостата', count: 3, isOld: true },
            ]
          : [{ name: 'Светильник светодиодный LED', count: 18, isOld: false }],
        customAttributes: {
          building_year: 1978 + (i % 35),
          has_heat_curtain: !isProblematic,
          heating_source: i % 5 === 0 ? 'Электрокотёл' : 'Центральное ТЭЦ',
        },
      })
      .returning();

    // Создаём 2 счётчика на каждое ОПС (Электричество и Тепло)
    const [elecMeter] = await db
      .insert(meters)
      .values({
        officeId: office.id,
        resourceType: 'ELECTRICITY',
        serialNumber: `Меркурий-230-${code}`,
        nextVerificationDate: i % 6 === 0 ? '2026-12-10' : '2028-05-15',
      })
      .returning();

    const [heatMeter] = await db
      .insert(meters)
      .values({
        officeId: office.id,
        resourceType: 'HEAT',
        serialNumber: `ВКТ-7-${code}`,
        nextVerificationDate: '2027-09-01',
      })
      .returning();

    // История показаний за 6 месяцев
    let elecAcc = 10000 + i * 500;
    let heatAcc = 120 + i * 10;

    for (let mIdx = 0; mIdx < months.length; mIdx++) {
      const isLastMonth = mIdx === months.length - 1;
      const anomalyMultiplier = isProblematic && isLastMonth ? 1.48 : 1.0;

      const elecCons = Math.round(areaSqm * 15.5 * anomalyMultiplier);
      elecAcc += elecCons;

      await db.insert(meterReadings).values({
        meterId: elecMeter.id,
        officeId: office.id,
        readingDate: months[mIdx],
        value: String(elecAcc),
        consumption: String(elecCons),
        costRub: String((elecCons * 6.45).toFixed(2)),
        isAnomaly: isProblematic && isLastMonth,
        anomalyReason:
          isProblematic && isLastMonth
            ? 'Превышение удельного расхода на +48% к норме кластера (подозрение на ночной догрев)'
            : null,
      });

      const seasonalFactor = mIdx >= 3 ? 1.0 : 0.15; // Отопление осенью выше
      const heatCons = Number((areaSqm * 0.025 * seasonalFactor * anomalyMultiplier).toFixed(2));
      heatAcc = Number((heatAcc + heatCons).toFixed(2));

      await db.insert(meterReadings).values({
        meterId: heatMeter.id,
        officeId: office.id,
        readingDate: months[mIdx],
        value: String(heatAcc),
        consumption: String(heatCons),
        costRub: String((heatCons * 2450).toFixed(2)),
        isAnomaly: false,
      });
    }

    // Задачи ППР и поверки
    await db.insert(maintenanceTasks).values([
      {
        officeId: office.id,
        taskType: 'CLEANING',
        title: 'Еженедельная комплексная уборка клиентского зала',
        contractorName: 'ООО «Чистый Город»',
        scheduledDate: '2026-11-28',
        status: i % 2 === 0 ? 'DONE' : 'PLANNED',
      },
      {
        officeId: office.id,
        taskType: i % 6 === 0 ? 'VERIFICATION' : 'MAINTENANCE',
        title: i % 6 === 0 ? 'Плановая поверка электросчётчика Меркурий-230' : 'Ревизия электрощитовой и теплового узла',
        contractorName: 'АО «ЭнергоСервис»',
        scheduledDate: '2026-12-05',
        status: 'PLANNED',
      },
    ]);
  }

  console.log('Seed completed: 24 offices, 5 roles, 6 months readings, and anomalies created.');
  process.exit(0);
}

seed().catch((e) => {
  console.error(e);
  process.exit(1);
});