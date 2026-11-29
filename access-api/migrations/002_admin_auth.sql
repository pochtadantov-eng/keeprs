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
