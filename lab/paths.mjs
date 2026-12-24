// Extra hosted drills use only the temporary QA account. Never consume a participant's order.
import assert from "node:assert/strict";
export async function drill({ who, call, item, step }, path) {
  assert.equal(who, "CHECK");
  const ref = path + "-CHECK";
  const note = { note: "Training only" };
  const run = (mode, action, extra = note) => step(ref, mode, action, extra);
  const match = async (kind) => {
    const order = await item(ref);
    const proof = order.finance.pending.find((row) => row.kind === kind)?.match;
    assert.ok(proof, kind);
    await run("finance", kind, proof);
  };
  const current = await item(ref);
  console.log("Before", ref, current.settlement.stage, current.quote.issues);
  if (path === "RATE") {
    if (current.quote.issues.includes("limit"))
      await run("review", "approveRate", {
        reason: "Test congestion",
        alternative: "Test carrier B unavailable",
      });
    assert.deepEqual((await item(ref)).quote.issues, []);
  } else if (path === "AU") {
    if (current.settlement.stage === "reconciled") return;
    if (!current.acceptedAt) await run("buyer", "accept", {});
    const accepted = await item(ref);
    const order = accepted.localOrder.ref;
    console.log("local", order, accepted.localOrder.stage);
    if (accepted.localOrder.stage === "held")
      await call("warehouse", "ops", {
        requestId: crypto.randomUUID(),
        data: { action: "confirm", order },
      });
    if (["held", "confirmed"].includes(accepted.localOrder.stage))
      await call("warehouse", "ops", {
        requestId: crypto.randomUUID(),
        data: { action: "ship", order },
      });
    await run("ops", "deliver");
    await run("finance", "invoice", { invoice: "INV-" + ref });
    assert.equal((await item(ref)).settlement.stage, "reconciled");
  } else if (path === "QC") {
    if (!current.acceptedAt) {
      await run("buyer", "accept", {});
      await match("deposit");
      await match("supplierDeposit");
      await run("ops", "manufacture");
      await run("review", "inspect", {
        outcome: "fail",
        report: "BAD-01",
        ...note,
      });
      await run("ops", "correct");
      await run("review", "inspect", {
        outcome: "fail",
        report: "BAD-02",
        ...note,
      });
      assert.equal((await item(ref)).settlement.stage, "failed");
      await run("review", "cancel");
    }
    const cancelled = await item(ref);
    if (cancelled.settlement.refundDue) await match("refund");
    if (cancelled.settlement.recoveryDue) await match("recovery");
    if (cancelled.settlement.rightsPending) await run("review", "rightsReview");
    const result = await item(ref);
    assert.equal(result.settlement.stage, "cancelled");
    assert.equal(result.settlement.scheduled, 0);
    assert.equal(result.settlement.attempts.length, 2);
  } else throw Error("Unknown drill");
  console.log("PASS", ref, (await item(ref)).settlement.stage);
}
