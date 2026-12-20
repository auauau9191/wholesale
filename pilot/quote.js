import { z } from "zod";

// Value the shipment before rounding per-unit displays. Inputs are reviewed
// amounts in AUD cents, except signed unit tiers expressed in micro-AUD.
export const costKeys = [
  "pickup",
  "freight",
  "insurance",
  "duty",
  "gst",
  "broker",
  "biosecurity",
  "port",
  "storage",
  "delivery",
  "inspection",
];
const amount = z.int().min(0).max(1_000_000_000);
const qty = z.int().min(1).max(1_000_000);
const text = z.string().trim().min(1).max(150);
const time = z.iso.datetime({ offset: true });
const lane = z.strictObject({
  from: text,
  to: text,
  method: text,
  load: text,
  equipment: text,
  term: text,
  currency: z.literal("AUD"),
  quantity: qty,
  weightGrams: z.int().positive(),
  volumeCm3: z.int().positive(),
  surcharges: text,
});
const dated = { updated: time, validUntil: time };
const freight = z.strictObject({
  ...dated,
  lane,
  partner: text,
  agreement: text,
  // Private, versioned terms supplied with this exact lane and contract rate.
  conditions: z
    .strictObject({
      ...dated,
      revision: z.int().positive(),
      signedRef: text,
      exclusions: text,
      priceChanges: text,
      serviceFees: text,
      liability: text,
      insurance: text,
      damageClaims: text,
      lossClaims: text,
      delays: text,
      tracking: text,
      disputeProcess: text,
      serviceLevels: text,
    })
    .optional(),
  included: text,
  extras: text,
  deliveryDays: qty,
  benchmark: z.strictObject({
    ...dated,
    lane,
    source: text,
    minimum: amount,
    average: amount,
    ceiling: amount,
    contract: amount,
  }),
});
const customs = z.strictObject({
  classification: text,
  origin: text,
  preference: text,
  originEvidence: text,
  restrictions: text,
  standards: text,
  biosecurity: text,
  documents: text,
  brokerReview: text,
  ...dated,
});
const terms = z.strictObject({
  postcode: z.string().regex(/^\d{4}$/),
  moq: qty,
  increment: qty,
  priceList: text,
  tiers: z
    .array(z.strictObject({ from: qty, to: qty, unitMicros: z.int().min(1).max(1_000_000_000) }))
    .nonempty(),
  charges: z.strictObject(
    Object.fromEntries(
      costKeys.map((key) => [
        key,
        z
          .strictObject({
            cents: amount.nullable(),
            payee: z.enum(["lotwise", "direct"]),
          })
          .optional(),
      ]),
    ),
  ),
  freight: freight.nullable(),
  customs: customs.nullable(),
  credit: z.strictObject({ cents: amount, review: text }).nullable(),
  // The written buyer schedule is an input, independent of the supplier split.
  deposit: amount.nullable(),
  buyerFee: z.literal(0),
});
const roundRatio = (a, b) => Number((BigInt(a) + BigInt(b) / 2n) / BigInt(b));
const ratio = (n, percent) => roundRatio(BigInt(n) * BigInt(percent), 100n);
const fresh = (r, now) => r && Date.parse(r.updated) <= now && now < Date.parse(r.validUntil);
const sameLane = (a, b) => Object.keys(a).every((k) => a[k] === b[k]);

export function priceOffer(offer, now, reviewed = false) {
  const local = !!offer.batch;
  const t = terms.parse(offer.terms);
  const n = qty.parse(offer.quantity);
  const issues = [];
  const require = (condition, reason) => {
    if (!condition) issues.push(reason);
  };
  require(offer.written_ref?.trim(), "written");
  require(+new Date(offer.issued_at) <= now && now < +new Date(offer.expires_at), "expired");
  require(n >= t.moq && (n - t.moq) % t.increment === 0, "quantity");
  const matches = t.tiers.filter((row) => n >= row.from && n <= row.to);
  require(matches.length === 1, "tier");
  const goods = matches.length === 1 ? roundRatio(BigInt(matches[0].unitMicros) * BigInt(n), 10000n) : null;
  require(goods > 0, "goods");
  const lines = [{ key: "goods", cents: goods, payee: "lotwise" }];
  for (const key of local ? ["delivery"] : costKeys) {
    const entry = t.charges[key];
    lines.push({ key, cents: entry?.cents ?? null, payee: entry?.payee ?? null });
  }
  lines.push({ key: "buyerFee", cents: t.buyerFee, payee: "lotwise" });
  const known = lines.every((l) => l.cents !== null);
  require(known, "missing");
  const sum = (payee) =>
    known ? lines.reduce((v, l) => v + (!payee || payee === l.payee ? l.cents : 0), 0) : null;
  const cash = sum(),
    payable = sum("lotwise"),
    direct = sum("direct");
  const credit = t.credit?.cents ?? 0;
  require(credit <= (t.charges.gst?.cents ?? 0) && (!local || !credit), "credit");
  let excess = 0,
    commission = 0,
    supplierDeposit = 0,
    supplierBalance = 0;
  if (local) {
    // Stock carries its original import charges. Only separate direct
    // delivery can be added to the existing goods-only warehouse receipt.
    require(!t.freight &&
      !t.customs &&
      t.deposit === null &&
      payable === goods &&
      Object.keys(t.charges).every((k) => k === "delivery"), "localTerms");
  } else {
    const f = t.freight,
      b = f?.benchmark;
    const comparable = !!(
      fresh(f, now) &&
      fresh(b, now) &&
      sameLane(f.lane, b.lane) &&
      f.lane.quantity === n &&
      b.minimum <= b.average &&
      b.average <= b.ceiling
    );
    require(comparable, "lane");
    require(fresh(f?.conditions, now), "agreement");
    require(fresh(t.customs, now), "customs");
    if (comparable && t.charges.freight?.cents != null) {
      excess = Math.max(0, t.charges.freight.cents - b.ceiling);
      require(!excess || reviewed, "limit");
    }
    if (goods) {
      supplierDeposit = ratio(goods, 30);
      commission = ratio(goods, 5);
      supplierBalance = goods - supplierDeposit - commission;
    }
    require(supplierDeposit > 0 &&
      supplierBalance > 0 &&
      t.deposit >= supplierDeposit &&
      t.deposit < payable, "schedule");
  }
  const deposit = local ? payable : t.deposit;
  const supporting = local ? [] : [t.freight, t.freight?.benchmark, t.freight?.conditions, t.customs];
  const validity = Math.min(
    +new Date(offer.expires_at),
    ...supporting.filter(Boolean).map((r) => Date.parse(r.validUntil)),
  );
  return {
    local,
    validUntil: new Date(validity).toISOString(),
    goods,
    quantity: n,
    postcode: t.postcode,
    priceList: t.priceList,
    moq: t.moq,
    increment: t.increment,
    tier: matches.length === 1 ? matches[0] : null,
    lines,
    cash,
    payable,
    direct,
    perUnit: known ? roundRatio(cash, n) : null,
    credit,
    afterCredit: known && t.credit && credit <= (t.charges.gst?.cents ?? 0) ? cash - credit : null,
    deposit,
    balance: payable !== null && deposit !== null ? payable - deposit : null,
    commission,
    supplierDeposit,
    supplierBalance,
    excess,
    issues,
  };
}

// An invoice with the correct grand total but a different charge or payee
// still needs reconciliation. Reject missing, duplicate and extra lines.
export function invoiceDifferences(quote, lines) {
  if (!Array.isArray(lines)) return [{ reason: "invalidInvoice" }];
  const diffs = [];
  for (const line of quote.lines) {
    const matches = lines.filter((x) => x?.key === line.key);
    const key = line.key;
    if (matches.length !== 1) {
      diffs.push({ key, reason: matches.length ? "repeatedLine" : "missingLine" });
      continue;
    }
    const actual = matches[0];
    if (actual.cents !== line.cents) {
      diffs.push({
        key,
        reason: "changedAmount",
        expected: line.cents,
        actual: Number.isSafeInteger(actual.cents) ? actual.cents : null,
      });
    }
    if (actual.payee !== line.payee) diffs.push({ key, reason: "changedPayee" });
  }
  if (lines.some((x) => !quote.lines.some((l) => x?.key === l.key))) diffs.push({ reason: "extraLine" });
  return diffs;
}
