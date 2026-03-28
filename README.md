# Q Fish A

Autonomous frontend QA testing app built with Next.js, Supabase, TinyFish, and OpenAI.

## Setup

1. Copy `.env.example` to `.env.local` and fill in the required values.
2. Install dependencies with `pnpm install`.
3. Create a Supabase project.
4. Apply the SQL migration in `supabase/migrations/001_initial.sql`.
5. Start the app with `pnpm dev`.
6. Start the worker in a separate shell with `pnpm worker:dev`.

## Environment

- `OPENAI_API_KEY`: OpenAI API key used for iteration analysis and final reports.
- `OPENAI_MODEL`: Optional override for the OpenAI Responses model.
- `TINYFISH_API_KEY`: TinyFish Web Agent API key.
- `NEXT_PUBLIC_SUPABASE_URL`: Supabase project URL.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: Supabase anon or publishable key.
- `SUPABASE_SERVICE_ROLE_KEY`: Service role key for storage uploads.
- `DATABASE_URL`: Direct Postgres connection string for Supabase.
- `GITHUB_TOKEN`: Optional token for higher GitHub clone limits.

## Worker Flow

1. Pull the oldest queued run from `qa_runs`.
2. Clone the submitted public repo to `/tmp`.
3. Generate a repo digest from package metadata, routes, components, and README.
4. Run TinyFish against the target URL for five AI-guided QA iterations.
5. Store findings, artifacts, raw payloads, and the final report in Supabase.
