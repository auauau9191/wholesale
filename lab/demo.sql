-- Every record here is fictional, including rows added by legacy staff forms.
create function lab.mark_demo() returns trigger language plpgsql set search_path='' as $$
begin new.is_demo:=true; return new; end $$;
revoke all on function lab.mark_demo() from public;
do $$ declare n text; begin
for n in select table_name from information_schema.columns where table_schema='lab_shop' and column_name='is_demo' loop
 execute format('update lab_shop.%I set is_demo=true where is_demo is distinct from true',n);
 execute format('create trigger test_marker before insert or update on lab_shop.%I for each row execute function lab.mark_demo()',n);
end loop; end $$;
update lab_warehouse.batches set costs='{"master":390,"sample":390,"ready":390,"freight":850,"duty":150,"gst":1200,"storage":200,"other":0,"wholesale":750}'::jsonb
 where shipment='TEST' and code like '%L-%' and not costs ? 'freight';
insert into lab_warehouse.labels(batch) select code from lab_warehouse.batches where shipment='TEST' on conflict do nothing;
insert into lab_warehouse.labels(batch,tag) select batch,tag from lab_warehouse.units on conflict do nothing;
