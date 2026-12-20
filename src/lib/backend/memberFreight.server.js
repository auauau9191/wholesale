// Container is a staff entity. This read is deliberately outside the generic
// entity API. Recheck ownership and both references in the same statement.
// A shared shipment can include other orders. Never select its manifest,
// staff notes, broker reference, unit tags or other buyers' fields.
export async function memberFreight(conn, user, demo, ids) {
  if (!user?.email || user.membership_active !== true || typeof demo !== "boolean" || !ids.length) return [];
  const { rows } = await conn.query(
    `select o.id, o.order_no, o.container_no, o.delivery_route,
            c.status, c.eta, c.etd
       from public."order" o
       join public.container c
         on c.container_no = o.container_no and c.is_demo = o.is_demo
        and jsonb_typeof(c.order_nos) = 'array'
        and c.order_nos @> jsonb_build_array(o.order_no)
        and c.kind in ('order_lcl', 'order_fcl')
        and c.destination_hub in ('BNE', 'SYD')
        and o.delivery_route = 'via_' || c.destination_hub
      where o.user_email = $1 and o.is_demo = $2 and o.id = any($3::text[])
        and o.status = 'shipped'
        and btrim(o.order_no) <> '' and btrim(o.container_no) <> ''
        and not exists (
          select 1 from public."order" other
           where other.is_demo = o.is_demo and other.order_no = o.order_no and other.id <> o.id
        )
        and not exists (
          select 1 from public.container other
           where other.is_demo = c.is_demo and other.id <> c.id
             and (other.container_no = c.container_no or other.order_nos @> jsonb_build_array(o.order_no))
        )`,
    [user.email, demo, ids],
  );
  return rows;
}
