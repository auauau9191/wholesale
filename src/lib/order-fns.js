import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { shipment } from "./memberOrders.server.js";
import { historyScope } from "./memberHistory.server.js";
import { singleRow } from "./catalogueEvidence.server.js";
import { requireUser } from "@/lib/auth-middleware";
import { toItems } from "@/services/paging";
import { fail, loadProfile, loadSettings } from "@/lib/samples.server";
import { isMembershipActive } from "@/lib/membership";
import {
  approvedRequest,
  createPayout,
  defaultQuantity,
  first,
  forMember,
  grantOrderCreditsOnce,
  loadProduct,
  loadSupplier,
  nextOrderNo,
  QTY_STEP,
  quoteNumbers,
} from "@/lib/orders.server";

const Id = z.string().trim().min(1).max(60);
const Quantity = z.number().int().min(1).max(10_000_000);

const requireAdmin = (context) => {
  if (context.user.role !== "admin") throw fail("Only staff can do that.", 403);
};

/** What the order builder shows: the approved sample, its unit, spec and tolerances. */
export const getOrderBuilder = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ request_id: Id }))
  .handler(async ({ data, context }) => {
    const db = context.getBase44().asServiceRole;
    const request = await approvedRequest(db, context.user.email, data.request_id);
    const product = await loadProduct(db, request.product_id);
    if (!product) throw fail("That product is no longer listed.", 404);
    const [unit, revision] = await Promise.all([
      first(db.entities.SampleUnit.filter({ unit_id: request.unit_id }, { limit: 1 })),
      first(db.entities.SpecRevision.filter({ product_id: product.product_id, revision: product.current_spec_revision }, { limit: 1 })),
    ]);
    return {
      request_id: request.id,
      request_no: request.request_no,
      product_id: product.product_id,
      product_name: product.name,
      colour: unit?.colour ?? null,
      unit_id: request.unit_id,
      approved_on: request.updated_date,
      spec_revision: product.current_spec_revision ?? null,
      tolerances: [revision?.tolerances, revision?.colour_pantone].filter(Boolean).join(" · ") || null,
      moq: product.moq ?? QTY_STEP,
      step: QTY_STEP,
      default_quantity: defaultQuantity(product),
    };
  });

/** Member-facing quote. The commission fields never leave the server. */
export const quoteOrder = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ product_id: Id, quantity: Quantity }))
  .handler(async ({ data, context }) => {
    const db = context.getBase44().asServiceRole;
    const product = await loadProduct(db, data.product_id);
    if (!product || product.status === "retired") throw fail("That product is no longer listed.", 404);
    const [supplier, settings] = await Promise.all([loadSupplier(db, product.supplier_code), loadSettings(db)]);
    return forMember(quoteNumbers(product, supplier, settings, data.quantity));
  });

/** Re-checks the approval, freezes every number and opens the order at deposit due. */
export const createOrder = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ sample_request_id: Id, quantity: Quantity }))
  .handler(async ({ data, context }) => {
    const db = context.getBase44().asServiceRole;
    const email = context.user.email;
    if (!isMembershipActive(await loadProfile(db, email))) throw fail("Your membership needs to be active to order.", 403);
    const request = await approvedRequest(db, email, data.sample_request_id);
    const product = await loadProduct(db, request.product_id);
    if (!product || product.status === "retired") throw fail("That product is no longer listed.", 404);
    const [supplier, settings, unit] = await Promise.all([
      loadSupplier(db, product.supplier_code),
      loadSettings(db),
      first(db.entities.SampleUnit.filter({ unit_id: request.unit_id }, { limit: 1 })),
    ]);
    const numbers = quoteNumbers(product, supplier, settings, data.quantity);
    const orderNo = await nextOrderNo(db);

    const order = await db.entities.Order.create({
      order_no: orderNo,
      user_email: email,
      product_id: product.product_id,
      supplier_code: product.supplier_code,
      spec_revision: product.current_spec_revision,
      approved_unit_id: request.unit_id,
      sample_request_no: request.request_no,
      colour: unit?.colour,
      ...numbers,
      delivery_route: `via_${request.hub_code}`,
      status: "deposit_pending",
      inspection_attempts: 0,
      credits_granted: false,
      timeline: [
        {
          status: "deposit_pending",
          at: new Date().toISOString(),
          note: `Order placed, locked to unit ${request.unit_id} and spec ${product.current_spec_revision}.`,
        },
      ],
      is_demo: false,
    });
    return forMember(order);
  });

async function withProductNames(db, orders, is_demo) {
  const ids = [...new Set(orders.map((row) => row.product_id))];
  const products = ids.length ? toItems(await db.entities.Product.filter({ product_id: { $in: ids }, is_demo }, { limit: 100 })) : [];
  const names = Object.fromEntries(products.map((row) => [row.product_id, row.name]));
  return orders.map((row) => ({ ...forMember(row), product_name: names[row.product_id] ?? row.product_id }));
}

export const getMyOrders = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const db = context.getBase44().asServiceRole;
    const scope = await historyScope(db, context.user.email);
    const orders = toItems(await db.entities.Order.filter(scope, { sort: "-created_date", limit: 50 }));
    return withProductNames(db, orders, scope.is_demo);
  });

export const getMyOrder = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ order_no: z.string().trim().min(1).max(20) }))
  .handler(async ({ data, context }) => {
    const db = context.getBase44().asServiceRole;
    const scope = await historyScope(db, context.user.email);
    const order = await singleRow(db.entities.Order, { ...scope, order_no: data.order_no });
    if (!order) return null;
    const [named] = await withProductNames(db, [order], scope.is_demo);
    if (order.status === "shipped" && order.id && order.container_no && context.user.membership_active === true) {
      try {
        const profile = await singleRow(db.entities.MemberProfile, scope);
        if (isMembershipActive(profile)) {
          const legs = await context.getBase44().memberFreight(scope.is_demo, [order.id]);
          if (legs.length === 1 && legs[0].id === order.id) {
            named.shipment = shipment(order, legs[0], new Date().toISOString().slice(0, 10));
          }
        }
      } catch (error) {
        if ([401, 403].includes(error?.status)) throw error;
        named.trackingUnavailable = true;
      }
    }
    return named;
  });

/** Admin: one payout per stage per order. Deposit and balance nets sum to the supplier total. */
export const schedulePayouts = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ order_id: Id, stage: z.enum(["deposit", "balance"]) }))
  .handler(async ({ data, context }) => {
    requireAdmin(context);
    const db = context.getBase44().asServiceRole;
    const order = await db.entities.Order.get(data.order_id);
    return createPayout(db, order, data.stage);
  });

/** Admin, on "Deposit received": the order's free sample credits, never twice. */
export const grantOrderCredits = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ order_id: Id }))
  .handler(async ({ data, context }) => {
    requireAdmin(context);
    const db = context.getBase44().asServiceRole;
    const order = await db.entities.Order.get(data.order_id);
    return grantOrderCreditsOnce(db, order);
  });
