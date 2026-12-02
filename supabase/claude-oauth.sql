-- Claude connector sign-in (OAuth 2.1, see backend/OAuth.js). Only SHA-256 hashes of codes and tokens are stored.
-- Run once (safe to run again).
create table if not exists oauth_clients (
  client_id     text primary key,
  client_name   text not null default '',
  redirect_uris jsonb not null default '[]'::jsonb,
  created_at    timestamptz not null default now()
);
create table if not exists oauth_codes (
  code_hash      text primary key,
  client_id      text not null,
  email          text not null,
  redirect_uri   text not null,
  code_challenge text not null,
  resource       text not null,
  scope          text not null default 'read',
  expires_at     timestamptz not null,
  used_at        timestamptz
);
create table if not exists oauth_tokens (
  token_hash text primary key,
  kind       text not null check (kind in ('access', 'refresh')),
  email      text not null,
  client_id  text not null,
  resource   text not null,
  scope      text not null default 'read',
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists oauth_tokens_email_idx on oauth_tokens (email);
alter table oauth_clients enable row level security;
alter table oauth_codes enable row level security;
alter table oauth_tokens enable row level security;
grant all on oauth_clients, oauth_codes, oauth_tokens to service_role;
