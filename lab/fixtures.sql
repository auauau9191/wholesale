-- Assign independent personas to each tester. No grant reaches a real staff ID.
do $$ declare n text; m text; u uuid;
begin
 for n in select name from lab.people loop
  foreach m in array array['buyer','ops','review','finance'] loop
   u:=gen_random_uuid();
   insert into lab_field.staff(id,code,role) values(u,case when m='ops' then n else n||'-'||upper(m) end,
     case when m='review' then 'reviewer' else 'operator' end);
   insert into lab.seats values(n,m,u);
   insert into lab_pilot.access values(u,m,case when m='buyer' then n end);
   if m='ops' then
    insert into lab_warehouse.access values(u,'ALL');
    insert into lab_expansion.access values(u,'supplier',(select supplier from network where vendor=1));
   elsif m='review' then
    insert into lab_expansion.access values(u,'review',null);
    insert into lab_expansion.managers values(u);
    insert into lab_handoff.publishers values(u);
   elsif m='buyer' then
    insert into lab_expansion.access values(u,'buyer',null);
   end if;
   if m in ('review','buyer') then
    insert into lab_shop.users(id,email,full_name,role,membership_active,hub_code)
     values(u::text,lower(n)||'-'||m||'@example.test',initcap(n)||' · '||m,
      case when m='review' then 'admin' else 'user' end,true,case when m='review' then 'ALL' end);
   end if;
  end loop;
 end loop;
end $$;
insert into lab_shop.member_profile(user_email,business_name,plan,paid_until,status,payment_status,state,suburb,postcode,street,phone,abn_valid)
 select email,full_name||' test business','annual',(current_date+60)::text,'active','settled','QLD','Brisbane','4000','1 Test Street','0000000000',true from lab_shop.users;
insert into lab_shop.app_settings(is_demo) values(false);
insert into lab_shop.hub(hub_code,name,city,state,serves_states,fallback_rank,is_active)
 values('BNE','Brisbane','Brisbane','QLD','["QLD","NT"]',2,true),('SYD','Sydney','Sydney','NSW','["NSW","ACT","VIC","SA","TAS","WA"]',1,true);
insert into lab_shop.category(code,name,is_live,sort_order)
 select 'C-'||((min(i)-1)/9+1),category,true,min(i) from launch group by category;
insert into lab_shop.supplier(supplier_code,headline,supplier_type,pipeline_stage,verification_score,category_codes,visit_date,filmed_date,checks_passed)
 select 'S-'||supplier,'Test supplier '||vendor,'factory','live',90,jsonb_build_array('C-'||((vendor-1)/3+1)),current_date,current_date,'["Own quality control before packing"]' from network;
insert into lab_shop.product(product_id,name,supplier_code,category_code,moq,price_tiers,colours,status,current_spec_revision,lead_time_days,master_hub,incoterm_port,freight_aud_per_unit_estimate)
 select spec,category||' · '||spec,'S-'||supplier,'C-'||((i-1)/9+1),300,'[{"min_qty":300,"max_qty":999,"fob_usd":3},{"min_qty":1000,"max_qty":5000,"fob_usd":2.7}]',
 '[{"name":"Blue","hex":"#24487e"}]','live','R1',21,'BNE','Shanghai',0.28 from launch join network using(vendor);
insert into lab_shop.spec_revision(product_id,revision,status,signed_date,document_url,materials)
 select spec,'R1','signed',current_date,'https://example.test/lab/'||spec||'.pdf','Test material' from launch;
insert into lab_shop.sample_unit(unit_id,product_id,revision,colour,hub_code,is_master,status,qc_result,qc_checked_on)
 select spec||'-'||n,spec,'R1','Blue',case when n%2=0 then 'BNE' else 'SYD' end,n=0,'in_stock','match',current_date from launch cross join generate_series(0,4)n;
insert into lab_shop.credit_ledger(user_email,change,reason) select email,4,'join' from lab_shop.users where role='user';
insert into lab_shop.sample_request(request_no,user_email,product_id,unit_id,hub_code,status,delivered_on,decision_due,tracking_number,carrier)
 select 'REQ-'||name,lower(name)||'-buyer@example.test','L-003','SAMPLE-'||name,'BNE','delivered',current_date,current_date+14,'TEST-'||name,'Demo carrier' from lab.people;
insert into lab_shop."order"(order_no,user_email,product_id,supplier_code,spec_revision,quantity,colour,status,delivery_route,container_no,total_aud,deposit_aud,balance_aud,goods_aud,timeline)
 select 'TRACK-'||name,lower(name)||'-buyer@example.test','L-003','S-1','R1',1000,'Blue','shipped','via_BNE','BOX-'||name,4655,1396.5,3258.5,4185,
 jsonb_build_array(jsonb_build_object('status','shipped','at',now())) from lab.people;
insert into lab_shop.container(container_no,kind,destination_hub,status,eta,etd,order_nos)
 select 'BOX-'||name,'order_lcl','BNE','at_sea',current_date+14,current_date-1,jsonb_build_array('TRACK-'||name) from lab.people;
insert into lab_pilot.businesses select name,'TEST-'||name,now(),null from lab.people;
insert into lab_warehouse.rights select 'SENT-'||name,name,'T1','QLD','L-003',now()+interval '60 days' from lab.people;
insert into lab_warehouse.rights select 'FREE-'||name,name,'T2','QLD','L-00'||(3+row_number() over(order by name))::text,now()+interval '60 days' from lab.people;
update lab_warehouse.batches set samples=samples+3 where code='AU-L-003';
insert into lab_warehouse.units(tag,batch,spec,kind,right_ref,dispatched_at)
 select 'SAMPLE-'||name,'AU-L-003','L-003','sample','SENT-'||name,now() from lab.people;
insert into lab_pilot.approvals select name,'SAMPLE-'||name,'SIGN-'||name,now(),null from lab.people;
