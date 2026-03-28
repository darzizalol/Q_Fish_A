import "../workers/load-env";
import { query } from "@/lib/db/index";

async function main() {
  const stuck = await query<{ id: string }>(`
    select id, target_url, status, current_phase, created_at
    from qa_runs
    where status in ('queued', 'preparing_repo', 'running')
    order by created_at desc
  `);

  console.log(`Found ${stuck.rows.length} active/stuck run(s):`);
  console.log(JSON.stringify(stuck.rows, null, 2));

  if (stuck.rows.length > 0) {
    const ids = stuck.rows.map((r) => r.id);
    await query(
      `update qa_runs
       set status = 'cancelled',
           latest_error = 'Cancelled: leftover from pre-fix crash',
           finished_at = now(),
           updated_at = now()
       where id = any($1::uuid[])`,
      [ids]
    );
    console.log(`Cancelled ${ids.length} stuck run(s):`, ids);
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
