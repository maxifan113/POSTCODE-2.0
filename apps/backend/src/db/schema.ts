import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  numeric,
  boolean,
  timestamp,
  date,
  jsonb,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: varchar('full_name', { length: 255 }).notNull(),
  role: varchar('role', { length: 50 }).notNull(), // UserRole
  region: varchar('region', { length: 120 }),
  officeId: uuid('office_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const dictionaries = pgTable('dictionaries', {
  id: uuid('id').defaultRandom().primaryKey(),
  category: varchar('category', { length: 50 }).notNull(), // 'office_type' | 'equipment_type' | 'work_type' | 'resource_type'
  code: varchar('code', { length: 80 }).notNull(),
  name: varchar('name', { length: 255 }).notNull(),
  meta: jsonb('meta').default({}).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
});

export const customFieldDefinitions = pgTable('custom_field_definitions', {
  id: uuid('id').defaultRandom().primaryKey(),
  entityType: varchar('entity_type', { length: 50 }).notNull(), // 'office' | 'equipment' | 'meter' | 'task'
  key: varchar('key', { length: 80 }).notNull(),
  label: varchar('label', { length: 255 }).notNull(),
  fieldType: varchar('field_type', { length: 30 }).notNull(), // 'text' | 'number' | 'date' | 'boolean' | 'select'
  required: boolean('required').default(false).notNull(),
  options: jsonb('options').default([]).notNull(),
});

export const postOffices = pgTable('post_offices', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 20 }).notNull().unique(),
  name: varchar('name', { length: 255 }).notNull(),
  region: varchar('region', { length: 120 }).notNull(),
  officeType: varchar('office_type', { length: 100 }).notNull(),
  address: text('address').notNull(),
  areaSqm: numeric('area_sqm', { precision: 10, scale: 2 }).notNull(),
  floors: integer('floors').default(1).notNull(),
  workSchedule: varchar('work_schedule', { length: 255 }).notNull(),
  monthlyVisitors: integer('monthly_visitors').default(1500).notNull(),
  photoUrl: text('photo_url'),
  floorPlanUrl: text('floor_plan_url'),
  floorPlanMarkers: jsonb('floor_plan_markers').default([]).notNull(),
  equipmentList: jsonb('equipment_list').default([]).notNull(), // Список оборудования ОПС для анализа ИИ
  responsibleUserId: uuid('responsible_user_id'),
  customAttributes: jsonb('custom_attributes').default({}).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const tariffs = pgTable('tariffs', {
  id: uuid('id').defaultRandom().primaryKey(),
  region: varchar('region', { length: 120 }).notNull(),
  resourceType: varchar('resource_type', { length: 30 }).notNull(), // ELECTRICITY, HEAT, WATER, GAS
  rateRub: numeric('rate_rub', { precision: 10, scale: 4 }).notNull(),
  unit: varchar('unit', { length: 20 }).notNull(),
  validFrom: date('valid_from').notNull(),
});

export const meters = pgTable('meters', {
  id: uuid('id').defaultRandom().primaryKey(),
  officeId: uuid('office_id').references(() => postOffices.id, { onDelete: 'cascade' }).notNull(),
  resourceType: varchar('resource_type', { length: 30 }).notNull(),
  serialNumber: varchar('serial_number', { length: 100 }).notNull(),
  nextVerificationDate: date('next_verification_date').notNull(),
  customAttributes: jsonb('custom_attributes').default({}).notNull(),
});

export const meterReadings = pgTable('meter_readings', {
  id: uuid('id').defaultRandom().primaryKey(),
  meterId: uuid('meter_id').references(() => meters.id, { onDelete: 'cascade' }).notNull(),
  officeId: uuid('office_id').references(() => postOffices.id, { onDelete: 'cascade' }).notNull(),
  readingDate: date('reading_date').notNull(),
  value: numeric('value', { precision: 12, scale: 3 }).notNull(),
  consumption: numeric('consumption', { precision: 12, scale: 3 }).notNull(),
  costRub: numeric('cost_rub', { precision: 12, scale: 2 }).notNull(),
  isAnomaly: boolean('is_anomaly').default(false).notNull(),
  anomalyReason: text('anomaly_reason'),
  photoUrl: text('photo_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const maintenanceTasks = pgTable('maintenance_tasks', {
  id: uuid('id').defaultRandom().primaryKey(),
  officeId: uuid('office_id').references(() => postOffices.id, { onDelete: 'cascade' }).notNull(),
  taskType: varchar('task_type', { length: 30 }).notNull(), // CLEANING, MAINTENANCE, VERIFICATION, REPAIR
  title: varchar('title', { length: 255 }).notNull(),
  contractorName: varchar('contractor_name', { length: 255 }),
  scheduledDate: date('scheduled_date').notNull(),
  completedAt: timestamp('completed_at'),
  status: varchar('status', { length: 30 }).default('PLANNED').notNull(), // PLANNED, IN_PROGRESS, DONE, OVERDUE
  notes: text('notes'),
  customAttributes: jsonb('custom_attributes').default({}).notNull(),
});