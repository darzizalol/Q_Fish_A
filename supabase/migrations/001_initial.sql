create extension if not exists "pgcrypto";

create table if not exists qa_runs (
  id uuid primary key default gen_random_uuid(),
  target_url text not null,
  github_url text not null,
  status text not null default 'queued' check (status in ('queued', 'preparing_repo', 'running', 'completed', 'failed', 'cancelled')),
  current_iteration integer not null default 0,
  total_iterations integer not null default 5,
  latest_error text,
  repo_digest jsonb,
  final_report jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create table if not exists qa_iterations (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references qa_runs(id) on delete cascade,
  iteration_number integer not null,
  goal text not null,
  retry_count integer not null default 0,
  tinyfish_run_id text,
  tinyfish_status text,
  tinyfish_streaming_url text,
  tinyfish_result jsonb,
  ai_evaluation jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists qa_artifacts (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references qa_runs(id) on delete cascade,
  iteration_id uuid references qa_iterations(id) on delete cascade,
  kind text not null,
  path text not null,
  public_url text,
  source_url text,
  mime_type text,
  meta jsonb,
  created_at timestamptz not null default now()
);

create table if not exists qa_findings (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references qa_runs(id) on delete cascade,
  iteration_id uuid references qa_iterations(id) on delete set null,
  title text not null,
  summary text not null,
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  page_url text,
  reproduction_steps text not null,
  screenshot_artifact_id uuid references qa_artifacts(id) on delete set null,
  dedupe_key text not null,
  ai_confidence numeric,
  meta jsonb,
  created_at timestamptz not null default now(),
  unique (run_id, dedupe_key)
);

create table if not exists qa_network_events (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references qa_runs(id) on delete cascade,
  iteration_id uuid references qa_iterations(id) on delete cascade,
  request_url text not null,
  method text,
  status_code integer,
  ok boolean,
  resource_type text,
  meta jsonb,
  created_at timestamptz not null default now()
);

create index if not exists qa_runs_status_created_idx on qa_runs(status, created_at);
create index if not exists qa_iterations_run_idx on qa_iterations(run_id, iteration_number);
create index if not exists qa_findings_run_idx on qa_findings(run_id, severity);
create index if not exists qa_artifacts_run_idx on qa_artifacts(run_id, kind);
create index if not exists qa_network_events_run_idx on qa_network_events(run_id, status_code);

insert into storage.buckets (id, name, public)
values ('qa-screenshots', 'qa-screenshots', true)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('qa-logs', 'qa-logs', true)
on conflict (id) do nothing;
