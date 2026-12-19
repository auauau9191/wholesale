-- Keep read progress separate for each reviewer and submission version.
create table field.reads (
  file uuid not null references field.files,
  reviewer uuid not null references field.staff,
  version integer not null,
  next_part integer not null,
  primary key(file, reviewer, version)
);
create index on field.reads(reviewer);
alter table field.reads enable row level security;
revoke all on field.reads from public;
grant select,insert,update on field.reads to lotwise_field_access;
create policy read_progress on field.reads to lotwise_field_access using (true) with check (true);

-- Rehearsal numbers are independent of the live supplier and inventory codes.
alter table field.visits add column candidate_number bigint generated always as identity unique;
alter table field.units add column product_number bigint generated always as identity unique;
