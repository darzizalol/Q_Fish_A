alter table qa_runs
  add column if not exists current_phase text,
  add column if not exists phase_started_at timestamptz,
  add column if not exists last_heartbeat_at timestamptz,
  add column if not exists stuck_at timestamptz,
  add column if not exists stuck_reason text;

create table if not exists qa_run_events (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references qa_runs(id) on delete cascade,
  iteration_number integer,
  phase_key text not null,
  state text not null check (state in ('started', 'heartbeat', 'info', 'completed', 'failed', 'cancelled')),
  message text not null,
  provider text not null check (provider in ('system', 'github', 'tinyfish', 'openai', 'database')),
  error_code text,
  error_detail text,
  meta jsonb,
  created_at timestamptz not null default now()
);

create index if not exists qa_run_events_run_idx on qa_run_events(run_id, created_at);
create index if not exists qa_runs_monitor_idx on qa_runs(status, current_phase, last_heartbeat_at);
