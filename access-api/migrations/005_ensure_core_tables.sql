-- Repair DBs where earlier migrations were marked applied without all tables.
create table if not exists users (
  id text primary key,
  status text not null default 'pending' check (status in ('pending', 'allowed', 'blocked')),
  name text not null default '',
  platform text not null default '',
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  hits integer not null default 1
);

alter table users add column if not exists token_hash text;

create table if not exists settings (
  key text primary key,
  value text not null
);

create table if not exists rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  hits integer not null default 0,
  blocked_until timestamptz
);

create table if not exists admin_credentials (
  id text primary key,
  user_id text not null unique,
  credential_id text not null unique,
  public_key text not null,
  counter bigint not null default 0,
  transports text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists auth_challenges (
  key text primary key,
  kind text not null,
  challenge text not null,
  user_id text not null,
  created_at timestamptz not null default now()
);

create table if not exists admin_sessions (
  id text primary key,
  user_id text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table if not exists invite_keys (
  id text primary key,
  code text not null unique,
  label text not null default '',
  max_uses integer check (max_uses is null or max_uses > 0),
  uses integer not null default 0 check (uses >= 0),
  expires_at timestamptz,
  revoked boolean not null default false,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create table if not exists invite_redemptions (
  id text primary key,
  invite_id text not null references invite_keys (id) on delete cascade,
  user_id text not null,
  redeemed_at timestamptz not null default now()
);

insert into settings (key, value) values ('mode', 'open')
on conflict (key) do nothing;
