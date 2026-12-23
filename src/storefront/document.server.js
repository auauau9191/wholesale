import home from "./home.html?raw";
import listing from "./listing.html?raw";
import { showcase } from "@/lib/publicCatalogue.server";
import { today } from "@/lib/samples.server";
import { landedLines } from "@/lib/landedSheet";
import { toItems } from "@/services/paging";

const escape = (value) =>
  String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const aud = (amount) => "A$" + amount.toFixed(2);

// Round 4's illustration has its own assumptions. Never pass these to a sample,
// quote or order endpoint. Use the same per-line rounding as the member sheet.
const jug = {
  price_tiers: [
    { min_qty: 300, max_qty: 999, fob_usd: 3.15 },
    { min_qty: 1000, fob_usd: 2.7 },
  ],
  freight_aud_per_unit_estimate: 0.28,
  has_chafta_origin_cert: true,
};
const assumptions = { fx_usd_to_aud: 1.55, broker_fee_aud: 350, gst_rate: 0.1 };
const estimates = [300, 1000, 3000].map((qty) => {
  const L = landedLines(jug, assumptions, qty);
  return {
    qty,
    landed: L.landed,
    rows: [
      [`Goods, US$${L.fob.toFixed(2)} at ${L.fx}`, aud(L.goods)],
      ["Freight from Guangzhou", aud(L.freight)],
      ["Duty, assuming preferential treatment", aud(L.duty)],
      [`Broker, A$${L.brokerFee} across ${qty.toLocaleString("en-AU")}`, aud(L.broker)],
      [`GST, ${L.gstRate * 100}%`, aud(L.gst)],
      ["Landed", aud(L.landed)],
    ],
  };
});

function prices(settings) {
  const price = (v) =>
    typeof v === "number" && Number.isFinite(v) && v > 0
      ? "A$" + v.toLocaleString("en-AU", { maximumFractionDigits: 2 })
      : null;
  const starter = price(settings?.starter_quarter_price_aud);
  const monthly = price(settings?.monthly_price_aud);
  const annual = price(settings?.annual_price_aud);
  const sample = price(settings?.sample_fee_aud);
  const rate = settings?.supplier_commission_rate;
  return {
    starter: starter ?? "See plans",
    once: starter ? "once" : "",
    monthly: monthly ?? "See plans",
    month: monthly ? "a month" : "",
    renewal:
      monthly && annual
        ? `${monthly} a month, or ${annual} a year.`
        : "See current membership options when you join.",
    additional: sample
      ? `Additional samples cost ${sample} each.`
      : "Check your plan for additional sample fees.",
    commission:
      settings?.buyer_service_fee_rate === 0 && Number.isFinite(rate)
        ? `Suppliers pay us ${Number((rate * 100).toFixed(2))}%. Members pay no order fee.`
        : "Check the fees on your quote.",
  };
}

// Preserve the existing public catalogue example separately from the jug.
// The joined records and any document URLs must stay on the server.
function specification(example) {
  if (!example) return "";
  const { product, spec } = example;
  const rows =
    spec &&
    [
      ["Revision", spec.revision],
      ["Signed", spec.signed_date],
      ["Materials", spec.materials],
      ["Dimensions", spec.dimensions_mm],
      ["Weight (g)", spec.weight_g],
      ["Colour", spec.colour_pantone],
      ["Finish", spec.finish],
      ["Tolerances", spec.tolerances],
      ["Packaging", spec.packaging],
      ["Labelling", spec.labelling],
    ].filter(([, v]) => typeof v === "string" || typeof v === "number");
  const body = rows
    ? `<table><tbody>${rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${escape(v)}</td></tr>`).join("")}</tbody></table>`
    : "<p>A signed specification is unavailable for this product revision.</p>";
  return `<div class="spec"><div class="spec__head">
    <p>Catalogue example · ${escape(product.name)} · ${escape(product.product_id)}</p>
    <button class="btn" type="button" aria-controls="signed-spec" aria-expanded="false"><span>Spec sheet</span></button>
    </div><div id="signed-spec" hidden>${body}</div></div>`;
}

function documentHtml(isListing, settings, example) {
  const title = isListing ? "Milk jug, 600 ml · Lotwise" : "Lotwise · Hold it before you buy the lot";
  const link = (id) => (isListing ? "/" : "") + "#" + id;
  const header = `<header class="bar">
    <a class="word" href="/" aria-label="Lotwise, home">Lotwise</a>
    <nav aria-label="Main">
      <a class="link" href="/listing"${isListing ? ' aria-current="page"' : ""}>Products</a>
      <a class="link" href="${link("how")}">How it works</a>
      <a class="link" href="${link("pricing")}">Pricing</a>
      <a class="link" data-login href="/login">Sign in</a>
    </nav>
    <a class="btn btn--bar" href="/join"><span>Join</span></a>
  </header>`;
  const [small, medium, large] = estimates.map(({ landed }) => aud(landed));
  const fields = {
    header,
    small,
    medium,
    large,
    ...prices(settings),
    specification: specification(example),
    rows: estimates[0].rows.map(([key, value]) => `<tr><td>${key}</td><td>${value}</td></tr>`).join(""),
  };
  const body = (isListing ? listing : home).replace(/{{(\w+)}}/g, (_, key) => fields[key]);
  return `<!doctype html>
<html lang="en-AU"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  /* Register both documents before a blocking stylesheet or model can load. */
  @view-transition { navigation: auto; }
  @media (prefers-reduced-motion: reduce) { @view-transition { navigation: none; } }
</style>
<meta name="description" content="${isListing ? "Compare estimated landed costs for 300, 1,000 or 3,000 milk jugs in the Lotwise example listing." : "Try a sample in Australia and compare estimated landed costs before you order a wholesale run from China."}">
<meta name="theme-color" content="#c6a06d">
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<script>
  // Supabase email links issued before this release return to the root.
  // The application shell consumes the session on the same origin.
  if (/(?:^#|&)(?:access_token|error_description)=/.test(location.hash) || new URLSearchParams(location.search).has("code")) {
    location.replace("/join" + location.search + location.hash);
  }
</script>
<link rel="preload" href="/lotwise/fonts/stix-two-text-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/lotwise/fonts/stix-two-text-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/lotwise/site.css">
</head><body>
<a class="skip" href="#main">Skip to content</a>
${body}
<footer class="foot">
  <p>Wholesale you can hold first</p>
  <nav aria-label="Footer">
    <a class="link" href="/listing">Products</a>
    <a class="link" href="${link("how")}">How it works</a>
    <a class="link" href="${link("pricing")}">Pricing</a>
    <a class="link" href="${link("questions")}">Questions</a>
  </nav>
  <p class="r">© 2026 Lotwise</p>
  <nav class="foot__help" aria-label="Lotwise help"><a href="/install">Install Lotwise</a><a href="/support">Support</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/delete-account">Delete account</a></nav>
  <div class="foot__word" aria-hidden="true"><span>Lotwise</span><canvas></canvas></div>
  <p class="foot__note">The name above is drawn in 3,000 dots, one for each unit in a large run. Move across it.</p>
</footer>
<script type="application/json" id="estimates">${JSON.stringify(estimates).replaceAll("<", "\\u003c")}</script>
<script src="/lotwise/vendor/lottie_light.min.js" defer></script>
<script defer src="/install.js"></script>
<script src="/lotwise/site.js" type="module"></script>
<script src="/lotwise/scenes.js" type="module"></script>
</body></html>`;
}

// Standalone documents keep the storefront's full-bleed styles and animation
// lifecycle separate from the member app. Request middleware owns the DB client.
export async function storefront({ context, request }) {
  const isListing = new URL(request.url).pathname.replace(/\/$/, "") === "/listing";
  let settings, example;
  if (!isListing && request.method !== "HEAD") {
    const { entities } = context.getBase44().asServiceRole;
    try {
      settings = toItems(await entities.AppSettings.list({ limit: 1 }))[0];
      example = await showcase(entities, "PC-CN014-0087", today());
    } catch {
      console.warn("Storefront catalogue unavailable. Only the illustrative listing can be shown.");
    }
  }
  return new Response(request.method === "HEAD" ? null : documentHtml(isListing, settings, example), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}
