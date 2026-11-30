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

create index if not exists invite_redemptions_invite_id_idx on invite_redemptions (invite_id);
create index if not exists invite_redemptions_user_id_idx on invite_redemptions (user_id);
