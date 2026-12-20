// Synthetic, explicitly itemised inputs. Nothing here represents a
// tariff determination, binding carrier rate, customer or payment account.
import { costKeys } from "../../pilot/quote.js";

export function fixture(now = Date.now()) {
  const at = (delta) => new Date(now + delta).toISOString();
  const dated = { updated: at(-60000), validUntil: at(3600000) };
  const lane = {
    from: "Shanghai",
    to: "Brisbane",
    method: "Sea",
    load: "LCL",
    equipment: "Shared",
    term: "FOB",
    quantity: 1000,
    weightGrams: 400000,
    volumeCm3: 1600000,
    currency: "AUD",
    surcharges: "Included",
  };
  const costs = { freight: 28000, broker: 35000, gst: 44650, inspection: 47000 };
  return {
    quantity: 1000,
    batch: null,
    issued_at: at(-30000),
    expires_at: at(1800000),
    written_ref: "OFFER-TEST-1",
    terms: {
      postcode: "4000",
      moq: 300,
      increment: 100,
      priceList: "SIGNED-TEST-1",
      tiers: [
        { from: 300, to: 999, unitMicros: 4500000 },
        { from: 1000, to: 2999, unitMicros: 4185000 },
        { from: 3000, to: 5000, unitMicros: 4000000 },
      ],
      charges: Object.fromEntries(
        costKeys.map((k) => [k, { cents: costs[k] ?? 0, payee: k === "inspection" ? "lotwise" : "direct" }]),
      ),
      deposit: 139650,
      buyerFee: 0,
      credit: null,
      freight: {
        ...dated,
        lane,
        partner: "Test carrier",
        agreement: "TERMS-V1",
        conditions: {
          ...dated,
          revision: 1,
          signedRef: "TEST-CONTRACT-01",
          exclusions: "Domestic legs excluded",
          priceChanges: "Written revision",
          serviceFees: "Included in test rate",
          liability: "Test clause 5",
          insurance: "Test policy 2",
          damageClaims: "Test claim D",
          lossClaims: "Test claim L",
          delays: "Test notice 1",
          tracking: "Test tracking reference",
          disputeProcess: "Test clause 7",
          serviceLevels: "Test schedule A",
        },
        included: "Port to port",
        extras: "None",
        deliveryDays: 30,
        benchmark: {
          ...dated,
          lane: { ...lane },
          source: "TEST-RATES-1",
          minimum: 20000,
          average: 25000,
          ceiling: 30000,
          contract: 23000,
        },
      },
      customs: {
        ...dated,
        classification: "TEST-HS",
        origin: "CN",
        preference: "Test review",
        originEvidence: "TEST-COO",
        restrictions: "Fixture check",
        standards: "TEST-S1",
        biosecurity: "Fixture check",
        documents: "TEST-DOC",
        brokerReview: "TEST-BROKER",
      },
    },
  };
}
export function domestic(batch, qty = 2) {
  const row = fixture();
  return {
    ...row,
    batch,
    quantity: qty,
    terms: {
      ...row.terms,
      freight: null,
      customs: null,
      deposit: null,
      moq: 1,
      increment: 1,
      tiers: [{ from: 1, to: 100, unitMicros: 7500000 }],
      charges: { delivery: { payee: "direct", cents: 500 } },
    },
  };
}
