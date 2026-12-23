// Offline statement comparison. No provider messages or customer details are accepted.
// A match cannot grant a membership, release funds, change an order or resolve a dispute.
import { z } from "zod";
import { transfer } from "./evidence.js";

const money = transfer.pick({ id: true, ref: true, party: true, currency: true, cents: true }).extend({
  kind: z.union([transfer.shape.kind, z.enum(["membership", "membershipRefund"])]),
});
const posted = money.extend({ status: z.enum(["settled", "pending", "disputed", "reversed"]) });
const inputs = z.strictObject({
  expected: z.array(money).max(25000),
  observed: z.array(posted).max(25000),
});
const properties = ["ref", "kind", "party", "currency", "cents"];

function index(rows) {
  const byId = new Map();
  for (const row of rows) {
    if (!byId.has(row.id)) byId.set(row.id, []);
    byId.get(row.id).push(row);
  }
  return byId;
}

export function compareStatement(input) {
  const { expected, observed } = inputs.parse(input);
  const ledger = index(expected),
    statement = index(observed);
  const exceptions = [],
    totals = new Map();
  function add(row, column) {
    const key = row.currency + "/" + row.kind;
    if (!totals.has(key))
      totals.set(key, { currency: row.currency, kind: row.kind, expected: 0, settled: 0, matched: 0 });
    const group = totals.get(key);
    group[column] += row.cents;
    if (!Number.isSafeInteger(group[column])) throw new RangeError("Unsafe statement total");
  }
  // Gross columns include duplicates. Only unique, exact, settled pairs enter matched.
  for (const row of expected) add(row, "expected");
  for (const row of observed) if (row.status === "settled") add(row, "settled");
  let matched = 0;
  for (const id of [...new Set([...ledger.keys(), ...statement.keys()])].sort()) {
    const due = ledger.get(id) ?? [],
      paid = statement.get(id) ?? [];
    const reasons = [];
    if (!paid.length) reasons.push("missing");
    if (!due.length) reasons.push("unexpected");
    if (due.length > 1) reasons.push("duplicate-ledger");
    if (paid.length > 1) reasons.push("duplicate-statement");
    if (due.length === 1 && paid.length === 1) {
      for (const key of properties) if (due[0][key] !== paid[0][key]) reasons.push(key);
    }
    for (const status of ["disputed", "reversed", "pending"])
      if (paid.some((r) => r.status === status)) reasons.push(status);
    if (reasons.length) exceptions.push({ id, reasons });
    else {
      matched++;
      add(due[0], "matched");
    }
  }
  return {
    status: exceptions.length ? "review" : matched ? "matched" : "empty",
    matched,
    exceptions,
    totals: [...totals.keys()].sort().map((k) => totals.get(k)),
  };
}
