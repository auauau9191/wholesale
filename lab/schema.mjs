// Compile into a new group of private schemas on the rehearsal project only.
// Only reviewed DDL and synthetic fixtures are inputs. No legacy seeds.
import { readFileSync as read, readdirSync } from "node:fs";
import { seed } from "../scripts/qa/expansion-fixtures.mjs";
import { fixture, domestic } from "../scripts/qa/pilot-fixtures.mjs";
const file = name => read(name, "utf8");
const emit = s => console.log(s);
const scoped = s => s.replace(/\b(field|warehouse|pilot|expansion|handoff)\b/g,"lab_$1")
  .replace(/\blotwise_(field|warehouse|pilot|expansion|handoff)_/g,"lotwise_lab_$1_");
emit(`do $$ begin
 if to_regclass('field.media_budget') is null or to_regclass('public.users') is not null or
 not exists (select from pg_roles where rolname='lotwise_field_worker') then
 raise exception 'Requires a dedicated Field rehearsal database'; end if;
end $$;
create schema lab;
create schema lab_shop;
revoke all on schema lab,lab_shop from public,anon,authenticated;
grant usage on schema lab,lab_shop to lotwise_field_worker;`);
for(const dir of ["field/supabase/migrations","warehouse/migrations","pilot/migrations","expansion/migrations"]){
 for(const name of readdirSync(dir).sort()){
  if(!name.endsWith(".sql") || name.includes("provision_")) continue;
  let ddl = scoped(file(dir+"/"+name));
  // Reserve against the original shared budget, even on simultaneous uploads.
  if(name.includes("rehearsal_storage")){
   ddl = ddl.slice(ddl.indexOf("create table lab_field.parts"))
     .replace(/.*lab_field.media_budget.*\n/g,"")
     .replace(/create function lab_field.reserve_file_bytes[\s\S]*?create trigger reserve_media/,"create trigger reserve_media")
     .replace("execute function lab_field.reserve_file_bytes()","execute function field.reserve_file_bytes()");
   ddl += "\ncreate view lab_field.media_budget with(security_invoker=true) as select * from field.media_budget; grant select on lab_field.media_budget to lotwise_lab_field_access;";
  }
  emit(ddl);
 }
}
emit(scoped(file("handoff/rehearsal.sql")));
emit(file("supabase/schema.sql").replace("create extension if not exists pgcrypto;","").replaceAll("public.","lab_shop."));
emit(file("supabase/migrations/202612230001_account_requests.sql").replaceAll("lotwise_service","lab_shop").replace(/^(begin|commit);/gm,""));
emit(`grant lotwise_lab_field_access, lotwise_lab_pilot_access, lotwise_lab_warehouse_access,
lotwise_lab_expansion_access, lotwise_lab_handoff_reader, lotwise_lab_handoff_review to lotwise_field_worker;
revoke all on all tables in schema lab_shop from public,anon,authenticated;
grant select,insert,update,delete on all tables in schema lab_shop to lotwise_field_worker;
do $$ declare n text; begin
for n in select tablename from pg_tables where schemaname='lab_shop' loop
 execute format('create policy rehearsal on lab_shop.%I to lotwise_field_worker using(true) with check(true)',n);
end loop; end $$;
create table lab.people (name text primary key, pass_hash text unique, expires timestamptz not null default now()+interval '60 days');
create table lab.sessions (digest text primary key, person text references lab.people, expires timestamptz not null);
create table lab.seats(person text references lab.people, mode text, actor uuid unique references lab_field.staff, primary key(person,mode));
alter table lab.people enable row level security;
alter table lab.sessions enable row level security;
alter table lab.seats enable row level security;
create policy reader on lab.people for select to lotwise_field_worker using(true);
create policy reader on lab.seats for select to lotwise_field_worker using(true);
create policy sessions on lab.sessions to lotwise_field_worker using(true) with check(true);
revoke all on all tables in schema lab from public,anon,authenticated;
grant select on lab.people, lab.sessions, lab.seats to lotwise_field_worker;
grant insert,delete on lab.sessions to lotwise_field_worker;
insert into lab.people(name) values ('ALI'),('YUSUF'),('CHECK');
insert into lab_field.staff (id,code,role,active) values(gen_random_uuid(),'LIN','operator',false),(gen_random_uuid(),'REVIEW','reviewer',false);`);
await seed({query: async (sql,params)=>{
 if(["begin","commit","rollback"].includes(sql)||sql.includes('insert into expansion.access'))return;
 if(params) sql=sql.replace("$1::text[]","array["+params[0].map(x=>"'"+x.replaceAll("'","''")+"'").join(",")+"]::text[]");
 emit(scoped(sql).replace("'TEST-'||spec","'https://example.test/lab/'||spec||'.pdf'").replaceAll("interval '1 day'","interval '7 days'")+";");
}}, {});
emit(file("lab/fixtures.sql"));
for(const [prefix, isAU, high] of [["CN",false,false],["AU",true,false],["QC",false,false],["RATE",false,true]]){
 const data=isAU?domestic('AU-L-003'):fixture();
 if(high) data.terms.charges.freight.cents=36000;
 const terms=JSON.stringify(data.terms,(key,v)=>key==='validUntil'?'2099-01-01T00:00:00Z':key==='updated'?'2026-12-01T00:00:00Z':v);
 emit(`insert into lab_pilot.offers(ref,version,buyer,spec,tag,batch,quantity,written_ref,terms,issued_at,expires_at)
 select '${prefix}-'||name,1,name,'L-003','SAMPLE-'||name,${isAU?"'AU-L-003'":"null"},${data.quantity},'TEST-TERMS','${terms}',now(),now()+interval '60 days' from lab.people;`);
}
emit(file("lab/simulation.sql"));
emit(file("lab/harden.sql"));
emit(file("lab/demo.sql"));
