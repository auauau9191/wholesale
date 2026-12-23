import { memberPreview } from "./memberPreview.server.js";
import { catalogueRows } from "../services/cataloguePages.js";
import { calendarDate } from "./memberDates.js";
import { today } from "./samples.server.js";

const samples = new Map([
  ["requested", "Requested"],
  ["on_hold", "On hold"],
  ["ready_to_dispatch", "Ready for dispatch"],
  ["dispatched", "On the way"],
  ["delivered", "Delivered"],
  ["decided", "Decision recorded"],
  ["cancelled", "Cancelled"],
]);
const safeCode = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,90}$/.test(v);
const time = (value) => (Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null);

export async function memberUpdates(db) {
  // This reader already verifies the active paid membership, dataset, duplicate references,
  // shared-container membership and shipment visibility. Never surface staff notes.
  const day = today();
  const history = await memberPreview(db, day, "orders");
  const user = await db.auth.me();
  const requests = await catalogueRows(
    db.entities.SampleRequest,
    { user_email: user.email, is_demo: history.demo },
    "-created_date",
  );
  const items = [];
  for (const order of history.orders) {
    if (!order.unique || !safeCode(order.number) || order.group === "unknown") continue;
    const shipment = order.shipment;
    const at = order.timeline.at(-1)?.at || order.placed;
    items.push({
      type: order.group === "shipping" ? "Shipping" : "Orders",
      number: order.number,
      label: shipment?.label || order.label,
      detail: shipment?.eta
        ? shipment.estimatePassed
          ? "Previous estimate passed"
          : "Estimated arrival " + shipment.eta
        : "",
      at,
      attention: order.label === "Inspection failed" || shipment?.estimatePassed === true,
      path: "/orders/" + order.number,
    });
  }
  for (const row of requests) {
    if (
      row.user_email !== user.email ||
      row.is_demo !== history.demo ||
      !samples.has(row.status) ||
      !safeCode(row.request_no)
    )
      continue;
    const action = row.status === "delivered" && !row.decision;
    const due = action && calendarDate(row.decision_due);
    items.push({
      type: "Samples",
      number: row.request_no,
      label: action ? "Review your sample" : samples.get(row.status),
      detail: due ? (due < day ? "Decision overdue since " : "Decision due ") + due : "",
      at: time(row.updated_date) || time(row.created_date),
      attention: action,
      path: "/samples",
    });
  }
  items.sort((a, b) => Number(b.attention) - Number(a.attention) || (b.at || "").localeCompare(a.at || ""));
  return {
    viewer: user.id,
    checkedAt: history.checkedAt,
    trackingUnavailable: history.trackingUnavailable,
    items,
  };
}
