-- Separate from the application login. No hosted grants or credentials.
create role lotwise_pilot_import nologin;
create trigger incoming_invoice before insert on pilot.invoices for each row execute function pilot.lock_proof();
grant usage on schema pilot to lotwise_pilot_import;

-- The source records a hold, resolves a specific hold, or confirms that
-- an unmatched transfer was attributed to the wrong order. No write-offs.
create table pilot.notices (
  id text primary key check (id ~ '^[A-Z0-9-]{2,48}$'),
  ref text not null references pilot.accepted,
  kind text not null check (kind in ('dispute','release','misassigned')),
  target text,
  evidence text not null check (evidence ~ '^[A-Z0-9-]{2,48}$'),
  verified_at timestamptz not null,
  check ((kind='dispute')=(target is null)),
  unique(kind,target)
);
create index on pilot.notices(ref,verified_at);
revoke all on pilot.notices from public;
alter table pilot.notices enable row level security;
grant select on pilot.notices to lotwise_pilot_access;
create policy worker on pilot.notices for select to lotwise_pilot_access using(true);

-- Receipts for local orders continue to come from the warehouse.
create function pilot.check_notice() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('pilot:'||new.ref,0));
  if not exists (select 1 from pilot.accepted where ref=new.ref and local_order is null
                 and accepted_at<=new.verified_at) or new.verified_at>clock_timestamp() then
    raise exception 'Invalid order or notice time';
  end if;
  if new.kind='release' and not exists (select 1 from pilot.notices
      where id=new.target and ref=new.ref and kind='dispute' and verified_at<=new.verified_at) then
    raise exception 'An earlier dispute on this order is required';
  end if;
  if new.kind='misassigned' and (not exists(select 1 from pilot.proofs
      where id=new.target and ref=new.ref and verified_at<=new.verified_at)
      or exists(select 1 from pilot.events where proof=new.target)) then
    raise exception 'Only unmatched evidence on this order may be reassigned';
  end if;
  return new;
end
$$;
create trigger incoming_notice before insert on pilot.notices for each row execute function pilot.check_notice();

-- The independent importer can compare retries and check parent records.
-- It cannot read buyer snapshots, manage permissions or write decisions.
grant select(ref,local_order,accepted_at) on pilot.accepted to lotwise_pilot_import;
grant select(proof) on pilot.events to lotwise_pilot_import;
create policy importer on pilot.accepted for select to lotwise_pilot_import using(true);
create policy importer on pilot.events for select to lotwise_pilot_import using(true);
grant select,insert on pilot.proofs,pilot.invoices,pilot.notices to lotwise_pilot_import;
create policy importer on pilot.proofs to lotwise_pilot_import using(true)
  with check (exists(select 1 from pilot.accepted a where a.ref=proofs.ref and a.local_order is null));
create policy importer on pilot.invoices to lotwise_pilot_import using(true) with check(true);
create policy importer on pilot.notices to lotwise_pilot_import using(true) with check(true);
