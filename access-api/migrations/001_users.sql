create table if not exists users (
  id text primary key,
  status text not null default 'pending' check (status in ('pending', 'allowed', 'blocked')),
  name text not null default '',
  platform text not null default '',
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  hits integer not null default 1
);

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

insert into settings (key, value) values ('mode', 'open')
on conflict (key) do nothing;
