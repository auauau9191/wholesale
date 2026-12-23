# Decisions

Each entry: the date, the decision, and why.

- **2026-11-20. Measure the baseline locally.** We measure a local production build with the real Supabase import, not the live site. The sandbox's network allowlist blocks the live URL and the third-party testers. It's the same code and data, but lab numbers miss CDN compression and field data, so we'll re-check against PageSpeed field data once the owner runs it.
- **2026-11-20. Keep the rebuild on a separate branch (`site-rebuild`) until each stage is approved.** Merging to `main` deploys to Cloudflare straight away.
- **2026-11-20. Footage stays labelled "Illustrative".** Stock or AI imagery must never be presented as our suppliers, hubs or staff. Trust is the product, so this is a rule, not a style.
- **2026-11-20. Priorities confirmed by owner.** Order: (1) hidden content and small errors, (2) trust and proof, (3) joining flow and analytics, (4) search and AI visibility, (5) security headers, (6) speed. The new visual system runs alongside all of them.
- **2026-11-20. Brand name "Lotwise", chosen by the owner.** The owner turned down Shelfproof because it doesn't say wholesale, and wanted something short. "Lot" is the wholesale unit you buy; "wise" is buying it after you've seen and held the sample. Target domain: `lotwise.com.au` (needs an ABN, still a placeholder), with `lotwise.com` as the fallback. Registry availability couldn't be checked from the sandbox. Risk: a Shopify app called Lotwise (lot and expiry tracking, by Blue Crate) exists. It's a different service, but the owner should run an IP Australia trademark search before buying the domain. "Wholesale System" stays as the working legal name until then.
- **2026-11-20. Scope: one system for the website and the member app.** Concepts and DESIGN.md cover the public site and the signed-in app (catalogue, product, samples, orders, console).
- **2026-11-20. Payments: Stripe.** Build for Stripe Checkout and Billing (A$60 for the first 3 months, then A$45 a month or A$450 a year), behind a switch that stays off until the owner connects a Stripe account. Manual activation stays as the fallback.
- **2026-11-20. Analytics: Cloudflare Web Analytics.** It's free and cookieless, so no consent banner is needed. Conversion events will go through a tiny first-party endpoint, because Cloudflare Web Analytics doesn't record custom events.
- **2026-11-20. Real-world proof stays as labelled placeholders.** This covers the ABN, address, contact details, photos, factory footage, inspection partner and reviews, until the owner supplies them.
- **2026-11-20. Privacy policy and terms: Claude drafts a starting point.** Each page is clearly marked as a draft for review by a qualified person before launch.
- **2026-11-20. Round 1 concepts rejected by the owner ("not creative enough").** Our own critique: all three used the same section template (hero, what-is, four steps, prices, FAQ) and only changed colour and type, and the empty placeholders made them look thin. Round 2 rules: each concept is built around one structural idea tied to the business; we use the licensed stock we already have (labelled "Illustrative") instead of blank boxes; every concept is prototyped in real HTML and checked in screenshots at 1440 and 390 before the owner sees it.
- **2026-11-20. Round 2 directions.** (1) Seam: the page split between China and Australia, with live local clocks, because standing on both sides of the trade is what we sell. (2) Docket: the landed-cost calculator is the hero and prints a docket with proof beside every line, because "what will it cost me?" is the buyer's first question. (3) Container: the site opens at container doors, because the lot arrives in one. Prototypes are in `docs/rebuild/concepts-r2/`; the editable versions are on the "Round 2" page of the Design artifact.
- **2026-11-20. Owner chose the Docket direction, without pink.** The ground is now carbon paper, and red is the printer's second colour, used only for totals and actions. The motion system has three actors (machine prints, team marks, you tear) and covers page transitions (View Transitions), Lottie marks, a WebGL sample (three.js 0.160, loaded only when it's near the screen), parallax and scroll-driven effects, all off under reduced motion. Prototype and notes: `docs/rebuild/docket-prototype/`.
- **2026-11-20. Plan approved (gate 3), with the defaults for its open decisions.** These are:
  - move to the Cloudflare Workers Paid plan before launch (the owner does this in the Cloudflare dashboard);
  - public category pages, with no per-product prices;
  - prices are GST-inclusive;
  - AI training crawlers are blocked and search crawlers allowed;
  - the owner and partner are Admins;
  - the first guides are landed cost, ChAFTA certificates, and MOQ and price tiers.
- **2026-11-20. Phase 0 build choices.**
  - Docket styles are scoped under `.dk` and loaded only by Docket pages, so the member app is untouched until phase 5.
  - The font is self-hosted as one 35 KB variable subset.
  - Lottie marks load on demand, and CSS overrides their stroke so the pen reads on both carbon and paper.
  - The printer keeps the old docket's content while it tears away.
  - CI runs page checks (7 widths, overflow, axe, links, console, complete-at-rest) and Lighthouse on mobile. Pages not rebuilt yet are reported but don't fail CI.

## 27 Nov 2026: Docket replaced by "Hold it before you buy the lot"
- **Why:** the owner rejected Docket as looking AI-made. Its tells: monospace everywhere, a dark ground with one accent, a receipt metaphor explained on the page, headings as questions, no real photography.
- **New direction:** a split stage. The fixed half is the sample you are holding (photographs, then the 3D jug and the lot behind it); the other half is a well-set reading column. Dealt by the tasteskill draw (`split-stage`, seed 233889690); the itinerary slip was redrawn to full-bleed verb panels because a slip repeats the rejected receipt.
- **Type:** STIX Two Text only, five sizes. **Colour:** kraft carton ground, carton-ink black, racking steel, a cool white field, hazard yellow on small things only. These colours come from the subject, not from the dealt forest and lime (lime on dark green is a known AI tell).
- **Motion:** four verbs from warehouse handling: lift, roll, stack, light. See `docs/rebuild/concepts-r3/MOTION.md`.
- **Gate:** the owner approves the prototype before DESIGN.md, the tokens and the phase 0 components are redone.

## 27 Nov 2026 (later): round 4, one material per moment
- The team approved the split-stage direction, especially the 3D motion and the simple colouring, and asked for richer materials and for scenes instead of feature lists.
- Each feature now has one moment and one material (see `docs/rebuild/concepts-r3/MOTION.md`). Colours stay in the palette, apart from a few scenes that each keep to a single hue of their own.
- The textures are generated by `gen-textures.py` in the palette. The impressionist "your shop" is painted from licensed stock and captioned as such.
- Grass texture was left out on purpose: it has no honest moment in the journey from factory to shelf.
- The motion grammar gained one use of light: focus, where things come clear (the fluted glass, and the ASCII to pixels to film in Visit).

## 20 Dec 2026 · Phase 5 member preview

- The release plan covers four operational phases. Use the rebuild's member work as the starting point for Phase 5 while the field rehearsal continues. The team console stays unchanged.
- The isolated preview follows the later 27 November split-stage decision. It reuses the local kraft, paper and graphite textures and a captioned illustrative warehouse photograph. It prefers STIX Two Text when installed and falls back to system serifs. No new font service is required.
- Keep the preview off by default. Require recorded evidence for signature and sample claims. Keep comparisons in memory and sample history read-only. See [Member preview](docs/member-preview.md) for the exact checks and exceptions.
- Keep member shipment history tied to the current buyer and the order's recorded revision. Use a restricted server lookup for reciprocal order and container links. No staff manifest access, live carrier integration or estimates of customer delivery are included.
- Treat supplier checks as recorded observations. Keep the account summary read-only, updates in the app and shortlists in memory while the commercial and publication decisions are outstanding.
- **2026-12-23. Use Round 4 on the live storefront.** The owner asked for the latest unpublished design. Round 4 is stored in the round 3 folder. A successful application build had continued to serve the previous homepage. Check the rendered headline, sample model, tier changes and full document navigation alongside the existing release checks.
- **2026-12-23. Extend Round 4 to every screen.** Use the same typography, printed stripe and materials in both builds. Keep search, sample balance and dispatch queues prominent. Offline field work packages its fonts and textures with the shell. Printed barcodes retain their physical measurements. Preserve the existing privacy, membership, publication and transaction controls.
