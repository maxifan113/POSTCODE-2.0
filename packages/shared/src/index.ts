import { z } from 'zod';

// 1. Роли пользователей (RBAC)
export const UserRoleSchema = z.enum([
  'OFFICE_STAFF',     // Сотрудник отделения
  'OFFICE_MANAGER',   // Руководитель ОПС
  'MAINTENANCE_TEAM', // Служба эксплуатации
  'REGIONAL_MANAGER', // Региональный менеджер
  'ADMIN',            // Администратор
]);
export type UserRole = z.infer<typeof UserRoleSchema>;

// 2. Типы ресурсов и работ
export const ResourceTypeSchema = z.enum(['ELECTRICITY', 'HEAT', 'WATER', 'GAS']);
export type ResourceType = z.infer<typeof ResourceTypeSchema>;

export const MaintenanceTypeSchema = z.enum(['CLEANING', 'MAINTENANCE', 'VERIFICATION', 'REPAIR']);
export type MaintenanceType = z.infer<typeof MaintenanceTypeSchema>;

// 3. No-Code конструктор пользовательских полей
export const CustomFieldTypeSchema = z.enum(['text', 'number', 'date', 'boolean', 'select']);
export type CustomFieldType = z.infer<typeof CustomFieldTypeSchema>;

export const CustomFieldDefSchema = z.object({
  id: z.string().uuid().optional(),
  entityType: z.enum(['office', 'equipment', 'meter', 'task']),
  key: z.string().regex(/^[a-z0-9_]+$/),
  label: z.string().min(1),
  fieldType: CustomFieldTypeSchema,
  required: z.boolean().default(false),
  options: z.array(z.string()).optional(),
});
export type CustomFieldDef = z.infer<typeof CustomFieldDefSchema>;

export function buildDynamicZodSchema(definitions: CustomFieldDef[]) {
  const shape: Record<string, z.ZodTypeAny> = {};

  for (const def of definitions) {
    let fieldSchema: z.ZodTypeAny;
    switch (def.fieldType) {
      case 'number':
        fieldSchema = z.coerce.number();
        break;
      case 'boolean':
        fieldSchema = z.boolean();
        break;
      case 'date':
        fieldSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}/);
        break;
      case 'select':
        fieldSchema = def.options?.length
          ? z.enum(def.options as [string, ...string[]])
          : z.string();
        break;
      default:
        fieldSchema = z.string();
    }
    shape[def.key] = def.required ? fieldSchema : fieldSchema.optional().nullable();
  }

  return z.object(shape).passthrough();
}

// 4. DTO карточек и показаний
export const CreateOfficeSchema = z.object({
  code: z.string().min(3),
  name: z.string().min(2),
  region: z.string().min(2),
  officeType: z.string().min(2),
  address: z.string().min(5),
  areaSqm: z.number().positive(),
  floors: z.number().int().positive().default(1),
  workSchedule: z.string().default('Пн-Пт 08:00-20:00, Сб 09:00-18:00'),
  monthlyVisitors: z.number().int().nonnegative().default(1500),
  responsibleUserId: z.string().uuid().optional().nullable(),
  customAttributes: z.record(z.any()).default({}),
});
export type CreateOfficeDto = z.infer<typeof CreateOfficeSchema>;

export const SubmitReadingSchema = z.object({
  meterId: z.string().uuid(),
  readingDate: z.string(),
  value: z.number().nonnegative(),
  photoUrl: z.string().url().optional().nullable(),
  isReplacement: z.boolean().default(false),
});
export type SubmitReadingDto = z.infer<typeof SubmitReadingSchema>;

// 5. Единые формулы расчёта удельных показателей (EnPI по ИСО 50001)
export function calculateEnPI(params: {
  consumption: number;
  costRub: number;
  areaSqm: number;
  visitors: number;
}) {
  const perSqm = params.areaSqm > 0 ? Number((params.consumption / params.areaSqm).toFixed(2)) : 0;
  const costPerSqm = params.areaSqm > 0 ? Number((params.costRub / params.areaSqm).toFixed(2)) : 0;
  const costPerVisitor = params.visitors > 0 ? Number((params.costRub / params.visitors).toFixed(2)) : 0;
  return { perSqm, costPerSqm, costPerVisitor };
}