-- Login attempts per window. The key is a keyed hash, so no address is stored.
create table login_attempts (
  key          text primary key,
  window_start timestamptz not null default now(),
  attempts     integer not null default 1
);
