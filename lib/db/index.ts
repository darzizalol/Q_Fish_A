import { Pool, type PoolClient, type QueryResultRow } from "pg";

import { getServerEnv } from "@/lib/env";

let pool: Pool | null = null;

function getPool() {
  if (!pool) {
    const env = getServerEnv();

    if (!env.DATABASE_URL) {
      throw new Error("DATABASE_URL is required to access Supabase Postgres.");
    }

    pool = new Pool({
      connectionString: env.DATABASE_URL
    });
  }

  return pool;
}

export async function query<T extends QueryResultRow>(
  text: string,
  params: unknown[] = []
) {
  return getPool().query<T>(text, params);
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await getPool().connect();

  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
