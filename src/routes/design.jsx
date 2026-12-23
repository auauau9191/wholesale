import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { landedLines } from "@/lib/landedSheet";
import { AbnField } from "@/components/docket/Field";

export const Route = createFileRoute("/design")({
  head: () => ({
    meta: [
      { title: "Design guide · Lotwise" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: DesignPage,
});

// Example rows from the demo import (supabase/import.sql, is_demo = true)
const SETTINGS = {
  fx_usd_to_aud: 1.55,
  broker_fee_aud: 350,
  gst_rate: 0.1,
  default_duty_rate_no_origin_cert: 0.05,
  inspection_fee_aud: 470,
  deposit_rate: 0.3,
};
const PRODUCTS = [
  {
    product_id: "CF-CN208-0385",
    name: "Milk jug, 600 ml",
    cat: "Café supplies",
    moq: 300,
    incoterm_port: "FOB Guangzhou",
    freight_aud_per_unit_estimate: 0.28,
    has_chafta_origin_cert: true,
    price_tiers: [
      { min_qty: 300, max_qty: 999, fob_usd: 3.15 },
      { min_qty: 1000, max_qty: null, fob_usd: 2.7 },
    ],
    qtys: [300, 1000, 3000],
    supplier: {
      supplier_code: "CN208",
      verification_score: 74,
      filmed_date: "2026-04-12",
    },
  },
  {
    product_id: "BG-CN118-0252",
    name: "Everyday backpack, 22 L",
    cat: "Bags and backpacks",
    moq: 300,
    incoterm_port: "FOB Xiamen",
    freight_aud_per_unit_estimate: 0.52,
    has_chafta_origin_cert: true,
    price_tiers: [
      { min_qty: 300, max_qty: 999, fob_usd: 7.8 },
      { min_qty: 1000, max_qty: null, fob_usd: 6.75 },
    ],
    qtys: [300, 1000, 3000],
  },
  {
    product_id: "PT-CN187-0356",
    name: "Adjustable dog harness",
    cat: "Pet accessories",
    moq: 500,
    incoterm_port: "FOB Shanghai",
    freight_aud_per_unit_estimate: 0.19,
    has_chafta_origin_cert: true,
    price_tiers: [
      { min_qty: 500, max_qty: 1999, fob_usd: 2.48 },
      { min_qty: 2000, max_qty: null, fob_usd: 2.12 },
    ],
    qtys: [500, 2000, 5000],
  },
  {
    product_id: "HW-CN101-0231",
    name: "Stoneware mug, 320 ml",
    cat: "Homewares and kitchen",
    moq: 500,
    incoterm_port: "FOB Shantou",
    freight_aud_per_unit_estimate: 0.31,
    has_chafta_origin_cert: true,
    price_tiers: [
      { min_qty: 500, max_qty: 1999, fob_usd: 1.86 },
      { min_qty: 2000, max_qty: null, fob_usd: 1.52 },
    ],
    qtys: [500, 2000, 5000],
  },
];

const materials = [
  ["Kraft", "#c6a06d", "Navigation and introductions"],
  ["Graphite", "#24282b", "Account balances and actions"],
  ["Paper", "#eef0f0", "Forms and working data"],
  ["Stripe", "#ffd400", "Section boundaries"],
];

function DesignPage() {
  const [product, select] = useState(PRODUCTS[0]);
  const [index, change] = useState(1);
  const [abn, setAbn] = useState("");
  const [yearly, setYearly] = useState(false);
  const [show, details] = useState(true);
  const qty = product.qtys[index];
  const costs = landedLines(product, SETTINGS, qty);
  const lines = [
    ["Product", costs.goods],
    ["Sea freight", costs.freight],
    ["Duty", costs.duty],
    ["Broker and port", costs.broker],
    ["GST", costs.gst],
    ["Per unit", costs.landed],
  ];
  return (
    <main className="lw-guide">
      <header>
        <a href="/" className="lw-word">
          Lotwise
        </a>
        <a href="/listing">Example listing →</a>
      </header>
      <section>
        <h1>Design guide</h1>
        <p>
          Round 4 uses STIX Two Text throughout Lotwise. Headings use regular
          weight, actions use semibold, and prices align in columns.
        </p>
        <ul>
          {materials.map(([name, colour, usage]) => (
            <li key={name}>
              <div
                style={{ background: "var(--" + name.toLowerCase() + ")" }}
              />
              <strong>
                {name} · {colour}
              </strong>
              <p>{usage}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="lw-demo">
        <div>
          <h2>Pricing example</h2>
          <p>
            Choose a product and quantity to see the estimated cost per unit.
            All examples use demonstration data.
          </p>
          <label>
            Product
            <select
              value={product.product_id}
              onChange={(e) =>
                select(PRODUCTS.find((p) => p.product_id === e.target.value))
              }
            >
              {PRODUCTS.map((p) => (
                <option key={p.product_id} value={p.product_id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend>Units</legend>
            {product.qtys.map((q, i) => (
              <button
                key={q}
                type="button"
                aria-pressed={i === index}
                onClick={() => change(i)}
              >
                {q.toLocaleString("en-AU")}
              </button>
            ))}
          </fieldset>
        </div>
        <div className="lw-estimate" aria-live="polite">
          <h3>{product.name}</h3>
          <button
            type="button"
            aria-expanded={show}
            onClick={() => details(!show)}
          >
            {show ? "Hide" : "Show"} breakdown
          </button>
          <dl>
            {(show ? lines : lines.slice(-1)).map(([label, amount]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>A${amount.toFixed(2)}</dd>
              </div>
            ))}
          </dl>
          <p>
            {qty.toLocaleString("en-AU")} units · A$
            {(qty * costs.landed).toFixed(2)} before inspection
          </p>
        </div>
      </section>
      <section className="lw-demo">
        <div>
          <h2>Membership form</h2>
          <p>
            Test the local format check with a sample ABN. Nothing is submitted.
          </p>
          <AbnField value={abn} onChange={setAbn} help="Enter 11 digits." />
        </div>
        <div>
          <fieldset>
            <legend>Example billing cycle</legend>
            <button
              type="button"
              aria-pressed={!yearly}
              onClick={() => setYearly(false)}
            >
              Monthly
            </button>
            <button
              type="button"
              aria-pressed={yearly}
              onClick={() => setYearly(true)}
            >
              Yearly
            </button>
          </fieldset>
          <p aria-live="polite">
            After the first three months,{" "}
            {yearly ? "A$450 per year" : "A$45 per month"}.
          </p>
        </div>
      </section>
    </main>
  );
}
