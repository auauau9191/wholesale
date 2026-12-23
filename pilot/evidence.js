import { z } from "zod";

// Offline adapter for already verified records. Never imported by the Worker.
// A live source must authenticate its own messages before calling this boundary.
const code = z.string().regex(/^[A-Z0-9-]{2,48}$/);
const common = {
  id: code,
  ref: code,
  verifiedAt: z.iso.datetime({ offset: true }),
};
const currency = z.string().regex(/^[A-Z]{3}$/);
export const transfer = z.strictObject({
  ...common,
  type: z.literal("transfer"),
  kind: z.enum(["deposit", "balance", "supplierDeposit", "supplierBalance", "refund", "recovery"]),
  party: code,
  currency,
  cents: z.int().positive(),
});
const invoice = z.strictObject({
  ...common,
  type: z.literal("invoice"),
  currency,
  lines: z
    .array(
      z.strictObject({
        key: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
        cents: z.int().nonnegative(),
        payee: z.enum(["lotwise", "direct"]),
      }),
    )
    .min(1)
    .max(100),
});
const notice = z
  .strictObject({
    ...common,
    type: z.literal("notice"),
    kind: z.enum(["dispute", "release", "misassigned"]),
    evidence: code,
    target: code.optional(),
  })
  .refine((r) => (r.kind === "dispute") === (r.target === undefined));
const schema = z.union([transfer, invoice, notice]);

// Source identifiers are stable within each record type. Compare exact typed
// columns on replay, including the database timestamp and invoice JSON.
export async function importEvidence(db, input) {
  const item = schema.parse(input);
  const [table, values] =
    item.type === "transfer"
      ? ["proofs", { kind: item.kind, party: item.party, currency: item.currency, amount: item.cents }]
      : item.type === "invoice"
        ? ["invoices", { currency: item.currency, lines: JSON.stringify(item.lines) }]
        : ["notices", { kind: item.kind, target: item.target ?? null, evidence: item.evidence }];
  const row = { id: item.id, ref: item.ref, verified_at: item.verifiedAt, ...values };
  const columns = Object.keys(row);
  const params = Object.values(row);
  const slots = columns.map((_, i) => "$" + (i + 1));
  const same = columns.map((col, i) => col + " is not distinct from " + slots[i]).join(" and ");
  const result = await db.query(
    `insert into pilot.${table} (${columns.join(",")}) values(${slots.join(",")}) on conflict(id) do nothing`,
    params,
  );
  if (result.rowCount) return "recorded";
  if ((await db.query(`select 1 from pilot.${table} where ${same}`, params)).rowCount) return "replayed";
  throw new Error("Evidence ID already belongs to a different record");
}
