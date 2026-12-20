-- Internal decimal identifiers for Code 128 C. They carry no buyer data.
-- Keep retired codes permanently reserved. One active label per physical
-- reference, independently of human-readable tags or batch codes.
create function warehouse.label_code(n bigint) returns text
language sql immutable strict parallel safe set search_path = pg_catalog as $$
  with body as (select '96' || lpad(n::text,13,'0') as digits)
  select digits || ((10 - sum(substr(digits,i,1)::int *
    (case when i%2=1 then 3 else 1 end))%10)%10)::text
  from body cross join generate_series(1,15) i group by digits
$$;

alter table warehouse.units add unique(batch,tag);
create table warehouse.labels (
  serial bigint generated always as identity (maxvalue 9999999999999) primary key,
  barcode text generated always as (warehouse.label_code(serial)) stored unique,
  batch text not null references warehouse.batches(code),
  tag text,
  issued_at timestamptz not null default clock_timestamp(),
  retired_at timestamptz,
  foreign key(batch,tag) references warehouse.units(batch,tag)
);
create unique index one_batch_label on warehouse.labels(batch) where tag is null and retired_at is null;
create unique index one_unit_label on warehouse.labels(tag) where tag is not null and retired_at is null;
create index on warehouse.labels(batch,tag);
alter table warehouse.labels enable row level security;
create policy service_access on warehouse.labels to lotwise_warehouse_access using(true) with check(true);
revoke all on warehouse.labels from public;
grant select,insert(batch,tag),update(retired_at) on warehouse.labels to lotwise_warehouse_access;

create function warehouse.issue_label() returns trigger language plpgsql
set search_path = pg_catalog as $$
begin
  if tg_table_name='batches' then
    insert into warehouse.labels(batch) values (new.code);
  else
    insert into warehouse.labels(batch,tag) values(new.batch,new.tag);
  end if;
  return new;
end
$$;
create trigger batch_label after insert on warehouse.batches
  for each row execute function warehouse.issue_label();
create trigger unit_label after insert on warehouse.units
  for each row execute function warehouse.issue_label();

-- Cover existing warehouse receipts without changing either legacy dataset.
insert into warehouse.labels(batch) select code from warehouse.batches order by code;
insert into warehouse.labels(batch,tag) select batch,tag from warehouse.units order by tag;
