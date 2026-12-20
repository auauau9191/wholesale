import { registerHooks } from "node:module";
import assert from "node:assert/strict";
import { catalogueRows, supplierRows } from "../../src/services/cataloguePages.js";

// Exercise the same JSON array membership and cursor implementation used in
// the member service. Roll back both fixture tables before the staff drill.
export async function memberPages(db) {
  const hooks = registerHooks({
    resolve(name, ctx, next) {
      if (name === "@/lib/backend/schema")
        return { shortCircuit: true, url: new URL("../../src/lib/backend/schema.js", import.meta.url).href };
      return next(name, ctx);
    },
  });
  let entityApi;
  try {
    ({ entityApi } = await import("../../src/lib/backend/db.server.js"));
  } finally {
    hooks.deregister();
  }
  await db.query("begin");
  try {
    await db.query(`
      create table public.supplier(id int primary key,category_codes jsonb,pipeline_stage text,verification_score int);
      insert into public.supplier select i,jsonb_build_array('C'||((i-1)/3+1)),'live',(120-i)/4 from generate_series(1,120)i;
      insert into public.supplier values(121,'["C40"]','draft',200);
      create table public.sample_unit(id int primary key,product_id text,created_date date);
      insert into public.sample_unit select i,'P1',current_date from generate_series(1,361)i;
      create table public.product(id int primary key,category_code text,status text,created_date date);
      insert into public.product select i,'C'||((i-1)/9+1),'live',current_date from generate_series(1,360)i;`);
    const units = await catalogueRows(
      entityApi(db, "SampleUnit"),
      { product_id: { $in: ["P1"] } },
      "-created_date",
    );
    assert.equal(units.length, 361);
    const suppliers = entityApi(db, "Supplier");
    const all = await supplierRows(suppliers);
    assert.equal(new Set(all.map((x) => x.id)).size, 120);
    const products = entityApi(db, "Product");
    assert.equal(
      new Set((await catalogueRows(products, { status: "live" }, "-created_date")).map((x) => x.id)).size,
      360,
    );
    for (let i = 1; i <= 40; i++) {
      const categoryCode = "C" + i;
      assert.equal((await supplierRows(suppliers, { categoryCode })).length, 3);
      assert.equal(
        (await catalogueRows(products, { category_code: categoryCode, status: "live" }, "-created_date"))
          .length,
        9,
      );
    }
    await db.query(`update public.supplier set category_codes='["C1","C40"]' where id=1`);
    assert.deepEqual(
      (await supplierRows(suppliers, { categoryCode: "C40" })).map((r) => r.id),
      [1, 118, 119, 120],
    );
    assert.deepEqual(
      (await supplierRows(suppliers, { categoryCode: "C40", limit: 2 })).map((r) => r.id),
      [1, 118],
    );
    console.log(
      "PASS member catalogue filters all 40 categories before paging, including cross-listed supplier and tied ranks",
    );
  } finally {
    await db.query("rollback");
  }
}

export async function seed(db, people) {
  const names = [
    "Milk jugs",
    "Serving trays",
    "Glass tumblers",
    "Tea infusers",
    "Coffee drippers",
    "Mixing bowls",
    "Storage jars",
    "Water bottles",
    "Food containers",
    "Cutlery",
    "Measuring cups",
    "Tea pots",
    "Cups and saucers",
    "Salad servers",
    "Glass carafes",
    "Cake stands",
    "Table linen",
    "Cotton towels",
    "Cushion covers",
    "Laundry baskets",
    "Hangers",
    "Drawer organisers",
    "Plant pots",
    "Gardening gloves",
    "Tool bags",
    "Pet bowls",
    "Pet carriers",
    "Desk trays",
    "Pen holders",
    "Notebooks",
    "Document sleeves",
    "Travel pouches",
    "Packing cubes",
    "Shopping bags",
    "Gift boxes",
    "Paper bags",
    "Bottle brushes",
    "Silicone spatulas",
    "Rolling pins",
    "Coffee filters",
  ];
  await db.query("begin");
  try {
    await db.query(
      `create temporary table launch on commit drop as
       select i,((i-1)/3+1) as vendor, gen_random_uuid() as product,
        'L-'||lpad(i::text,3,'0') as spec,($1::text[])[(i-1)/9+1] as category
       from generate_series(1,360) i`,
      [names],
    );
    await db.query(`insert into field.staff values(gen_random_uuid(),'TRAINING','operator',false);
       insert into field.suppliers(registration_key,legal_key)
       select 'TRAINING-'||i,'SYNTHETIC-'||i from generate_series(1,120)i;
       create temporary table network on commit drop as select vendor,gen_random_uuid() as visit,supplier_number as supplier,
         jsonb_build_object('company',jsonb_build_object('legal','Test company '||vendor),
           'date',current_date,'files','[]'::jsonb,'products',jsonb_agg(jsonb_build_object('id',product,
           'name',category||' · '||spec,'category',category,'model','MODEL-'||spec) order by i)) as body
       from launch join field.suppliers on registration_key='TRAINING-'||vendor group by vendor,supplier_number;
       insert into field.visits(id,owner,version,status,body)
         select visit,(select id from field.staff where code='TRAINING'),1,'accepted',body from network;
       insert into field.events(visit,version,request_id,actor,action,note,snapshot)
         select visit,1,gen_random_uuid(),(select id from field.staff where code='REVIEW'),'accept','Test register',body from network;
       insert into field.supplier_visits select visit,supplier,1 from network;
       insert into field.units(unit,product,visit) select gen_random_uuid(),product,visit from launch join network using(vendor) order by i;
       insert into warehouse.specs select spec,product,'Blue','R1',current_date,'TEST-'||spec,'signed' from launch;
       insert into expansion.partners select supplier,'Test supplier '||vendor,true from network;
       insert into expansion.listings(spec,supplier,model_key,direct,request_sample,approved_at)
          select spec,supplier,'MODEL-'||spec,true, i%2=1,now() from launch join network using(vendor);
       insert into warehouse.batches(code,hub,spec,shipment,origin,master,samples,ready,costs,stage,arrived_at)
          select 'AU-'||spec,'BNE',spec,'TEST','CN',1,case when i=1 then 0 else 1 end,
          case when i=1 then 0 else 30 end,'{"wholesale":750}','passed',now() from launch;
       insert into warehouse.units(tag,batch,spec,kind)
          select 'MASTER-'||spec,'AU-'||spec,spec,'master' from launch;
       insert into warehouse.units(tag,batch,spec,kind)
          select 'FREE-'||spec,'AU-'||spec,spec,'sample' from launch where i>1;
       insert into warehouse.batches(code,hub,spec,shipment,origin,master,samples,ready,costs)
          values('INCOMING-L-001','SYD','L-001','TEST','CN',0,0,20,'{}');
       insert into expansion.sources values
          ('shop-a','Illustrative retailer A','price','TEST-A',now()-interval '1 month',now()+interval '1 month',null),
          ('shop-b','Illustrative retailer B','price','TEST-B',now()-interval '1 month',now()+interval '1 month',null),
          ('signal','Illustrative search index','trend','TEST-C',now()-interval '1 month',now()+interval '1 month',null),
          ('expired','EXPIRED-SOURCE','price','TEST-D',now()-interval '1 month',now()-interval '1 day',null);
       insert into expansion.observations values
          ('p1','shop-a','L-001','AU','AUD-ONE-GST-DELIVERED-4000',now()-interval '1 day',now()+interval '1 day',2100,null,null),
          ('p2','shop-b','L-001','AU','AUD-ONE-GST-DELIVERED-4000',now()-interval '1 day',now()+interval '1 day',2400,null,null),
          ('p3','shop-a','L-001','AU','AUD-ONE-GST-DELIVERED-4000',now()-interval '2 days',now()+interval '1 day',100,null,null),
          ('p4','expired','L-001','AU','AUD-ONE-GST-DELIVERED-4000',now()-interval '2 days',now()+interval '1 day',300,null,null),
          ('p5','shop-b','L-001','AU','BULK',now(),now()+interval '1 day',500,null,null),
          ('p6','shop-a','L-001','NZ','AUD-ONE-GST-DELIVERED-4000',now(),now()+interval '1 day',800,null,null),
          ('t1','signal','L-001','AU','SEARCH-WEEK-ON-WEEK',now(),now()+interval '1 day',null,18,26);
       insert into warehouse.orders(ref,batch,buyer,qty,amount,expires_at,state)
         select 'TRAIN-'||i,'AU-L-002','PRIVATE-'||i,1,750,now(),'shipped' from generate_series(1,10)i;
       insert into warehouse.receipts select 'PAID-'||ref,ref,buyer,amount,now() from warehouse.orders where batch='AU-L-002';
       insert into warehouse.events select gen_random_uuid(),(select id from field.staff where code='LIN'),batch,
         jsonb_build_object('action','ship','order',ref),'{}',now() from warehouse.orders where batch='AU-L-002';
       insert into expansion.demand select 'R-'||i,'PRIVATE-'||i,'L-002',now()-interval '2 days',
         case when i<=10 then 'TRAIN-'||i end from generate_series(1,30)i;`);
    await db.query(
      `insert into expansion.access values ($1,'supplier',(select supplier from network where vendor=1)),
        ($2,'buyer',null),($3,'review',null),($4,'buyer',null)`,
      [people.lin, people.mei, people.review, people.review2],
    );
    await db.query("commit");
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}
