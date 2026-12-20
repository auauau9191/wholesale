-- Staff rehearsal only. No effect on the member app, warehouse or checkout.
-- A cleared plan retains only the version marker for concurrent edits.
create table expansion.plans (
  owner uuid not null references field.staff,
  spec text not null references expansion.listings,
  document jsonb check(document is null or jsonb_typeof(document)='object'),
  version integer not null default 1 check(version>0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key(owner,spec)
);
create index plan_index on expansion.plans(owner,updated_at desc,spec) where document is not null;

-- A separate assignment is required even for field reviewers.
create table expansion.managers (
  staff uuid primary key references field.staff
);
create table expansion.recommendations (
  id uuid primary key,
  spec text not null references expansion.listings,
  author uuid not null references field.staff,
  version integer not null check(version>0),
  proposal jsonb not null check(jsonb_typeof(proposal)='object'),
  stamp text not null check(length(stamp)=64),
  snapshot jsonb not null check(jsonb_typeof(snapshot)='array'),
  created_at timestamptz not null default clock_timestamp(),
  unique(spec,version),
  unique(id,author)
);
create table expansion.assessments (
  id uuid primary key,
  recommendation uuid unique not null,
  author uuid not null,
  manager uuid not null references field.staff,
  outcome text not null check(outcome in ('approve','return')),
  reason text not null check(length(btrim(reason)) between 2 and 240),
  recorded_at timestamptz not null default clock_timestamp(),
  check(manager<>author),
  foreign key(recommendation,author) references expansion.recommendations(id,author)
);
revoke all on expansion.plans, expansion.managers, expansion.recommendations, expansion.assessments from public;
grant select on expansion.plans, expansion.managers, expansion.recommendations, expansion.assessments to lotwise_expansion_access;
grant insert on expansion.plans, expansion.recommendations, expansion.assessments to lotwise_expansion_access;
grant update(document,version,updated_at) on expansion.plans to lotwise_expansion_access;
do $$
declare tab text;
begin
  foreach tab in array array['plans','managers','recommendations','assessments'] loop
    execute format('alter table expansion.%I enable row level security',tab);
    execute format('create policy worker on expansion.%I to lotwise_expansion_access using(true) with check(true)',tab);
  end loop;
end $$;
