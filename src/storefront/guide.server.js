import { landedLines } from "@/lib/landedSheet";
import workspaceCss from "@/styles/workspace.css?url";
import abn from "@/lib/abn.js?raw";
import controls from "./guide.js?raw";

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

// The guide is public, contains only fixed examples, and needs no session or app hydration.
const estimates = PRODUCTS.map((product) =>
  product.qtys.map((qty) => {
    const c = landedLines(product, SETTINGS, qty);
    return {
      qty: qty.toLocaleString("en-AU"),
      costs: [c.goods, c.freight, c.duty, c.broker, c.gst, c.landed].map(
        (n) => "A$" + n.toFixed(2),
      ),
      total: "A$" + (c.landed * qty).toFixed(2),
    };
  }),
);
const initial = estimates[0][1];
const labels = [
  "Product",
  "Sea freight",
  "Duty",
  "Broker and port",
  "GST",
  "Per unit",
];
const documentHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="theme-color" content="#c6a06d">
  <meta name="robots" content="noindex, nofollow">
  <meta name="description" content="Lotwise materials, typography and interactive examples for the catalogue and accounts.">
  <title>Design guide · Lotwise</title>
  <link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
  <link rel="preload" as="image" href="/lotwise/tex/kraft.png" fetchpriority="high">
  <style>
    /* Only the base rules needed by this document. Shared components use workspace.css. */
    * { box-sizing: border-box; margin: 0; padding: 0; border: 0 solid; }
    html { -webkit-text-size-adjust: 100%; }
    body {
      font: 400 1rem/1.5 "STIX Two Text", Georgia, serif;
      font-feature-settings: "cv05" 1;
      -webkit-font-smoothing: antialiased;
      background: #eef0f0;
    }
    h1, h2, h3, button, input, select { font: inherit; font-feature-settings: inherit; }
    a { color: inherit; text-decoration: none; }
    ul { list-style: none; }
    button { cursor: pointer; }
    ::selection { background: #ffd400; color: #15130f; }
  </style>
  <link rel="stylesheet" href="${workspaceCss}">
</head>
<body>
<main class="lw-guide">
  <header>
    <a href="/" class="lw-word">Lotwise</a>
    <a href="/listing">Example listing →</a>
  </header>
  <section>
    <h1>Design guide</h1>
    <p>Round 4 uses STIX Two Text throughout Lotwise. Headings use regular weight, actions use semibold, and prices align in columns.</p>
    <ul>
      ${materials
        .map(
          ([name, colour, usage]) => `<li>
        <div style="background:var(--${name.toLowerCase()})"></div>
        <strong>${name} · ${colour}</strong>
        <p>${usage}</p>
      </li>`,
        )
        .join("")}
    </ul>
  </section>
  <section class="lw-demo">
    <div>
      <h2>Pricing example</h2>
      <p>Choose a product and quantity to see the estimated cost per unit. All examples use demonstration data.</p>
      <label>Product
        <select id="example">${PRODUCTS.map((p) => `<option>${p.name}</option>`).join("")}</select>
      </label>
      <fieldset id="quantities">
        <legend>Units</legend>
        ${estimates[0].map((entry, i) => `<button type="button" aria-pressed="${i === 1}">${entry.qty}</button>`).join("")}
      </fieldset>
    </div>
    <div class="lw-estimate" aria-live="polite">
      <h3>${PRODUCTS[0].name}</h3>
      <button type="button" id="breakdown" aria-expanded="true">Hide breakdown</button>
      <dl>${labels.map((label, i) => `<div><dt>${label}</dt><dd>${initial.costs[i]}</dd></div>`).join("")}</dl>
      <p id="total">${initial.qty} units · ${initial.total} before inspection</p>
    </div>
  </section>
  <section class="lw-demo">
    <div>
      <h2>Membership form</h2>
      <p>Test the local format check with a sample ABN. Nothing is submitted.</p>
      <label for="abn">ABN</label>
      <input id="abn" inputmode="numeric" autocomplete="off" placeholder="11 digits" maxlength="14" aria-describedby="format">
      <p id="format" aria-live="polite">Enter 11 digits.</p>
    </div>
    <div>
      <fieldset id="billing">
        <legend>Example billing cycle</legend>
        <button type="button" aria-pressed="true">Monthly</button><button type="button" aria-pressed="false">Yearly</button>
      </fieldset>
      <p id="cycle" aria-live="polite">After the first three months, A$45 per month.</p>
    </div>
  </section>
</main>
<script type="application/json" id="estimates">${JSON.stringify(estimates)}</script>
<script type="module">${abn}\n${controls}</script>
</body></html>`;

export function guide({ request }) {
  return new Response(request.method === "HEAD" ? null : documentHtml, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
