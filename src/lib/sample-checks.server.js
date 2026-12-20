import { toItems } from "../services/paging.js";
import { catalogueRows } from "../services/cataloguePages.js";
import { decisionDue, loadSettings, today } from "./samples.server.js";

const all = (entity, query) => catalogueRows(entity, query, "-created_date");

const sameFlags = (a, b) => Array.isArray(b) && a.length === b.length && a.every((flag) => b.includes(flag));

/** Daily: lapsed memberships, overdue decisions, low and empty shelves, and products with nothing left to send.
 * Runs from the Cloudflare cron trigger (src/server.js) and from POST /api/sample-checks (admins). */
export async function runSampleChecks(db) {
  const settings = await loadSettings(db);
  const now = today();
  const level = settings.sample_reorder_level ?? 3;

  let overdue = 0;
  for (const request of await all(db.entities.SampleRequest, { status: "delivered" })) {
    const due = decisionDue(request, settings);
    if (request.decision || !due || due >= now) continue;
    if ((request.flags ?? []).includes("decision overdue")) continue;
    await db.entities.SampleRequest.update(request.id, { flags: [...(request.flags ?? []), "decision overdue"] });
    overdue += 1;
  }

  const hubs = (await all(db.entities.Hub, { is_active: true })).map((hub) => hub.hub_code);
  const stock = new Map();
  for (const unit of await all(db.entities.SampleUnit, { status: "in_stock" })) {
    if (unit.is_master || !hubs.includes(unit.hub_code)) continue;
    const entry = stock.get(unit.product_id) ?? { count: 0, hubs: new Set() };
    entry.count++;
    entry.hubs.add(unit.hub_code);
    stock.set(unit.product_id, entry);
  }
  const products = await all(db.entities.Product, { status: { $in: ["live", "sample_unavailable"] } });

  let flagged = 0;
  let unavailable = 0;
  for (const product of products) {
    const mine = stock.get(product.product_id);
    const flags = [];
    if ((mine?.count ?? 0) <= level) flags.push("low stock");
    if (product.status === "live") {
      for (const hub of hubs) {
        if (!mine?.hubs.has(hub)) flags.push(`empty at ${hub}`);
      }
    }
    // A shelf count cannot publish or unpublish a product. Existing holds
    // may be deliberate and must be resolved by the catalogue team.
    if (!mine && product.status === "live") unavailable += 1;
    if (sameFlags(flags, product.stock_flags)) continue;
    await db.entities.Product.update(product.id, { stock_flags: flags });
    flagged += 1;
  }

  // Memberships that have run out. paid_until is the record of the period
  // they paid for; closing the profile and the user's flag here is what
  // keeps the catalogue rules honest without trusting any browser.
  let expired = 0;
  for (const profile of await all(db.entities.MemberProfile, { status: "active" })) {
    if (profile.paid_until && String(profile.paid_until).slice(0, 10) >= now) continue;
    await db.entities.MemberProfile.update(profile.id, { status: "on_hold" });
    const accounts = toItems(await db.entities.User.filter({ email: profile.user_email }, { limit: 1 }));
    if (accounts[0]) await db.entities.User.update(accounts[0].id, { membership_active: false });
    expired += 1;
  }

  return { expired, overdue, flagged, unavailable, checked_products: products.length };
}
