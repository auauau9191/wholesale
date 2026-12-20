// Project a single order from its frozen quote and immutable event history.
// A scheduled supplier amount is not a receipt. Only matched evidence adds cash.
export function settlement({ quote: q, events, accepted, active, localOrder, unmatched }) {
  const latest = (action) => events.findLast((e) => e.command.action === action);
  const has = (action) => !!latest(action);
  const sum = (name) => latest(name)?.result.cents ?? 0;
  const received = q.local ? (localOrder?.funded ? q.payable : 0) : sum("deposit") + sum("balance");
  const sent = sum("supplierDeposit") + sum("supplierBalance");
  const refunded = sum("refund"),
    recovered = sum("recovery");
  const cancelled = has("cancel");
  const attempts = events
    .filter((e) => e.command.action === "inspect")
    .map((e) => ({
      attempt: e.result.attempt,
      report: e.command.report,
      outcome: e.command.outcome,
      at: e.recorded_at,
    }));
  const passed = attempts.at(-1)?.outcome === "pass";
  const hold = attempts.at(-1)?.outcome === "fail" && (latest("correct")?.seq ?? 0) < latest("inspect").seq;
  const rightsPending = cancelled && received > 0 && !has("rightsReview");
  const refundDue = cancelled ? received - refunded : 0;
  const recoveryDue = cancelled ? sent - recovered : 0;
  const voided = cancelled ? (latest("cancel").result.voided ?? 0) : 0;
  const scheduled = cancelled
    ? 0
    : (has("deposit") && !has("supplierDeposit") ? q.supplierDeposit : 0) +
      (passed && has("balance") && !has("supplierBalance") ? q.supplierBalance : 0);
  const allowed = { buyer: [], review: [], ops: [], finance: [] };
  let stage;
  if (!accepted) {
    stage = q.issues.length ? "estimate" : "offered";
    if (q.issues.length === 1 && q.issues[0] === "limit") allowed.review.push("approveRate");
    if (!q.issues.length) allowed.buyer.push("accept");
  } else if (cancelled) {
    stage = refundDue || recoveryDue || rightsPending ? "cancelling" : "cancelled";
    if (refundDue) allowed.finance.push("refund");
    if (recoveryDue) allowed.finance.push("recovery");
    if (rightsPending) allowed.review.push("rightsReview");
  } else if (q.local && localOrder?.returned) stage = "reconcile";
  else if (latest("invoice")?.result.matched) stage = "reconciled";
  else if (has("deliver")) {
    stage = has("invoice") ? "variance" : "delivered";
    if (!unmatched && received === q.payable) allowed.finance.push("invoice");
  } else if (q.local) {
    stage = localOrder?.stage ?? "reconcile";
    if (stage === "shipped" && received === q.payable) allowed.ops.push("deliver");
  } else if (has("ship")) {
    stage = has("clear") ? "cleared" : "shipped";
    allowed.ops.push(has("clear") ? "deliver" : "clear");
  } else {
    allowed.review.push("cancel");
    if (!has("deposit")) {
      stage = "deposit";
      if (active) allowed.finance.push("deposit");
    } else if (!active) stage = "paused";
    else {
      if (!has("supplierDeposit") && !hold) allowed.finance.push("supplierDeposit");
      if (!has("manufacture")) {
        stage = "funded";
        allowed.ops.push("manufacture");
      } else if (hold) {
        stage = "failed";
        allowed.ops.push("correct");
      } else if (!passed) {
        stage = "inspection";
        allowed.review.push("inspect");
      } else if (!has("balance")) {
        stage = "balance";
        allowed.finance.push("balance");
      } else if (!has("supplierBalance")) {
        stage = "payout";
        if (has("supplierDeposit") && received === q.payable) allowed.finance.push("supplierBalance");
      } else {
        stage = "ready";
        if (!unmatched) allowed.ops.push("ship");
      }
    }
  }
  if (unmatched && ["reconciled", "cancelled"].includes(stage)) stage = "reconcile";
  return {
    stage,
    allowed,
    attempts,
    received,
    sent,
    scheduled,
    voided,
    refunded,
    recovered,
    refundDue,
    recoveryDue,
    rightsPending,
    unmatched,
    remaining: accepted && !cancelled ? q.payable - received : null,
  };
}

export function expectedProof(action, q, ledger) {
  return {
    deposit: q.deposit,
    balance: q.balance,
    supplierDeposit: q.supplierDeposit,
    supplierBalance: q.supplierBalance,
    refund: ledger.refundDue,
    recovery: ledger.recoveryDue,
  }[action];
}
