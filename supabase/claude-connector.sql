-- Claude connector: one personal link per app user, pasted once into claude.ai (Settings > Connectors).
-- Only a SHA-256 hash of the link's secret is stored. A new link replaces the old one; a revoked link stops at once.
-- Run once (safe to run again).
create table if not exists mcp_links (
  token_hash   text primary key,
  email        text not null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create index if not exists mcp_links_email_idx on mcp_links (email);
alter table mcp_links enable row level security;
grant all on mcp_links to service_role;
