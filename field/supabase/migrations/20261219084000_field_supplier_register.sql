-- Additive. Existing visit, product and sample identifiers keep their meaning.
-- Old acceptances have no verified registration link. Never infer one from the name.
create table field.suppliers (
  supplier_number bigint generated always as identity primary key,
  registration_key text not null unique check (length(registration_key) between 1 and 100),
  legal_key text not null unique check (length(legal_key) between 1 and 240),
  created_at timestamptz not null default now()
);
create table field.supplier_visits (
  visit uuid primary key references field.visits(id),
  supplier_number bigint not null references field.suppliers(supplier_number),
  accepted_version integer not null,
  foreign key (visit, accepted_version) references field.events(visit,version)
);
create index supplier_visit_lookup on field.supplier_visits(supplier_number);
alter table field.suppliers enable row level security;
alter table field.supplier_visits enable row level security;
revoke all on field.suppliers,field.supplier_visits from public;
grant select,insert on field.suppliers,field.supplier_visits to lotwise_field_access;
create policy supplier_service on field.suppliers to lotwise_field_access using (true) with check (true);
create policy supplier_links on field.supplier_visits to lotwise_field_access using (true) with check (true);
