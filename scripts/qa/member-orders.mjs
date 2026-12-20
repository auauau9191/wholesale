import assert from "node:assert/strict";

export async function seedOrders(insert, user) {
  const events = [
    "deposit_pending",
    "deposit_received",
    "inspection_booked",
    "inspection_failed",
    "inspection_booked",
    "inspection_passed",
    "balance_received",
    "shipped",
  ];
  const base = {
    user_email: user.email,
    order_no: "WS-1042",
    product_id: "P1",
    supplier_code: "S1",
    spec_revision: "R1",
    quantity: 1500,
    created_date: "2025-05-01T10:00:00Z",
    status: "shipped",
    delivery_route: "via_BNE",
    container_no: "CNT-42",
    colour: "Forest",
    approved_unit_id: "PRIVATE",
    deposit_aud: 2345,
    total_aud: 12345,
    inspection_report_url: "https://example.test/PRIVATE",
    is_demo: false,
    timeline: events.map((status, i) => ({
      status,
      at: "2025-05-0" + (i + 1) + "T10:00:00Z",
      note: "PRIVATE",
    })),
  };
  const older = Array.from({ length: 103 }, (_, i) => ({
    ...base,
    order_no: "WS-" + (2000 + i),
    created_date: new Date(Date.UTC(2024, 0, 1 + i)).toISOString(),
    status: "delivered",
    container_no: null,
    product_id: i === 0 ? "ARCHIVED" : "P2",
    timeline: [],
  }));
  const special = [
    ["WS-1041", "inspection_booked", null],
    ["WS-1040", "cancelled", "CANCELLED"],
    ["WS-1039", "shipped", "WRONG-HUB"],
    ["WS-1038", "shipped", "ONE-WAY"],
    ["WS-1037", "shipped", "AMBIGUOUS"],
    ["WS-1036", "shipped", "DEMO-CONTAINER"],
    ["WS-1035", "shipped", "DUPLICATE"],
    ["WS-1034", "shipped", "SAMPLE"],
    ["WS-1033", "shipped", "CNT-33"],
    ["WS-1032", "shipped", "DIRECT"],
  ].map(([order_no, status, container_no], i) => ({
    ...base,
    order_no,
    status,
    container_no,
    created_date: new Date(Date.UTC(2025, 3, 30 - i)).toISOString(),
    product_id: "P" + (i + 2),
    supplier_code: "S" + Math.ceil((i + 2) / 3),
    delivery_route: order_no === "WS-1032" ? "direct" : "via_BNE",
    timeline: [],
  }));
  await insert("Order", [
    base,
    ...special,
    ...older,
    { ...base, order_no: "OTHER-USER", user_email: "other@example.test" },
    { ...base, order_no: "WS-1035", user_email: "other@example.test" },
    { ...base, order_no: "DEMO-ORDER", is_demo: true },
  ]);
  const freight = {
    container_no: "CNT-42",
    kind: "order_lcl",
    order_nos: ["WS-1042", "OTHER-USER"],
    status: "at_sea",
    destination_hub: "BNE",
    etd: "2025-05-08",
    eta: "2025-05-28",
    notes: "PRIVATE",
    broker_ref: "PRIVATE",
    unit_ids: ["PRIVATE"],
    is_demo: false,
  };
  const leg = (container_no, number, patch = {}) => ({
    ...freight,
    container_no,
    order_nos: [number],
    ...patch,
  });
  await insert("Container", [
    freight,
    leg("WRONG-HUB", "WS-1039", { destination_hub: "SYD" }),
    leg("ONE-WAY", "ANOTHER"),
    leg("AMBIGUOUS", "WS-1037"),
    leg("AMBIGUOUS", "WS-1037"),
    leg("DEMO-CONTAINER", "WS-1036", { is_demo: true }),
    leg("DUPLICATE", "WS-1035"),
    leg("SAMPLE", "WS-1034", { kind: "sample_consolidation" }),
    leg("CANCELLED", "WS-1040"),
    leg("DIRECT", "WS-1032"),
    leg("CNT-33", "WS-1033", { status: "cleared", kind: "order_fcl" }),
  ]);
}

export async function verifyOrders(api) {
  const target = api + "?section=orders&user_email=other@example.test&order_no=OTHER-USER";
  assert.equal((await fetch(target)).status, 401);
  const response = await fetch(target, { headers: { authorization: "Bearer local-test" } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /private, no-store/);
  const data = await response.json();
  assert.equal(data.orders.length, 114);
  assert.equal(data.trackingUnavailable, false);
  assert.deepEqual(
    data.orders.filter((o) => o.shipment).map((o) => o.shipment.reference),
    ["CNT-42", "CNT-33"],
  );
  assert.equal(data.orders[0].shipment.label, "At sea");
  assert.equal(data.orders[0].shipment.estimatePassed, true);
  assert.equal(data.orders.find((o) => o.number === "WS-1033").shipment.eta, null);
  assert.equal(data.orders.at(-1).productId, "ARCHIVED");
  assert.doesNotMatch(
    JSON.stringify(data),
    /OTHER-USER|PRIVATE|DEMO|example.test|commission|report_url|total_aud|deposit_aud|unit_ids|broker_ref|user_email|order_nos/,
  );
  // The preview does not open the underlying staff entity for normal members.
  const raw = await fetch(new URL("/api/db", api), {
    method: "POST",
    headers: { authorization: "Bearer local-test", "content-type": "application/json" },
    body: JSON.stringify({ entity: "Container", op: "filter", args: [{}, { limit: 10 }] }),
  });
  assert.deepEqual((await raw.json()).data.items, []);
}

export async function exerciseOrders(page, capture, { link, visible, button }) {
  await link("Orders").click();
  await visible("1–10 of 114 orders");
  await capture("orders");
  await button("Next →").click();
  await visible("11–20 of 114 orders");
  await page.getByRole("searchbox").fill("ARCHIVED");
  await link("WS-2000").click();
  await visible("No dated events are recorded yet.");
  await link("← All orders").click();
  await visible("1–1 of 1 order");
  await button("Clear filters").click();
  await page.getByRole("combobox", { name: "Order status" }).selectOption("shipping");
  await page.getByRole("searchbox").fill("CNT-42");
  await visible("1–1 of 1 order");
  await link("WS-1042").click();
  await visible("At sea");
  await visible("R1");
  await visible("28 May 2025");
  assert.equal(await page.getByText("Inspection booked", { exact: true }).count(), 2);
  await capture("tracking");
  await page.goBack();
  await visible("1–1 of 1 order");
  await button("Clear filters").click();
  await link("WS-1040").click();
  await visible("This order is cancelled. There is no active delivery estimate.");
  assert.equal(await page.getByText("At sea", { exact: true }).count(), 0);
  await link("← All orders").click();
  await link("WS-1033").click();
  await visible("Customs cleared");
  assert.equal(await page.getByText("Delivered", { exact: true }).count(), 0);
  await page.goto(new URL("/member-preview?view=order&id=OTHER-USER", page.url()).href);
  await visible("Order unavailable");
  await link("← All orders").click();
  await visible("1–10 of 114 orders");
}
