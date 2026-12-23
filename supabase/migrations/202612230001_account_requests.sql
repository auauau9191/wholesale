-- Apply as the application database owner. No browser role can read or change a request.
begin;
create schema if not exists lotwise_service;
revoke all on schema lotwise_service from public;
create table if not exists lotwise_service.request (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  topic text not null check (topic in ('deletion','support','correction')),
  body text not null default '' check (char_length(body)<=1000),
  opened_at timestamptz not null default now(),
  state text not null default 'open' check (state in ('open','review','withdrawn','answered')),
  reviewed_by text,
  reply text check (char_length(reply) between 1 and 1000),
  changed_at timestamptz not null default now(),
  check ((state='answered')=(reply is not null)),
  check (topic<>'deletion' or (body='' and state<>'answered')),
  check (state not in ('answered','review') or (reviewed_by is not null and reviewed_by<>owner_id))
);
create unique index if not exists one_active_request on lotwise_service.request(owner_id, topic)
  where state in ('open','review');
create index if not exists requests_by_owner on lotwise_service.request(owner_id,opened_at desc);
create index if not exists requests_by_state on lotwise_service.request(state,opened_at);
alter table lotwise_service.request enable row level security;
revoke all on lotwise_service.request from public;
commit;
