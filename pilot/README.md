# Phase 3 order pilot

This is a staff-only simulation stacked on the Phase 2 warehouse. It runs against disposable data. It leaves the customer checkout, historical inventory, sample credits and payment providers untouched. Never send funds or enter real customer or bank details here.

## How to run the proof

Use a clean, disposable loopback PostgreSQL cluster with role and database creation enabled. The harness creates and removes schemas and roles. It runs a local Worker and fake authentication, then compares all three schemas after restoring a dump into another local database. It needs the project dependencies, Playwright Chromium and WebKit, and matching PostgreSQL client tools on PATH.

```sh
npm run lint
npm run test:unit
export FIELD_TEST_DB=postgresql://postgres@127.0.0.1:55455/postgres
npm run test:pilot
node scripts/qa/field.mjs --wrangler --pilot --webkit --restore
node scripts/qa/field.mjs --wrangler --restore
```

Use the port of your disposable local server. The final run checks that the field app still works with the warehouse and pilot disabled. The enabled runs save synthetic screen captures and script-free copies in `qa-report/field/pilot-*` for responsive checks.

To check the rendered pages after a pilot run, serve a temporary copy of the matching build. Keep the test pages outside the deployment directory.

```sh
preview=$(mktemp -d)
cp -R dist/field/. "$preview/"
cp qa-report/field/pilot-*.html "$preview/"
python3 -m http.server 4199 --bind 127.0.0.1 --directory "$preview" &
server=$!
trap 'kill "$server"' EXIT
node scripts/qa/check.mjs --base http://127.0.0.1:4199 \
  --paths /,/pilot-home.html,/pilot-buyer.html,/pilot-tr.html,/pilot-review.html,/pilot-ledger.html,/pilot-void.html \
  --out qa-report/gate-pilot
```

## Boundaries

- Both `FIELD_WAREHOUSE=1` and `FIELD_PILOT=1` are required. Both are opt-in. The migration follows the field and warehouse migrations and creates a separate non-login role. Only the disposable harness grants that role to its Worker. No hosting configuration changes are required.
- Each active staff identity needs a separate `pilot.access` row. A test buyer can read and accept its own offers. Operations records production, corrections, shipping, clearance and delivery. A reviewer handles freight exceptions, inspections, cancellations and sample rights review. Finance matches imported evidence. Warehouse permissions remain separate.
- Trusted test fixtures supply business approval, approval of the exact dispatched sample, written offer terms, transfer records and consolidated invoices. The Worker cannot create that evidence through the pilot API. A typed reference only looks up an existing record.
- Use a higher version for a revised offer. Review applies to one version only. Acceptance freezes the written terms, buyer, sample, signed revision, fees, payment split and totals. Use a new reference and obtain new acceptance after a material change to an accepted offer. No automatic replacement or withdrawal takes place.
- The server checks the current version and event count, serialises changes by reference and records a request ID for retries. The Worker has append access to decisions and accepted snapshots. Review history retains each inspection report.

## Local stock

Acceptance competes for the same available units as an ordinary warehouse hold. The pilot and reservation commit together. Confirmation and dispatch remain in the warehouse and require the existing verified receipt. In the test, two competing offers want the final two units. Only one succeeds. A$15.00 is due to Lotwise and delivery of A$5.00 is paid separately. A return after the invoice reopens reconciliation, even if a partial return leaves the rest of the order shipped.

## China production

The synthetic example uses 1,000 units and one Shanghai to Brisbane lane. All prices are examples in AUD. Shipment costs are calculated before rounding the per-unit display. Unpriced required items block acceptance. Each zero must be supplied explicitly. A reviewed GST credit is shown separately when provided. The code makes no tariff, eligibility or tax determination.

| Example item | Amount |
| --- | ---: |
| Goods at A$4.185 each | A$4,185.00 |
| Inspection | A$470.00 |
| Payable to Lotwise | A$4,655.00 |
| Freight, clearance and GST paid directly | A$280.00 + A$350.00 + A$446.50 |
| Total cash cost | A$5,731.50 |
| Buyer deposit and balance from written schedule | A$1,396.50 + A$3,258.50 |
| Supplier deposit and balance | A$1,255.50 + A$2,720.25 |
| Commission withheld from supplier balance | A$209.25 |

The fixture uses zero buyer fee, a supplier deposit of 30% of goods and a 5% supplier commission. The buyer deposit is a separate input. The example keeps cents instead of rounding to a whole dollar. The over-limit test holds an A$3,200 freight offer against an A$2,750 ceiling until a reviewer records a reason and an alternative.

The supplier balance requires a passed inspection, matched buyer funds and a recorded supplier deposit. A failed inspection holds the lot for correction and a new report. Two failures leave the order on hold. A reviewer can explicitly cancel before shipping. Cancellation voids scheduled amounts and separates the buyer refund from recovery of money already sent to the supplier. Closing a funded cancellation also requires a recorded review of sample rights. No membership entitlements are issued or reversed.

An invoice must match every charge, amount and payee in the accepted snapshot. Finance sees which charges changed, are missing or were duplicated. A mismatch stays visible when a corrected invoice arrives. Unmatched transfers prevent a clean close. These records simulate reconciliation only.

## Before a paid pilot

Resolve the actual contracting and importing parties, pricing and FX basis, buyer deposit, fee and refund terms, approval authorities and sample rights. Obtain signed supplier and partner terms, verified freight and broker evidence, and the product-specific compliance review. Build and test an independent provider adapter, exceptions for partial or disputed payments and returns, and access for real buyers. Review the legacy checkout separately before enabling transactions. A local pass does not authorise staging or production use.
