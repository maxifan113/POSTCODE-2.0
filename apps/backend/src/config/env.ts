import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  MINIO_ENDPOINT: z.string().default('http://localhost:9000'),
  MINIO_PUBLIC_URL: z.string().default('http://localhost:9000'),
  MINIO_ACCESS_KEY: z.string().default('minioadmin'),
  MINIO_SECRET_KEY: z.string().default('minioadmin123'),
  MINIO_BUCKET: z.string().default('post-ops-files'),
  JWT_SECRET: z.string().default('dev_super_secret_key_change_in_prod'),
  EXTERNAL_API_KEY: z.string().default('1c-integration-demo-key-2026'),
  LLM_PROVIDER: z.enum(['mock', 'gigachat', 'yandexgpt']).default('mock'),
  GIGACHAT_AUTH_KEY: z.string().optional(),
  YANDEX_API_KEY: z.string().optional(),
  YANDEX_FOLDER_ID: z.string().optional(),
});

export const env = EnvSchema.parse(process.env);