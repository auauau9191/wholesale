# Phase 4 launch catalogue

This branch builds on the Phase 3 pilot. It has two separate changes.

- The existing member app keeps its existing permissions and catalogue. Category membership is applied in the database before paging. Browse, category and supplier reads follow all result pages, including sample units. Callers can still request a smaller total. A missing or repeated cursor fails the read instead of silently reporting a partial count.
- The field app adds a separate, online-only **Launch catalogue** for staff simulations in English and Turkish. It never publishes to the member app. The feature is off by default. No hosted bindings, accounts or source feeds are configured by this change.

## What appears in the rehearsal

A trusted selection must link an active partner to the accepted visit and a current signed warehouse specification. Category and product details come from the accepted record. A supplier can appear in multiple categories. Each supplier has at most one active selection per normalised model. A superseding revision needs fresh selection.

The launch target is 40 categories, 120 distinct suppliers and at least 360 selected products. Coverage counts categories with at least three suppliers that each have at least three selected models in that category. Check the distinct supplier and product totals separately. Cross-listing alone cannot establish the network size. Totals describe catalogue selection, not physical receipts.

Stock is read from warehouse positions across both hubs. Ready units, free samples and incoming units are separate. Protected masters, incoming deliveries and units awaiting quality checks cannot increase ready stock. China direct ordering and sample requests have separate eligibility flags. These labels do not place orders, reserve units or grant credits.

## Who can do what

The local harness installs the optional migration after the field and warehouse schemas. Both `FIELD_WAREHOUSE=1` and `FIELD_EXPANSION=1` are required. It grants the non-login role `lotwise_expansion_access` to its disposable Worker role. Each active staff identity also needs an explicit assignment in `expansion.access`.

| Simulated role | Scope |
| --- | --- |
| Buyer | Browse selections, inspect permitted evidence and save a private shortlist with versioned notes. Removing an item clears the note. |
| Supplier | View one assigned active partner's products and submit proposed profile or product text, or request a specification change. |
| Review | Requires the field reviewer role. Inspect coverage and demand, approve or return copy, and refer or return specification changes. Authors cannot review their own submissions. |

The Worker enforces identity and partner boundaries. The shared database role can read the underlying rows. Never give it to a browser, member or supplier. These identities are staff stand-ins with field access. Real external users need separately scoped authentication and an access review.

Approval changes only the displayed copy. The reviewer must check the text for unverified claims, terms and private information. A referral records the need for new verification. It cannot issue a new signed specification or change prices, payments or inventory. The API serialises conflicting edits and preserves proposal and decision history.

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

The member browser test uses synthetic API responses, local assets and fallback fonts, plus a disposable database for the public homepage link. It opens the last category, counts all three suppliers and checks a separate 361-unit fixture with one protected master. The integrated test exercises the member query implementation against PostgreSQL, reads 360 distinct selections over 30 pages, checks concurrent decisions and isolation, and restores the field, warehouse, pilot and expansion schemas. The disabled run verifies the expansion route is unavailable.

For the responsive and accessibility checks, serve the saved synthetic views alongside the matching field build in a temporary directory. The member test runs its own equivalent check. Keep all test pages outside deployment assets.

```sh
preview=$(mktemp -d)
cp -R dist/field/. "$preview/"
cp qa-report/field/expansion-*.html "$preview/"
python3 -m http.server 4197 --bind 127.0.0.1 --directory "$preview" &
server=$!
trap 'kill "$server"' EXIT
node scripts/qa/check.mjs --base http://127.0.0.1:4197 \
  --paths /,/expansion-home.html,/expansion-last.html,/expansion-research.html,/expansion-turkish.html,/expansion-shortlist.html,/expansion-demand.html,/expansion-propose.html,/expansion-review.html \
  --out qa-report/gate-expansion
```

Before broader use, verify actual selections and receipts, assign independent reviewers, agree on source rights and comparison rules, and test the identity boundary with real account types in isolation. Market licences, membership entitlements and commercial terms are still open. Local fixtures cannot establish physical stock, field readiness or authority to transact.
