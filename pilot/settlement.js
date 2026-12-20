// Project a single order from its frozen quote and immutable event history.
// A scheduled supplier amount is not a receipt. Only matched evidence adds cash.
export function settlement({
  quote: q,
  events,
  accepted,
  active,
  localOrder,
  unmatched,
  disputes = 0,
  invoices = 0,
}) {
  const latest = (action) => events.findLast((e) => e.command.action === action);
  const has = (action) => !!latest(action);
  const sum = (name) =>
    events.reduce((total, e) => total + (e.command.action === name ? e.result.cents : 0), 0);
  // A payment can be split across verified records. No milestone advances
  // until the last cent of that specific obligation is accounted for.
  const outstanding = {
    deposit: q.deposit - sum("deposit"),
    balance: q.balance - sum("balance"),
    supplierDeposit: q.supplierDeposit - sum("supplierDeposit"),
    supplierBalance: q.supplierBalance - sum("supplierBalance"),
  };
  const paid = (kind) => outstanding[kind] === 0;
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
    : (paid("deposit") ? outstanding.supplierDeposit : 0) +
      (passed && paid("balance") ? outstanding.supplierBalance : 0);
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
  else if (latest("invoice")?.result.matched && !invoices) stage = "reconciled";
  else if (has("deliver")) {
    stage = latest("invoice")?.result.matched === false ? "variance" : "delivered";
    if (invoices && !unmatched && received === q.payable) allowed.finance.push("invoice");
  } else if (q.local) {
    stage = localOrder?.stage ?? "reconcile";
    if (stage === "shipped" && received === q.payable) allowed.ops.push("deliver");
  } else if (has("ship")) {
    stage = has("clear") ? "cleared" : "shipped";
    allowed.ops.push(has("clear") ? "deliver" : "clear");
  } else {
    allowed.review.push("cancel");
    if (!active) stage = "paused";
    else if (!paid("deposit")) {
      stage = "deposit";
      allowed.finance.push("deposit");
    } else {
      if (!paid("supplierDeposit") && !hold) allowed.finance.push("supplierDeposit");
      if (!has("manufacture")) {
        stage = "funded";
        allowed.ops.push("manufacture");
      } else if (hold) {
        stage = "failed";
        allowed.ops.push("correct");
      } else if (!passed) {
        stage = "inspection";
        allowed.review.push("inspect");
      } else if (!paid("balance")) {
        stage = "balance";
        allowed.finance.push("balance");
      } else if (!paid("supplierBalance")) {
        stage = "payout";
        if (paid("supplierDeposit") && received === q.payable) allowed.finance.push("supplierBalance");
      } else {
        stage = "ready";
        if (!unmatched) allowed.ops.push("ship");
      }
    }
  }
  if (invoices && cancelled) stage = "reconcile";
  if (unmatched) {
    // Keep the evidence-matching steps open while suspending fulfilment.
    allowed.ops = [];
    allowed.review = [];
    if (!allowed.finance.length) stage = "reconcile";
  }
  if (disputes) {
    stage = "disputed";
    for (const role of Object.keys(allowed)) allowed[role] = [];
  }
  return {
    stage,
    disputes,
    pendingInvoices: invoices,
    outstanding: accepted && !q.local && !cancelled ? outstanding : null,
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

export function expectedProof(action, ledger) {
  return {
    ...ledger.outstanding,
    refund: ledger.refundDue,
    recovery: ledger.recoveryDue,
  }[action];
}
