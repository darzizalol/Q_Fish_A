import "./load-env";

import { claimNextQueuedRun } from "@/lib/db/runs";
import { getServerEnv } from "@/lib/env";
import { processRun } from "@/lib/qa/run-processor";
import { sleep } from "@/lib/qa/utils";

async function main() {
  const env = getServerEnv();

  do {
    const run = await claimNextQueuedRun();

    if (run) {
      try {
        await processRun(run);
      } catch (error) {
        console.error("Worker failed while processing run:", error);
      }
    } else if (env.RUN_ONCE) {
      break;
    } else {
      await sleep(env.WORKER_POLL_INTERVAL_MS);
    }
  } while (!env.RUN_ONCE);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
