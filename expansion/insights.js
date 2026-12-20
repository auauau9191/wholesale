// Inputs are already scoped in SQL to the exact signed specification,
// permitted market, basis and rights period. One current record per source.
export function research(observations) {
  const prices = observations.filter((o) => o.purpose === "price");
  const values = prices.map((o) => o.price_cents);
  const trends = observations
    .filter((o) => o.purpose === "trend")
    .map((o) => ({
      ...o,
      movement:
        o.current_week > o.previous_week ? "rising" : o.current_week < o.previous_week ? "falling" : "flat",
    }));
  return {
    range: values.length < 2 ? null : { low: Math.min(...values), high: Math.max(...values) },
    prices,
    trends,
  };
}

// This counts demand for a specific signed product, not retail sales.
// Suppress both totals and complements if either non-empty cohort is small.
export function demandSummary({ requests, served, buyers, served_buyers, waiting_buyers }) {
  if (buyers < 5 || [served_buyers, waiting_buyers].some((n) => n > 0 && n < 5)) return null;
  return { requests, served, unmet: requests - served };
}

export function availability({ ready, samples, incoming, direct, request_sample }) {
  return [
    ready > 0 && "ready",
    samples > 0 && "samples",
    direct && "direct",
    request_sample && "request",
    incoming > 0 && "incoming",
  ].filter(Boolean);
}
