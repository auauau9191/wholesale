-- Optional, isolated order rehearsal. Apply after field + warehouse.
-- No gateway connections or grants to existing logins.
create schema pilot;
revoke all on schema pilot from public;
create role lotwise_pilot_access nologin;
grant usage on schema pilot to lotwise_pilot_access;

create table pilot.access (
  staff uuid primary key references field.staff,
  role text not null check (role in ('buyer','ops','review','finance')),
  buyer text,
  check ((role='buyer')=(buyer is not null))
);

-- Trusted inputs, deliberately read-only to the Worker. Test buyers are
-- simulated by staff identities. No live customers are enrolled.
create table pilot.businesses (
  buyer text primary key,
  evidence text not null check (length(btrim(evidence))>0),
  approved_at timestamptz not null,
  revoked_at timestamptz
);
create table pilot.approvals (
  buyer text not null references pilot.businesses,
  tag text not null references warehouse.units,
  decision_ref text not null unique,
  approved_at timestamptz not null,
  revoked_at timestamptz,
  primary key(buyer,tag)
);
create table pilot.offers (
  ref text not null check(ref ~ '^[A-Z0-9-]{2,24}$'),
  version int not null check(version>0),
  buyer text not null references pilot.businesses,
  spec text not null references warehouse.specs,
  tag text not null references warehouse.units,
  batch text references warehouse.batches,
  quantity integer not null check(quantity between 1 and 1000000),
  written_ref text,
  terms jsonb not null,
  issued_at timestamptz not null,
  expires_at timestamptz not null check(expires_at>issued_at),
  primary key(ref,version)
);
create table pilot.accepted (
  ref text primary key,
  version int not null,
  buyer text not null references pilot.businesses,
  snapshot jsonb not null,
  local_order text unique references warehouse.orders,
  accepted_by uuid not null references field.staff,
  accepted_at timestamptz not null default clock_timestamp(),
  foreign key(ref,version) references pilot.offers
);

-- Serialise later written versions with acceptance of the previous one.
create function pilot.check_version() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
  if tg_op <> 'INSERT' then
    raise exception 'Written offers are immutable. Issue a new version.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('pilot:'||new.ref,0));
  if exists(select 1 from pilot.accepted where ref=new.ref)
    or exists(select 1 from pilot.offers where ref=new.ref and (buyer<>new.buyer or version>=new.version)) then
    raise exception 'Start a new quotation or issue a later version';
  end if;
  return new;
end
$$;
create trigger check_version before insert or update or delete on pilot.offers for each row execute function pilot.check_version();

-- Fixtures stand in for a separately verified funds adapter. A document
-- number or a number typed by a staff member cannot act as payment.
create table pilot.proofs (
  id text primary key,
  ref text not null references pilot.accepted,
  kind text not null check(kind in ('deposit','balance','supplierDeposit','supplierBalance','refund','recovery')),
  party text not null,
  currency text not null,
  amount bigint not null check(amount>0),
  verified_at timestamptz not null
);
create index on pilot.proofs(ref);

-- An incoming provider record must not race an in-progress cancellation
-- or invoice decision on the same order.
create function pilot.lock_proof() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('pilot:'||new.ref,0));
  return new;
end
$$;
create trigger incoming_proof before insert on pilot.proofs for each row execute function pilot.lock_proof();
create table pilot.invoices (
  id text primary key,
  ref text not null references pilot.accepted,
  currency text not null,
  lines jsonb not null,
  verified_at timestamptz not null
);
create index on pilot.invoices(ref);

-- Every successful decision appends one entry. The accepted snapshot and
-- prior reports are never edited. Uniqueness also protects retries.
create table pilot.events (
  request_id uuid primary key,
  ref text not null,
  version int not null,
  seq int not null check(seq>0),
  actor uuid not null references field.staff,
  command jsonb not null,
  result jsonb not null,
  proof text unique references pilot.proofs,
  invoice text unique references pilot.invoices,
  recorded_at timestamptz not null default clock_timestamp(),
  unique(ref,version,seq),
  foreign key(ref,version) references pilot.offers
);
create index on pilot.events(actor);
create unique index single_report on pilot.events ((command->>'report')) where command ? 'report';

revoke all on all tables in schema pilot from public;
grant select on all tables in schema pilot to lotwise_pilot_access;
grant insert on pilot.events,pilot.accepted to lotwise_pilot_access;
do $$
declare tab text;
begin
  foreach tab in array array['access','businesses','approvals','offers','accepted','proofs','invoices','events'] loop
    execute format('alter table pilot.%I enable row level security',tab);
    execute format('create policy worker on pilot.%I to lotwise_pilot_access using(true) with check(true)',tab);
  end loop;
end $$;
