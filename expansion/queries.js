import { availability, demandSummary, research } from "./insights.js";
import { check } from "../field/media.js";

// Scope first. Filtering, totals and pagination share the same snapshot.
const scope = `with scoped as materialized (
  select c.*, coalesce(s.saved,false) as saved
  from expansion.catalogue c
  left join expansion.shortlist s on s.spec=c.spec and s.owner=$1
  where ($2::bigint is null or c.supplier=$2) and (not $4::boolean or s.saved)
)`;
const selected = `, selected as (
  select * from scoped where ($3='' or category=$3)
    and ($5='' or strpos(lower(concat_ws(' ',name,model,display_name,product_code,'S-'||supplier)),lower($5))>0)
    and ($6::text is null or spec=$6)
)`;
const evidence = `select distinct on (o.spec,s.id)
    o.spec,s.label,s.purpose,o.observed_at,least(o.valid_until,s.valid_until) as expires_at,
    o.price_cents,o.previous_week,o.current_week
  from expansion.observations o join expansion.sources s on s.id=o.source
  where o.spec=any($1::text[]) and o.market='AU' and s.revoked_at is null
    and s.valid_from<=o.observed_at and s.valid_until>statement_timestamp()
    and o.observed_at<=statement_timestamp() and o.valid_until>statement_timestamp()
    and ((s.purpose='price' and o.basis='AUD-ONE-GST-DELIVERED-4000' and o.price_cents is not null)
      or (s.purpose='trend' and o.basis='SEARCH-WEEK-ON-WEEK' and o.current_week is not null))
  order by o.spec,s.id,o.observed_at desc,o.id desc`;

export async function catalogue(db, user, filters) {
  const { category, saved, search, spec, page } = filters;
  const params = [user.staff, user.supplier, category, saved, search, spec];
  const size = 12;
  const {
    rows: [summary],
  } = await db.query(
    scope +
      selected +
      `,
    counts as (select category,supplier,count(*)::int as products from scoped group by category,supplier),
    groups as (select category,count(*)::int as suppliers,sum(products)::int as products,
      count(*) filter(where products>=3)::int as qualified from counts group by category)
    select count(*)::int as products,count(distinct supplier)::int as suppliers,count(distinct category)::int as category_count,
      (select count(*)::int from counts) as relationships,
      (select count(*)::int from groups where qualified>=3) as covered,
      (select count(*)::int from selected) as matches,
      coalesce((select jsonb_agg(g order by category) from groups g),'[]') as categories
    from selected`,
    params,
  );
  const { rows } = await db.query(
    scope +
      selected +
      `,
    page as materialized (select * from selected order by product_number,spec limit $7 offset $8),
    stock as (
      select p.spec,sum(p.available)::int as ready,sum(p.free)::int as samples,sum(p.incoming)::int as incoming
      from warehouse.positions p join page c using(spec) group by p.spec
    )
    select c.spec,c.name,c.product_code,'S-'||c.supplier as supplier,c.display_name,c.category,
      c.model,c.variant,c.revision,c.direct,c.request_sample,c.saved,
      coalesce(w.ready,0) as ready,coalesce(w.samples,0) as samples,coalesce(w.incoming,0) as incoming,
      profile.body as profile,coalesce(profile.version,0) as profile_version,
      description.body as description,coalesce(description.version,0) as description_version
    from page c left join stock w using(spec)
    left join expansion.copy profile on profile.supplier=c.supplier and profile.kind='profile'
    left join expansion.copy description on description.spec=c.spec and description.kind='description'
    order by c.product_number,c.spec`,
    [...params, size, (page - 1) * size],
  );
  const buyer = user.role === "buyer";
  const observed =
    user.role === "supplier" || !rows.length
      ? []
      : (await db.query(evidence, [rows.map((r) => r.spec)])).rows;
  const items = rows.map((row) => {
    const signals = research(observed.filter((o) => o.spec === row.spec));
    return {
      ...row,
      statuses: availability(row),
      research: spec && user.role !== "supplier" ? signals : undefined,
      alert: buyer && row.saved && signals.trends.some((o) => o.movement === "rising"),
    };
  });
  if (spec) {
    check(items.length, 404, "missing");
    const item = items[0];
    if (buyer) {
      item.privateNote = (
        await db.query("select note,version from expansion.shortlist where owner=$1 and spec=$2", [
          user.staff,
          spec,
        ])
      ).rows[0] ?? { note: "", version: 0 };
    }
    if (user.role === "review") {
      const {
        rows: [statistics],
      } = await db.query(
        `with attempts as (
        select d.buyer,coalesce(b.spec=d.spec and o.buyer=d.buyer and o.state='shipped'
         and exists(select 1 from warehouse.events e where e.batch=o.batch and e.command->>'order'=o.ref
            and e.command->>'action'='ship' and e.recorded_at>=d.requested_at),false) as served
        from expansion.demand d left join warehouse.orders o on o.ref=d.order_ref
        left join warehouse.batches b on b.code=o.batch
        where d.spec=$1 and d.requested_at<=statement_timestamp())
        select count(*)::int as requests,count(*) filter(where served)::int as served,
          count(distinct buyer)::int as buyers,count(distinct buyer) filter(where served)::int as served_buyers,
          count(distinct buyer) filter(where not served)::int as waiting_buyers from attempts`,
        [spec],
      );
      item.demand = demandSummary(statistics);
    }
  }
  return { role: user.role, summary, items, page, pages: Math.ceil(summary.matches / size) };
}

export async function changes(db, user, page) {
  check(user.role !== "buyer", 403, "access");
  const { rows } = await db.query(
    `select p.id,p.kind,p.spec,p.body,p.base,p.created_at,b.display_name,
      'S-'||p.supplier as supplier,c.name,c.revision,d.outcome,d.reason,d.recorded_at,
      ($1='review' and p.author<>$2 and d.id is null) as can_review,
      (b.active and (p.spec is null or c.spec is not null)) as current
    from expansion.proposals p join expansion.partners b on b.supplier=p.supplier
    left join expansion.catalogue c on c.spec=p.spec and c.supplier=p.supplier
    left join expansion.decisions d on d.proposal=p.id
    where ($3::bigint is null or p.supplier=$3)
    order by (d.id is null) desc,p.created_at desc,p.id limit 13 offset $4`,
    [user.role, user.staff, user.supplier, (page - 1) * 12],
  );
  return { items: rows.slice(0, 12), page, more: rows.length > 12, role: user.role };
}
