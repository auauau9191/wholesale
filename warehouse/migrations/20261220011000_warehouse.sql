-- Optional staging extension, applied only after the field migrations.
-- No automatic grants to the field login. No imports of legacy stock or credit.
create schema warehouse;
revoke all on schema warehouse from public;
create role lotwise_warehouse_access nologin;
grant usage on schema warehouse to lotwise_warehouse_access;

create table warehouse.access (
  staff uuid primary key references field.staff,
  hub text not null check (hub in ('BNE','SYD','ALL'))
);

-- Trusted sign-off input, never written by the warehouse UI. One reference
-- pins the exact inspected variant, revision and accepted field product.
create table warehouse.specs (
  ref text primary key check (ref ~ '^[A-Z0-9-]{1,48}$'),
  product uuid not null references field.units(product),
  variant text not null check (length(btrim(variant))>0),
  revision text not null check (length(btrim(revision))>0),
  signed_on date,
  document_ref text,
  status text not null check(status in ('draft','signed','superseded')),
  unique(product,variant,revision),
  check (status <> 'signed' or (signed_on is not null and nullif(btrim(document_ref),'') is not null))
);
create view warehouse.approved_specs with (security_invoker=true) as
  select s.ref, s.product, s.variant, s.revision, s.signed_on, s.document_ref,
    'P-'||u.product_number as product_code, 'S-'||l.supplier_number as supplier_code,
    p->>'name' as name, p->>'model' as model
  from warehouse.specs s join field.units u on u.product=s.product
  join field.supplier_visits l on l.visit=u.visit
  join field.events e on e.visit=l.visit and e.version=l.accepted_version and e.action='accept'
  cross join lateral jsonb_array_elements(e.snapshot->'products') p
  where p->>'id'=s.product::text and s.status='signed' and s.signed_on<=current_date;

create table warehouse.batches (
  code text primary key check(code ~ '^[A-Z0-9-]{2,32}$'),
  hub text not null check(hub in ('BNE','SYD')),
  spec text not null references warehouse.specs,
  shipment text not null,
  origin text not null,
  master integer not null check(master in (0,1)),
  samples integer not null check(samples between 0 and 500),
  ready integer not null check(ready between 0 and 1000000),
  costs jsonb not null,
  stage text not null default 'transit' check(stage in ('transit','qc','passed','blocked')),
  arrived_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  check(master+samples+ready>0),
  check((stage='transit')=(arrived_at is null)),
  unique(code,spec)
);
create index on warehouse.batches (hub,spec);
create index on warehouse.batches (spec);

-- A right is pre-authorised by membership, not created by a stock action.
create table warehouse.rights (
  ref text primary key,
  buyer text not null,
  cycle text not null,
  state text not null check(state in ('QLD','NT','NSW','ACT','VIC','TAS','SA','WA')),
  spec text not null references warehouse.specs,
  valid_until timestamptz not null,
  unique (buyer,cycle),
  unique(ref,spec)
);
create table warehouse.units (
  tag text primary key,
  batch text not null,
  spec text not null,
  kind text not null check(kind in ('master','sample')),
  right_ref text unique,
  dispatched_at timestamptz,
  foreign key(batch,spec) references warehouse.batches(code,spec),
  foreign key(right_ref,spec) references warehouse.rights(ref,spec),
  check(kind='sample' or (right_ref is null and dispatched_at is null)),
  check(dispatched_at is null or right_ref is not null)
);
create unique index single_sealed_master on warehouse.units(spec) where kind='master';
create index on warehouse.units(batch);
create index on warehouse.units(spec) where right_ref is null and kind='sample';

create table warehouse.orders (
  ref text primary key,
  batch text not null references warehouse.batches,
  buyer text not null,
  qty integer not null check(qty>0),
  amount bigint not null check(amount>0),
  expires_at timestamptz not null,
  state text not null default 'held' check(state in
    ('held','cancelled','confirmed','shipped','return_qc','restocked','quarantined','reconcile')),
  unique(ref,buyer,amount)
);
create index on warehouse.orders(batch,state);
-- Only the trusted payment adapter can supply a verified receipt. No API for
-- marking a payment received or granting a right exists in the rehearsal app.
create table warehouse.receipts (
  event_ref text primary key,
  order_ref text not null unique,
  buyer text not null,
  amount bigint not null,
  verified_at timestamptz not null,
  foreign key(order_ref,buyer,amount) references warehouse.orders(ref,buyer,amount)
);
create table warehouse.events (
  request_id uuid primary key,
  actor uuid not null references field.staff,
  batch text not null references warehouse.batches,
  command jsonb not null,
  result jsonb not null,
  recorded_at timestamptz not null default clock_timestamp()
);
create index on warehouse.events(batch,recorded_at);
create index on warehouse.events(actor);

-- Derive availability from the order lifecycle. A hold simply stops counting
-- at expiry, so cleanup and retry can never credit the same stock twice.
create view warehouse.positions with (security_invoker=true) as
  select b.*, a.ref is not null as eligible,
    case when b.stage='passed' and a.ref is not null
      then b.ready - q.held - q.committed else 0 end as available,
    q.held,q.committed,
    (select count(*)::int from warehouse.units u where u.batch=b.code and u.kind='sample'
       and u.right_ref is null and a.ref is not null and b.stage='passed') as free,
    (select count(*)::int from warehouse.units u where u.batch=b.code and u.kind='master') as sealed
  from warehouse.batches b left join warehouse.approved_specs a on a.ref=b.spec
  cross join lateral (select
    coalesce(sum(qty) filter(where state='held' and expires_at>statement_timestamp()),0)::int as held,
    coalesce(sum(qty) filter(where state in ('confirmed','shipped','return_qc','quarantined')),0)::int as committed
    from warehouse.orders o where o.batch=b.code) q;

revoke all on all tables in schema warehouse from public;
grant select on all tables in schema warehouse to lotwise_warehouse_access;
grant insert on warehouse.batches,warehouse.units,warehouse.orders,warehouse.events to lotwise_warehouse_access;
grant update(stage,arrived_at,costs) on warehouse.batches to lotwise_warehouse_access;
grant update(right_ref,dispatched_at) on warehouse.units to lotwise_warehouse_access;
grant update(state) on warehouse.orders to lotwise_warehouse_access;
do $$
declare t text;
begin
  foreach t in array array['access','specs','batches','rights','units','orders','receipts','events'] loop
    execute format('alter table warehouse.%I enable row level security',t);
    execute format('create policy service_access on warehouse.%I to lotwise_warehouse_access using (true) with check (true)',t);
  end loop;
end $$;
