import { calendarDate as date } from "./memberDates.js";
import { catalogueRows } from "../services/cataloguePages.js";
import { ORDER_STATUS } from "./orderStatus.js";

const states = new Map(Object.entries(ORDER_STATUS).map(([key, value]) => [key, value.label]));
states.set("deposit_pending", "Deposit pending");
states.set("balance_pending", "Balance pending");
const routes = new Map([
  ["via_BNE", "Via Brisbane"],
  ["via_SYD", "Via Sydney"],
  ["direct", "Direct delivery"],
]);
const freightStates = new Map([
  ["booked", "Freight booked"],
  ["at_sea", "At sea"],
  ["arrived", "Arrived at port"],
  ["cleared", "Customs cleared"],
  ["unpacked", "Unpacked at hub"],
]);
const text = (value) => (typeof value === "string" ? value.trim() : "");

function eventTime(value, now) {
  if (date(value)) return value <= now.slice(0, 10) ? value : null;
  if (
    typeof value !== "string" ||
    !date(value.slice(0, 10)) ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  )
    return null;
  const instant = new Date(value);
  if (!Number.isFinite(+instant)) return null;
  const iso = instant.toISOString();
  return iso <= now ? iso : null;
}

function events(order, now) {
  const timeline = Array.isArray(order.timeline) ? order.timeline : [];
  // Staff notes can include private evidence and money instructions. Preserve
  // repeated inspections, but never turn notes or estimates into milestones.
  const result = [];
  for (const entry of timeline) {
    const label = states.get(entry?.status);
    const at = eventTime(entry?.at, now);
    if (!label || !at) continue;
    if (["cancelled", "delivered"].includes(entry.status) && order.status !== entry.status) continue;
    if (entry.status === "shipped" && !["shipped", "delivered", "cancelled"].includes(order.status)) continue;
    result.push({ label, at });
  }
  return result.sort((a, b) => a.at.localeCompare(b.at));
}

export function shipment(order, leg, day) {
  if (
    order.status !== "shipped" ||
    !leg ||
    leg.order_no !== order.order_no ||
    leg.container_no !== order.container_no ||
    leg.delivery_route !== order.delivery_route ||
    !["via_BNE", "via_SYD"].includes(leg.delivery_route) ||
    !freightStates.has(leg.status)
  )
    return null;
  const pending = ["booked", "at_sea"].includes(leg.status);
  const departure = date(leg.etd);
  const arrival = date(leg.eta);
  const valid = !departure || !arrival || departure <= arrival;
  const eta = pending && valid ? arrival : null;
  return {
    label: freightStates.get(leg.status),
    reference: text(leg.container_no),
    etd: leg.status === "booked" && valid ? departure : null,
    eta,
    estimatePassed: Boolean(eta && eta < day),
    hub: leg.delivery_route === "via_BNE" ? "Brisbane" : "Sydney",
  };
}

function group(status) {
  if (status === "shipped") return "shipping";
  if (status === "cancelled" || status === "delivered") return status;
  return states.has(status) ? "processing" : "unknown";
}

export async function memberOrders(db, user, demo, now = new Date().toISOString()) {
  const orders = (
    await catalogueRows(db.entities.Order, { user_email: user.email, is_demo: demo }, "-created_date")
  ).filter((o) => o.user_email === user.email && o.is_demo === demo);
  const numbers = new Set();
  const duplicate = new Set();
  for (const order of orders) {
    const number = text(order.order_no);
    if (numbers.has(number)) duplicate.add(number);
    numbers.add(number);
  }
  const ids = orders
    .filter(
      (order) =>
        order.status === "shipped" &&
        order.id &&
        text(order.container_no) &&
        text(order.order_no) &&
        !duplicate.has(text(order.order_no)) &&
        ["via_BNE", "via_SYD"].includes(order.delivery_route),
    )
    .map((order) => order.id);
  const freight = new Map();
  let trackingUnavailable = false;
  if (ids.length) {
    try {
      for (const row of await db.memberFreight(demo, ids)) freight.set(row.id, row);
    } catch (error) {
      if ([401, 403].includes(error?.status)) throw error;
      // Keep order history useful during a freight outage. Do not reuse stale
      // estimates or describe an unavailable feed as an empty shipment.
      trackingUnavailable = true;
    }
  }
  return {
    viewer: user.id,
    demo,
    checkedAt: now,
    trackingUnavailable,
    orders: orders.map((order) => {
      const number = text(order.order_no);
      const unique = Boolean(number && !duplicate.has(number));
      return {
        number,
        unique,
        placed: eventTime(order.created_date, now),
        productId: text(order.product_id),
        supplier: text(order.supplier_code),
        quantity: Number.isSafeInteger(order.quantity) && order.quantity > 0 ? order.quantity : null,
        revision: text(order.spec_revision),
        colour: text(order.colour),
        label: states.get(order.status) || "Status unavailable",
        group: group(order.status),
        route: routes.get(order.delivery_route) || null,
        timeline: unique ? events(order, now) : [],
        shipment: unique ? shipment(order, freight.get(order.id), now.slice(0, 10)) : null,
      };
    }),
  };
}
