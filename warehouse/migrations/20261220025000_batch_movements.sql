-- Split just the saleable quantity. The original purchase and its costs
-- never move. Children always keep the signed specification and root price.
alter table warehouse.batches
  add column source_batch text,
  add column purchase_batch text,
  add column movement text,
  add column movement_note text,
  add foreign key (source_batch,spec) references warehouse.batches(code,spec),
  add foreign key (purchase_batch,spec) references warehouse.batches(code,spec),
  add check (
    (source_batch is null and purchase_batch is null and movement is null and movement_note is null)
    or (source_batch is not null and source_batch<>code and purchase_batch is not null and purchase_batch<>code
      and movement is not null and movement in ('partial','transfer','damage')
      and nullif(btrim(movement_note),'') is not null and samples=0 and master=0 and ready>0)
  );
create index on warehouse.batches(source_batch);
create index on warehouse.batches(purchase_batch);

-- A superseded physical master keeps its tag, kind and a permanent link to
-- its successor. The deferred FK allows retirement and creation in one commit.
alter table warehouse.units add unique(tag,spec),
  add column replaced_by text,
  add constraint replacement_only_for_masters check
    (replaced_by is null or (kind='master' and tag<>replaced_by)),
  add foreign key (replaced_by,spec) references warehouse.units(tag,spec) deferrable initially deferred;
drop index warehouse.single_sealed_master;
create unique index single_sealed_master on warehouse.units(spec)
  where kind='master' and replaced_by is null;
grant update(replaced_by) on warehouse.units to lotwise_warehouse_access;

-- The first migration allowed only whole-order returns. Preserve every
-- existing outcome before introducing partial lot inspections.
alter table warehouse.orders
  add column inspection_qty integer not null default 0,
  add column restocked_qty integer not null default 0,
  add column quarantined_qty integer not null default 0,
  add column inspection_version integer not null default 0;
update warehouse.orders set
  inspection_qty=case when state='return_qc' then qty else 0 end,
  restocked_qty=case when state='restocked' then qty else 0 end,
  quarantined_qty=case when state='quarantined' then qty else 0 end
where state in ('return_qc','restocked','quarantined');
alter table warehouse.orders add check (
  inspection_qty>=0 and restocked_qty>=0 and quarantined_qty>=0
  and inspection_qty+restocked_qty+quarantined_qty<=qty
  and (state='return_qc')=(inspection_qty>0)
  and (state='restocked')=(restocked_qty=qty)
  and (state='quarantined')=(quarantined_qty>0 and restocked_qty+quarantined_qty=qty)
);
grant update(inspection_qty,restocked_qty,quarantined_qty,inspection_version) on warehouse.orders to lotwise_warehouse_access;

-- Preserve the original order and sample calculations. An outgoing child
-- deducts its full quantity at creation, through transit, QC and onward moves.
alter view warehouse.positions rename to order_positions;
create view warehouse.positions with (security_invoker=true) as
  select p.code,p.hub,p.spec,p.shipment,p.origin,p.master,p.samples,p.ready,
    case when b.purchase_batch is null then p.costs
         else jsonb_build_object('wholesale',initial.costs->'wholesale') end as costs,
    p.stage,p.arrived_at,p.created_at,p.eligible,
    case when p.stage='passed' and p.eligible then p.available-outflow.moved+partial.released else 0 end as available,
    p.held,p.committed-partial.released as committed,p.free,
    (select count(*)::int from warehouse.units u where u.batch=p.code and u.kind='master' and u.replaced_by is null) as sealed,
    b.source_batch,b.purchase_batch,b.movement,b.movement_note,outflow.moved,
    case when p.stage='transit' then p.ready-outflow.moved else 0 end as incoming,
    case when p.eligible and p.stage='transit'
      then greatest(p.ready-outflow.moved-1,0) else 0 end as partial_limit
  from warehouse.order_positions p
  join warehouse.batches b on b.code=p.code
  left join warehouse.batches initial on initial.code=b.purchase_batch
  cross join lateral (
    select coalesce(sum(child.ready),0)::int as moved from warehouse.batches child where child.source_batch=p.code
  ) outflow
  cross join lateral (
    -- Fully restocked orders are already released by order_positions.
    select coalesce(sum(o.restocked_qty),0)::int as released from warehouse.orders o
    where o.batch=p.code and o.state in ('shipped','return_qc','quarantined')
  ) partial;
revoke all on warehouse.positions from public;
grant select on warehouse.positions to lotwise_warehouse_access;
