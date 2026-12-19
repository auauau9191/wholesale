-- Only for an empty, dedicated rehearsal project. Never expose this schema via PostgREST.
create schema field;
revoke all on schema field from public;

create table field.staff (
  id uuid primary key, -- Supabase Auth UID. User-editable metadata is never used.
  code text not null unique check (code ~ '^[A-Z0-9-]{2,32}$'),
  role text not null check (role in ('operator','reviewer')),
  active boolean not null default true
);

create table field.visits (
  id uuid primary key,
  owner uuid not null references field.staff,
  partner uuid references field.staff,
  version integer not null default 0,
  status text not null default 'draft' check (status in ('draft','submitted','returned','accepted')),
  body jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  check (partner is distinct from owner)
);
create index on field.visits (owner, updated_at desc);
create index on field.visits (partner, updated_at desc);
create index on field.visits (status, updated_at desc);

-- Every mutation, including each review, keeps its original snapshot.
create table field.events (
  visit uuid not null references field.visits,
  version integer not null,
  request_id uuid not null unique,
  actor uuid not null references field.staff,
  action text not null,
  note text not null,
  snapshot jsonb not null,
  recorded_at timestamptz not null default now(),
  primary key (visit, version)
);
create index on field.events(actor);
create table field.units (
  unit uuid primary key,
  product uuid not null unique,
  visit uuid not null references field.visits,
  unique(unit,product,visit)
);
create index on field.units(visit);
create table field.tags (
  tag text primary key,
  visit uuid not null references field.visits,
  product uuid not null,
  unit uuid not null,
  foreign key (unit,product,visit) references field.units(unit,product,visit)
);
create index on field.tags(visit);
create index on field.tags(unit);
create index on field.tags(product);

-- Bytes stay in private R2. Parts are acknowledged only after storage succeeds.
create table field.files (
  id uuid primary key,
  owner uuid not null references field.staff,
  visit uuid references field.visits,
  bytes bigint not null check (bytes > 0),
  digest text not null check (digest ~ '^[a-f0-9]{64}$'),
  hashes text[] not null default '{}',
  created_at timestamptz not null default now()
);
create index on field.files (owner, created_at);
create index on field.files (visit);
revoke all on all tables in schema field from public;
alter table field.staff enable row level security;
alter table field.visits enable row level security;
alter table field.units enable row level security;
alter table field.tags enable row level security;
alter table field.files enable row level security;
alter table field.events enable row level security;
-- The Worker uses a dedicated login with this role. No grants to browser roles.
create role lotwise_field_access nologin;
grant usage on schema field to lotwise_field_access;
grant select on field.staff to lotwise_field_access;
grant select,insert,update on field.visits,field.files to lotwise_field_access;
grant select,insert on field.units,field.tags,field.events to lotwise_field_access;
create policy staff_lookup on field.staff for select to lotwise_field_access using (true);
create policy visit_service on field.visits to lotwise_field_access using (true) with check (true);
create policy upload_service on field.files to lotwise_field_access using (true) with check (true);
create policy unit_service on field.units to lotwise_field_access using (true) with check (true);
create policy label_service on field.tags to lotwise_field_access using (true) with check (true);
create policy audit_service on field.events to lotwise_field_access using (true) with check (true);
