import { z } from "zod";

// Input and output amounts are integer AUD cents. A blank charge is unknown.
// These are entered costs, never an estimate of a statutory rate or GST credit.
const amount = z.int().min(0).max(100000000).nullable();
export const costFields = z.strictObject({
  master: amount,
  sample: amount,
  ready: amount,
  freight: amount,
  duty: amount,
  gst: amount,
  storage: amount,
  other: amount,
  wholesale: amount,
});
export const quantities = {
  master: z.int().min(0).max(1),
  samples: z.int().min(0).max(500),
  ready: z.int().min(0).max(1000000),
};
export const estimate = z
  .strictObject({ ...quantities, costs: costFields })
  .refine((q) => q.master + q.samples + q.ready > 0);

export function investment({ master, samples, ready, costs: c }) {
  const required = ["freight", "duty", "gst", "storage", "other"];
  if (master) required.push("master");
  if (samples) required.push("sample");
  if (ready) required.push("ready");
  const missing = required.filter((k) => c[k] === null);
  const purchases = missing.some((k) => ["master", "sample", "ready"].includes(k))
    ? null
    : master * (c.master ?? 0) + samples * (c.sample ?? 0) + ready * (c.ready ?? 0);
  const cash = missing.length ? null : purchases + c.freight + c.duty + c.gst + c.storage + c.other;
  const revenue = ready && c.wholesale ? ready * c.wholesale : null;
  if (ready && !c.wholesale) missing.push("wholesale");
  // Conservative opening cash margin: non-saleable units and import GST stay
  // inside the investment. Never divide by zero or round before summing.
  return {
    purchases,
    cash,
    revenue,
    missing,
    perReady: ready && cash !== null ? Math.round(cash / ready) : null,
    margin: revenue && cash !== null ? Number((((revenue - cash) * 100) / revenue).toFixed(2)) : null,
  };
}

export function portfolio(batches) {
  const groups = new Map();
  let total = 0n,
    missing = 0;
  for (const batch of batches) {
    const k = batch.product_code;
    const item = groups.get(k) ?? { code: k, name: batch.name, known: 0n, missing: 0 };
    const cost = batch.investment.cash;
    if (cost === null) {
      item.missing++;
      missing++;
    } else {
      item.known += BigInt(cost);
      total += BigInt(cost);
    }
    groups.set(k, item);
  }
  // JSON decimal strings avoid precision loss at portfolio scale.
  return {
    known: total.toString(),
    missing,
    products: Array.from(groups.values(), (x) => ({ ...x, known: x.known.toString() })),
  };
}
