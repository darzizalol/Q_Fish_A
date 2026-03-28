import { z } from "zod";

const clientEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional()
});

const serverEnvSchema = clientEnvSchema.extend({
  DATABASE_URL: z.string().min(1).optional(),
  GITHUB_TOKEN: z.string().min(1).optional(),
  MAX_QA_ITERATIONS: z.coerce.number().int().positive().default(5),
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_MODEL: z.string().min(1).default("gpt-4.1"),
  RUN_ONCE: z.coerce.boolean().default(false),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  TINYFISH_API_KEY: z.string().min(1).optional(),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(5000)
});

type ClientEnv = z.infer<typeof clientEnvSchema>;
type ServerEnv = z.infer<typeof serverEnvSchema>;

let clientEnvCache: ClientEnv | null = null;
let serverEnvCache: ServerEnv | null = null;

export function normalizeOptionalEnvValue(value: string | undefined) {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length ? trimmed : undefined;
}

export function getClientEnv(): ClientEnv {
  if (!clientEnvCache) {
    clientEnvCache = clientEnvSchema.parse({
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
        normalizeOptionalEnvValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
      NEXT_PUBLIC_SUPABASE_URL: normalizeOptionalEnvValue(
        process.env.NEXT_PUBLIC_SUPABASE_URL
      )
    });
  }

  return clientEnvCache;
}

export function getServerEnv(): ServerEnv {
  if (!serverEnvCache) {
    serverEnvCache = serverEnvSchema.parse({
      DATABASE_URL: normalizeOptionalEnvValue(process.env.DATABASE_URL),
      GITHUB_TOKEN: normalizeOptionalEnvValue(process.env.GITHUB_TOKEN),
      MAX_QA_ITERATIONS: process.env.MAX_QA_ITERATIONS,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
        normalizeOptionalEnvValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
      NEXT_PUBLIC_SUPABASE_URL: normalizeOptionalEnvValue(
        process.env.NEXT_PUBLIC_SUPABASE_URL
      ),
      OPENAI_API_KEY: normalizeOptionalEnvValue(process.env.OPENAI_API_KEY),
      OPENAI_MODEL: normalizeOptionalEnvValue(process.env.OPENAI_MODEL),
      RUN_ONCE: process.env.RUN_ONCE,
      SUPABASE_SERVICE_ROLE_KEY: normalizeOptionalEnvValue(
        process.env.SUPABASE_SERVICE_ROLE_KEY
      ),
      TINYFISH_API_KEY: normalizeOptionalEnvValue(process.env.TINYFISH_API_KEY),
      WORKER_POLL_INTERVAL_MS: process.env.WORKER_POLL_INTERVAL_MS
    });
  }

  return serverEnvCache;
}

export function isServerEnvConfigured() {
  const env = getServerEnv();

  return Boolean(
    env.DATABASE_URL &&
      env.OPENAI_API_KEY &&
      env.TINYFISH_API_KEY &&
      env.NEXT_PUBLIC_SUPABASE_URL &&
      env.SUPABASE_SERVICE_ROLE_KEY
  );
}
