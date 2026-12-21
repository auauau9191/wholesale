import { recordedChecks, hasSignedEvidence } from "./catalogueEvidence.server.js";
import { handoffCatalogue } from "./handoffPreview.server.js";
import { memberOrders } from "./memberOrders.server.js";
import { calendarDate as date } from "./memberDates.js";
import { catalogueRows } from "../services/cataloguePages.js";
import { fail, today } from "./samples.server.js";

const text = (value) => (typeof value === "string" ? value.trim() : "");
const positive = (value) => (Number.isSafeInteger(value) && value > 0 ? value : null);

// A business identifier can occur in more than one legacy row. Never pick
// the first match, or resurrect an ambiguous key on the third occurrence.
function unique(rows, key) {
  const result = new Map();
  for (const row of rows) {
    const id = key(row);
    if (id) result.set(id, result.has(id) ? null : row);
  }
  return result;
}
const plans = new Map([
  ["starter_quarter", "Starter quarter"],
  ["monthly", "Monthly"],
  ["annual", "Annual"],
]);

const specKey = (id, revision) => JSON.stringify([id, revision]);

function specification(row, day) {
  if (!hasSignedEvidence(row, day)) return null;
  return {
    signed: row.signed_date,
    materials: text(row.materials),
    dimensions: text(row.dimensions_mm),
    weight: Number.isFinite(row.weight_g) && row.weight_g > 0 ? row.weight_g : null,
    finish: text(row.finish),
    packaging: text(row.packaging),
  };
}

const states = new Map([
  ["requested", "Requested"],
  ["on_hold", "On hold"],
  ["ready_to_dispatch", "Ready to dispatch"],
  ["dispatched", "Dispatched"],
  ["delivered", "Delivered"],
  ["decided", "Decision recorded"],
  ["cancelled", "Cancelled"],
]);
const choices = new Map([
  ["approve", "Approved"],
  ["reject", "Rejected"],
  ["change", "Changes requested"],
]);

function history(row, products, day) {
  const decided = row.status === "decided" || row.status === "delivered";
  const shipped = decided || row.status === "dispatched";
  const decision = decided && choices.get(row.decision);
  const due = row.status === "delivered" && !row.decision ? date(row.decision_due) : null;
  const productId = text(row.product_id);
  return {
    number: text(row.request_no),
    productId,
    name: products.get(productId)?.name ?? null,
    status: decision || states.get(row.status) || "Status unavailable",
    carrier: shipped ? text(row.carrier) : "",
    tracking: shipped ? text(row.tracking_number) : "",
    dispatched: shipped ? date(row.dispatched_on) : null,
    delivered: decided ? date(row.delivered_on) : null,
    awaiting: row.status === "delivered" && !row.decision,
    due,
    overdue: Boolean(due && due < day),
  };
}

// This projection is read-only. Neither an inventory reservation nor a
// determination that this buyer can claim a sample follows from the counts.
export async function memberPreview(db, day = today(), section = "catalogue", handoff = null) {
  const user = await db.auth.me();
  if (!user?.id || !text(user.email)) throw fail("Sign in required", 401);
  if (user.membership_active !== true) throw fail("Active membership required", 403);
  const e = db.entities;
  const mine = { user_email: user.email };
  const profiles = await catalogueRows(e.MemberProfile, mine, "-created_date", 2);
  const [profile] = profiles;
  if (
    profiles.length !== 1 ||
    profile.user_email !== user.email ||
    profile.status !== "active" ||
    profile.payment_status !== "settled" ||
    !date(profile.paid_until) ||
    profile.paid_until < day
  )
    throw fail("Active membership required", 403);

  // Use the caller's scoped entities. Keep legacy demo data separate even
  // when a code or a revision is reused in the same database.
  const demo = profile.is_demo === true;
  const rows = (type, where = {}, sort = "-created_date") =>
    catalogueRows(e[type], { ...where, is_demo: demo }, sort);
  const account = { plan: plans.get(profile.plan) || null, paidUntil: profile.paid_until };
  if (handoff) {
    if (!demo) throw fail("Rehearsal membership required", 403);
    const identity = { viewer: user.id, demo, checkedAt: new Date().toISOString() };
    if (section === "orders") return { ...identity, trackingUnavailable: false, orders: [] };
    const hubs = unique(await rows("Hub"), (r) => text(r.hub_code));
    return { ...identity, account, requests: [], ...handoffCatalogue(await handoff(), hubs, day) };
  }
  if (section === "orders") return memberOrders(db, user, demo);
  const categories = unique(await rows("Category", {}, "sort_order"), (r) => text(r.code));
  const suppliers = unique(await rows("Supplier", { pipeline_stage: "live" }), (r) => text(r.supplier_code));
  const hubs = unique(await rows("Hub"), (r) => text(r.hub_code));
  const specs = unique(await rows("SpecRevision"), (r) => specKey(text(r.product_id), text(r.revision)));
  const listings = unique(await rows("Product", { status: "live" }, "name"), (r) => text(r.product_id));
  const products = new Map();
  const profilesByCode = new Map();
  for (const [id, row] of listings) {
    if (!row || !text(row.name)) continue;
    const supplier = suppliers.get(row.supplier_code);
    const category = categories.get(row.category_code);
    if (
      category?.is_live !== true ||
      !text(category.name) ||
      supplier?.pipeline_stage !== "live" ||
      !Array.isArray(supplier.category_codes) ||
      !supplier.category_codes.includes(row.category_code)
    )
      continue;
    const revision = text(row.current_spec_revision);
    const spec = revision ? specification(specs.get(specKey(id, revision)), day) : null;
    const colours = Array.isArray(row.colours)
      ? [...new Set(row.colours.map((c) => text(c?.name)).filter(Boolean))]
      : [];
    const visit = date(supplier.visit_date) && supplier.visit_date <= day ? supplier.visit_date : null;
    const type = ["factory", "trading_company"].includes(supplier.supplier_type)
      ? supplier.supplier_type
      : "";
    if (!profilesByCode.has(supplier.supplier_code)) {
      const film = date(supplier.filmed_date);
      profilesByCode.set(supplier.supplier_code, {
        code: supplier.supplier_code,
        type,
        visit,
        filmed: visit && film && film >= visit && film <= day ? film : null,
        checks: recordedChecks(supplier, day),
      });
    }
    products.set(id, {
      id,
      name: text(row.name),
      category: category.name,
      code: category.code,
      supplier: supplier.supplier_code,
      type,
      visit,
      moq: positive(row.moq),
      days: positive(row.lead_time_days),
      revision,
      spec,
      colours,
      samples: 0,
      availability: [],
    });
  }

  // Check identity across all states, including duplicates on hold or reserved.
  const units = unique(await rows("SampleUnit"), (r) => text(r.unit_id));
  for (const unit of units.values()) {
    if (
      !unit ||
      unit.status !== "in_stock" ||
      unit.is_master !== false ||
      unit.qc_result !== "match" ||
      !date(unit.qc_checked_on) ||
      unit.qc_checked_on > day ||
      !["BNE", "SYD"].includes(unit.hub_code) ||
      hubs.get(unit.hub_code)?.is_active !== true
    )
      continue;
    const item = products.get(unit.product_id);
    if (!item?.spec || item.revision !== unit.revision || !item.colours.includes(unit.colour)) continue;
    item.samples++;
    const found = item.availability.find((a) => a.colour === unit.colour && a.hub === unit.hub_code);
    if (found) found.count++;
    else item.availability.push({ colour: unit.colour, hub: unit.hub_code, count: 1 });
  }
  const requests = (await rows("SampleRequest", mine))
    .filter((r) => r.user_email === user.email)
    .map((r) => history(r, products, day));
  return {
    viewer: user.id,
    demo,
    account,
    suppliers: [...profilesByCode.values()],
    products: [...products.values()],
    requests,
    checkedAt: new Date().toISOString(),
  };
}

export async function memberPreviewResponse(enabled, getClient, section, handoff = null) {
  const reply = (status, payload = null) =>
    Response.json(payload, {
      status,
      headers: { "Cache-Control": "private, no-store", Vary: "Authorization" },
    });
  if (enabled !== true) return reply(404);
  try {
    return reply(200, await memberPreview(getClient(), today(), section, handoff));
  } catch (error) {
    return reply([401, 403].includes(error?.status) ? error.status : 503);
  }
}
