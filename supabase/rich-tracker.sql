-- Rich's Subcontract Tracker page: snapshots copied from subcontract-china.com (rtUpload); every signed-in user reads the latest (rtGet).
-- Run once in the Supabase SQL editor (project clumhidxgzfkwzwrtngi). Safe to re-run.
create table if not exists rich_snapshots (
  id          uuid primary key default gen_random_uuid(),
  data        jsonb not null,           -- {pos, containers, parts, pinc, ...} as cleaned by backend/Rich.js
  counts      jsonb,                    -- {openPos, containers, onTheWay, activeParts, noAnswer, ...}
  data_at     text not null default '', -- when Rich's workbook data was last updated
  uploaded_by text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists rich_snapshots_created_idx on rich_snapshots (created_at desc);
alter table rich_snapshots enable row level security;
grant all on rich_snapshots to service_role;
