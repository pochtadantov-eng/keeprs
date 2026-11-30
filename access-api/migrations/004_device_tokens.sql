alter table users
  add column if not exists token_hash text;

create index if not exists users_token_hash_idx on users (token_hash)
  where token_hash is not null;
