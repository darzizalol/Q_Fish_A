import { createClient } from "@supabase/supabase-js";

import { getServerEnv } from "@/lib/env";

let serviceClient: ReturnType<typeof createClient> | null = null;

export function getSupabaseServiceClient() {
  if (!serviceClient) {
    const env = getServerEnv();

    if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error("Supabase service credentials are missing.");
    }

    serviceClient = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  }

  return serviceClient;
}
