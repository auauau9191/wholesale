-- Lab-only provider. Matching the receipt is still a separate finance action.
-- Use only frozen, validated amounts. No callback, payment key, email or HTTP call.
create function lab.simulate() returns trigger language plpgsql security definer set search_path='' as $$
declare a lab_pilot.accepted; q jsonb; action text; stage text; kind text; cents bigint; party text;
begin
 select * into strict a from lab_pilot.accepted where ref=new.ref;
 q:=a.snapshot->'quote'; action:=new.command->>'action';
 if action='accept' then
   insert into lab_shop."order"(order_no,user_email,product_id,supplier_code,spec_revision,quantity,colour,delivery_route,goods_aud,total_aud,deposit_aud,balance_aud,inspection_aud,commission_aud,timeline)
   values(a.ref,lower(a.buyer)||'-buyer@example.test',a.snapshot->>'spec',a.snapshot->>'supplier',a.snapshot->>'revision',
     (q->>'quantity')::int,a.snapshot->>'variant','via_BNE',(q->>'goods')::numeric/100,(q->>'payable')::numeric/100,
     (q->>'deposit')::numeric/100,(q->>'balance')::numeric/100,
     coalesce((select (l->>'cents')::numeric/100 from jsonb_array_elements(q->'lines') l where l->>'key'='inspection'),0),
     (q->>'commission')::numeric/100,'[]');
 end if;
 stage:=case action when 'accept' then case when a.local_order is null then 'deposit_pending' else 'balance_received' end
  when 'deposit' then 'deposit_received' when 'manufacture' then 'in_production' when 'correct' then 'inspection_booked'
  when 'inspect' then case when new.command->>'outcome'='pass' then 'inspection_passed' else 'inspection_failed' end
  when 'balance' then 'balance_received' when 'ship' then 'shipped' when 'deliver' then 'delivered' when 'cancel' then 'cancelled' end;
 if stage is not null then
  update lab_shop."order" set status=stage,updated_date=now(),inspection_attempts=inspection_attempts+(action='inspect')::int,
    timeline=timeline||jsonb_build_array(jsonb_build_object('at',clock_timestamp(),'status',stage))
    where order_no=a.ref and user_email=lower(a.buyer)||'-buyer@example.test';
 end if;
 if action='ship' then
    insert into lab_shop.container(container_no,kind,destination_hub,status,eta,etd,order_nos)
     values ('BOX-'||a.ref,'order_lcl','BNE','at_sea',current_date+14,current_date,jsonb_build_array(a.ref));
    update lab_shop."order" set container_no='BOX-'||a.ref where order_no=a.ref;
 elsif action='clear' then
    update lab_shop.container set status='cleared' where container_no='BOX-'||a.ref;
 elsif action='deliver' then
    insert into lab_pilot.invoices values('INV-'||a.ref,a.ref,'AUD',q->'lines',clock_timestamp());
 end if;
 if a.local_order is not null then return new; end if;
 foreach kind in array case action
   when 'accept' then array['deposit'] when 'deposit' then array['supplierDeposit']
   when 'inspect' then case when new.command->>'outcome'='pass' then array['balance'] else array[]::text[] end
   when 'balance' then array['supplierBalance'] when 'cancel' then array['refund','recovery'] else array[]::text[] end
 loop
   if kind in ('refund','recovery') then
     select sum((result->>'cents')::bigint) into cents from lab_pilot.events where ref=a.ref and
      command->>'action'=any(case kind when 'refund' then array['deposit','balance'] else array['supplierDeposit','supplierBalance'] end);
   else cents:=(q->>kind)::bigint; end if;
   party:=case when kind in ('supplierBalance','supplierDeposit','recovery') then a.snapshot->>'supplier' else a.buyer end;
   if cents>0 then insert into lab_pilot.proofs values('SIM-'||new.seq||'-'||upper(kind)||'-'||a.ref,a.ref,kind,party,'AUD',cents,clock_timestamp()); end if;
 end loop;
 return new;
end $$;
revoke all on function lab.simulate() from public;
create trigger simulated_evidence after insert on lab_pilot.events for each row when (new.command->>'action'<>'approveRate') execute function lab.simulate();
create function lab.receipt() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into lab_warehouse.receipts values('SIM-'||new.ref,new.ref,new.buyer,new.amount,clock_timestamp());
 return new;
end $$;
revoke all on function lab.receipt() from public;
create trigger simulated_receipt after insert on lab_warehouse.orders for each row when (new.state='held') execute function lab.receipt();
-- Start a practice specification for each new product after an independent acceptance.
create function lab.specs() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into lab_warehouse.specs select 'VISIT-'||product_number,product,'Blue','R1',current_date,'https://example.test/lab/mock-'||product_number||'.pdf','signed'
 from lab_field.units where visit=new.visit;
 return new;
end $$;
revoke all on function lab.specs() from public;
create trigger simulated_spec after insert on lab_field.supplier_visits for each row execute function lab.specs();
