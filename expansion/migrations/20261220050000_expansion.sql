-- Optional isolated staff rehearsal. Install after the field and warehouse schemas.
create schema expansion;
revoke all on schema expansion from public;
create role lotwise_expansion_access nologin;
grant usage on schema expansion to lotwise_expansion_access;

-- Trusted selection, kept separate from the catalogue editor. One selected
-- signed variant per supplier model. A new revision requires a fresh selection.
create table expansion.partners (
  supplier bigint primary key references field.suppliers(supplier_number),
  display_name text not null check(length(btrim(display_name)) between 1 and 120),
  active boolean not null default false
);
create table expansion.listings (
  spec text primary key references warehouse.specs,
  supplier bigint not null references expansion.partners,
  model_key text not null check(length(btrim(model_key))>0),
  direct boolean not null default false,
  request_sample boolean not null default false,
  approved_at timestamptz not null,
  retired_at timestamptz
);
create unique index active_selection on expansion.listings(supplier,model_key) where retired_at is null;
create table expansion.access (
  staff uuid primary key references field.staff,
  role text not null check(role in ('buyer','supplier','review')),
  supplier bigint references expansion.partners,
  check((role='supplier')=(supplier is not null))
);

-- Never serve a field draft, superseded specification, unlinked visit or
-- unselected variant. The accepted product determines category membership.
create view expansion.catalogue with (security_invoker=true) as
select l.spec,l.supplier,l.direct,l.request_sample,a.name,a.product_code,a.model,a.variant,a.revision,
       btrim(p->>'category') as category,b.display_name,u.product_number
from expansion.listings l
join expansion.partners b on b.supplier=l.supplier and b.active
join warehouse.approved_specs a on a.ref=l.spec
join field.units u on u.product=a.product
join field.supplier_visits v on v.visit=u.visit and v.supplier_number=l.supplier
join field.events e on e.visit=v.visit and e.version=v.accepted_version and e.action='accept'
cross join lateral jsonb_array_elements(e.snapshot->'products') p
where p->>'id'=a.product::text and nullif(btrim(p->>'category'),'') is not null
  and nullif(btrim(a.name),'') is not null and upper(btrim(normalize(a.model,NFKC)))=l.model_key
  and l.retired_at is null and l.approved_at<=statement_timestamp();

-- Immutable proposal/decision pairs. Copy is a separate display layer.
-- Specifications, legal identities, prices and inventory are never edited here.
create table expansion.proposals (
  id uuid primary key,
  author uuid not null references field.staff,
  supplier bigint not null references expansion.partners,
  spec text references expansion.listings,
  kind text not null check(kind in ('profile','description','material')),
  body text not null check(length(btrim(body)) between 2 and 600),
  base integer not null check(base>=0),
  created_at timestamptz not null default clock_timestamp(),
  check((kind='profile')=(spec is null))
);
create index submissions on expansion.proposals(supplier,kind,spec,created_at desc);
create table expansion.decisions (
  id uuid primary key,
  proposal uuid unique not null references expansion.proposals,
  reviewer uuid not null references field.staff,
  outcome text not null check(outcome in ('approve','return','refer')),
  reason text not null check(length(btrim(reason)) between 2 and 240),
  recorded_at timestamptz not null default clock_timestamp()
);
create view expansion.copy with (security_invoker=true) as
select distinct on (p.supplier,p.kind,p.spec) p.supplier,p.kind,p.spec,p.body,p.base+1 as version
from expansion.proposals p join expansion.decisions d on d.proposal=p.id
where d.outcome='approve' and p.kind in ('description','profile') and d.reviewer<>p.author
order by p.supplier,p.kind,p.spec,p.base desc;

-- Private, per-identity shortlist. Removing a note clears its text, retaining
-- only the version marker needed to reject stale writes.
create table expansion.shortlist (
  owner uuid not null references field.staff,
  spec text not null references expansion.listings,
  saved boolean not null,
  note text not null check(length(note)<=600 and (saved or note='')),
  version int not null default 1 check(version>0),
  primary key(owner,spec)
);

-- Source use is opt-in per purpose and date. The Worker has no import rights.
create table expansion.sources (
  id text primary key,
  label text not null check(length(btrim(label))>0),
  purpose text not null check(purpose in ('price','trend')),
  rights_ref text not null check(length(btrim(rights_ref))>0),
  valid_from timestamptz not null,
  valid_until timestamptz not null check(valid_until>valid_from),
  revoked_at timestamptz
);
create table expansion.observations (
  id text primary key,
  source text not null references expansion.sources,
  spec text not null references expansion.listings,
  market text not null,
  basis text not null,
  observed_at timestamptz not null,
  valid_until timestamptz not null check(valid_until>observed_at),
  price_cents int check(price_cents>0),
  previous_week int check(previous_week>=0),
  current_week int check(current_week>=0),
  check((price_cents is not null and previous_week is null and current_week is null)
    or (price_cents is null and previous_week is not null and current_week is not null))
);
create index observations_for_listing on expansion.observations(spec,source,observed_at desc);

-- Independent stock requests. An order may satisfy at most one request.
create table expansion.demand (
  id text primary key,
  buyer text not null,
  spec text not null references expansion.listings,
  requested_at timestamptz not null,
  order_ref text unique references warehouse.orders
);
create index demand_for_listing on expansion.demand(spec,buyer);

revoke all on all tables in schema expansion from public;
grant select on all tables in schema expansion to lotwise_expansion_access;
grant insert on expansion.proposals,expansion.decisions,expansion.shortlist to lotwise_expansion_access;
grant update(saved,note,version) on expansion.shortlist to lotwise_expansion_access;
do $$
declare tab text;
begin
  foreach tab in array array['access','partners','listings','proposals','decisions','shortlist','sources','observations','demand'] loop
    execute format('alter table expansion.%I enable row level security',tab);
    execute format('create policy worker on expansion.%I to lotwise_expansion_access using(true) with check(true)',tab);
  end loop;
end $$;
