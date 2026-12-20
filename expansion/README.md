# Phase 4 launch catalogue

This branch builds on the Phase 3 pilot. It has two separate changes.

- The existing member app keeps its existing permissions and catalogue. Category membership is applied in the database before paging. Browse, category and supplier reads follow all result pages, including sample units. Callers can still request a smaller total. A missing or repeated cursor fails the read instead of silently reporting a partial count.
- The field app adds a separate, online-only **Launch catalogue** for staff simulations in English and Turkish. It never publishes to the member app. The feature is off by default. No hosted bindings, accounts or source feeds are configured by this change.

## Member sample availability

The daily sweep updates shelf flags only for products. A live listing remains discoverable when its only unit is a sealed master. The `unavailable` result counts live listings with no sendable units at active hubs on that run. Previously hidden products remain hidden. Staff can also set `sample_unavailable` manually, so there is no reliable automatic way to distinguish those holds from old sweep results. Reconcile them individually before any relisting.

Eligibility reads every page of a member's sample requests and every page of matching in-stock units. Member sample counts exclude inactive hubs and masters. While stock is loading or unavailable, the supplier page distinguishes an unknown count from zero. An explicit colour must match at an active hub. If no colour is requested, the first eligible unit in hub order can still be offered. Fee, sample unlock and credit policies are unchanged. Legacy reservation concurrency and the wider payment path still need independent release checks.

## What appears in the rehearsal

A trusted selection must link an active partner to the accepted visit and a current signed warehouse specification. Category and product details come from the accepted record. A supplier can appear in multiple categories. Each supplier has at most one active selection per normalised model. A superseding revision needs fresh selection.

The launch target is 40 categories, 120 distinct suppliers and at least 360 selected products. Coverage counts categories with at least three suppliers that each have at least three selected models in that category. Check the distinct supplier and product totals separately. Cross-listing alone cannot establish the network size. Totals describe catalogue selection, not physical receipts.

Stock is read from warehouse positions across both hubs. Ready units, free samples and incoming units are separate. Protected masters, incoming deliveries and units awaiting quality checks cannot increase ready stock. China direct ordering and sample requests have separate eligibility flags. These labels do not place orders, reserve units or grant credits.

## Who can do what

The local harness installs both optional migrations in order after the field and warehouse schemas. Both `FIELD_WAREHOUSE=1` and `FIELD_EXPANSION=1` are required. It grants the non-login role `lotwise_expansion_access` to its disposable Worker role. Each active staff identity also needs an explicit assignment in `expansion.access`.

| Simulated role | Scope |
| --- | --- |
| Buyer | Browse selections, inspect permitted evidence and save a private shortlist with versioned notes. Removing an item clears the note. Manage private plans separately. |
| Supplier | View one assigned active partner's products and submit proposed profile or product text, or request a specification change. |
| Review | Requires the field reviewer role. Inspect coverage and demand, approve or return copy, and refer or return specification changes. Compare original purchase batches and recommend a stock action. Authors cannot review their own submissions. |
| Management | A reviewer with a separate entry in `expansion.managers` can accept or return another reviewer's stock proposal. This grants no payment or ordering authority. |

The Worker enforces identity and partner boundaries. The shared database role can read the underlying rows. Never give it to a browser, member or supplier. These identities are staff stand-ins with field access. Real external users need separately scoped authentication and an access review.

Approval of a supplier update changes only the displayed copy. The reviewer must check the text for unverified claims, terms and private information. A referral records the need for new verification. It cannot issue a new signed specification or change prices, payments or inventory. The API serialises conflicting edits and preserves proposal and decision history.

## Buyer plans and custom products

From a product, choose **Open private plan**. Compare up to two sets of assumptions, draft a custom product brief, or do both. **My plans** reopens saved work independently of the shortlist. The API binds the owner to the authenticated staff identity. A new save checks the version and current signed selection. An obsolete plan stays readable and can be cleared. Clearing removes plan contents and retains the owner, revision, timestamp and version to reject stale writes.

Enter AUD amounts on a consistent basis. The server calculates in integer cents. Opening cash includes every unit purchased at its entered landed cost plus the one-off amount. The cash result subtracts opening cash and per-sale expenses from expected receipts. Unsold units contribute no receipts. Break-even rounds required sales up to whole units and shows when that quantity is impossible. This is a private planning exercise with no market price defaults or connection to checkout.

A brief can cover private label, packaging, variants, OEM or ODM. Rights, confidentiality, dates, minimum quantity and signed design references are user-entered notes. Recording a reference establishes no rights, verifies no signature and sends nothing to a supplier.

## Reviewing stock

Choose **Compare batches** on a product. Each original purchase carries its opening costs once. Transfers and partial receipts retain the original batch link. Allocated quantities show how the original units split between locations. Check ready, held, incoming and QC status separately. The planned margin uses the warehouse investment calculation for a full sell-through. Missing costs stay unknown. Net shipped units require verified receipts, dated shipment evidence and at least five distinct buyers per purchase. Returns under inspection, quarantined returns and restocked quantities are deducted.

A reviewer can propose retention, restocking with a quantity, or rotation during a weekly, monthly or seasonal review. An optional contact record includes an offer reference, terms and response time in calendar days. Review periods are labels for manual reviews. No scheduled messages run. **Stock reviews** puts pending entries first. A separate manager checks the captured batch evidence before deciding. If the selection disappears or the displayed figures change, the manager can only return the proposal. Request identifiers protect retries. A decision records a rehearsal outcome and never orders stock, edits listings or moves inventory.

## Evidence and provisional test rules

- Only trusted fixtures supply sources, permissions, observations and requests. Each observation needs a current permission for its purpose, an exact specification and an eligible basis. Revocation or expiry removes the evidence on the next read. Workspaces do not scrape sites, send messages or import market data.
- The example price range needs two current sources for a single matching unit delivered to postcode 4000 in AUD including GST. Each source contributes its latest eligible observation. This illustration has no connection to payable quotes.
- A saved item gets an in-app alert on refresh if a permitted Australian weekly search index rises against the previous week. It is a search signal only. There is no sales forecast or automatic sourcing action.
- Demand measures requests. One linked order can satisfy one request for the same buyer and specification, with a shipment event at or after the request. The reviewer sees no counts if there are fewer than five distinct buyers in total or in either non-empty subgroup. This threshold is provisional. The fixture has 30 requests, 10 matched shipments and 20 unmet requests.

## Reproduce the checks locally

Use Node 24, installed project dependencies, Playwright Chromium and WebKit, and an **empty disposable PostgreSQL cluster on loopback**. The harness creates and removes schemas, roles and databases. It needs matching `pg_dump` and `pg_restore` on PATH. Run these checks sequentially. Replace the example port with your disposable server's port.

```sh
export FIELD_TEST_DB=postgresql://postgres@127.0.0.1:55455/postgres
npm run lint
npm run test:unit
npm run build
node scripts/qa/expansion-member.mjs
npm run test:expansion
node scripts/qa/field.mjs --wrangler --restore
node scripts/qa/field.mjs --wrangler --expansion-only --webkit
```

The member browser test uses synthetic API responses, local assets and fallback fonts, plus a disposable database for the public homepage link. It opens the last category, counts all three suppliers and checks a separate 362-unit fixture with 360 sendable units, one protected master and one unit at an inactive hub. The integrated test exercises the member query implementation against PostgreSQL, reads 360 distinct selections over 30 pages, checks concurrent decisions and isolation, and restores the field, warehouse, pilot and expansion schemas. The disabled run verifies the expansion route is unavailable.

For the responsive and accessibility checks, serve the saved synthetic views alongside the matching field build in a temporary directory. The member test runs its own equivalent check. Keep all test pages outside deployment assets.

```sh
preview=$(mktemp -d)
cp -R dist/field/. "$preview/"
cp qa-report/field/expansion-*.html "$preview/"
python3 -m http.server 4197 --bind 127.0.0.1 --directory "$preview" &
server=$!
trap 'kill "$server"' EXIT
node scripts/qa/check.mjs --base http://127.0.0.1:4197 \
  --paths /,/expansion-home.html,/expansion-last.html,/expansion-research.html,/expansion-turkish.html,/expansion-shortlist.html,/expansion-demand.html,/expansion-propose.html,/expansion-review.html,/expansion-cash.html,/expansion-brief-tr.html,/expansion-plans.html,/expansion-batches.html,/expansion-queue.html,/expansion-decision-tr.html \
  --out qa-report/gate-expansion
```

Before broader use, verify actual selections and receipts, assign independent reviewers, agree on source rights and comparison rules, and test the identity boundary with real account types in isolation. Market licences, membership entitlements and commercial terms are still open. Local fixtures cannot establish physical stock, field readiness or authority to transact.
