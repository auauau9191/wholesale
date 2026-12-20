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
  --paths /,/pilot-home.html,/pilot-buyer.html,/pilot-tr.html,/pilot-review.html,/pilot-ledger.html,/pilot-void.html,/pilot-attention.html,/pilot-dispute.html,/pilot-exceptions.html,/pilot-partial.html,/pilot-exceptions-tr.html \
  --out qa-report/gate-pilot
```

## Boundaries

- Both `FIELD_WAREHOUSE=1` and `FIELD_PILOT=1` are required. Both are opt-in. The migrations follow the field and warehouse migrations. Only the disposable harness grants the pilot application role to its Worker. The separate evidence import role has no login and is never assigned to the Worker. No hosting configuration changes are required.
- Each active staff identity needs a separate `pilot.access` row. A test buyer can read and accept its own offers. Operations records production, corrections, shipping, clearance and delivery. A reviewer handles freight exceptions, inspections, cancellations and sample rights review. Finance matches imported evidence. Warehouse permissions remain separate.
- Trusted test fixtures supply business approval, approval of the exact dispatched sample, written offer terms, transfer records and consolidated invoices. The Worker cannot create that evidence through the pilot API. Finance can match an existing transfer or check the next imported invoice. No amount can be supplied through either action.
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

The effective offer deadline is the earliest of the written offer, freight, benchmark, agreement and customs review expiries. A China quote needs dated partner terms, including a signed reference and revision, exclusions, fees, rate changes, liability, loss and damage procedures, insurance, delay notifications, tracking, dispute terms and service levels. The accepted copy retains those terms even if a subsequent agreement replaces them. Buyers see the exclusions and charge breakdown. Internal terms and the agreed rate stay private.

The supplier balance requires a passed inspection, matched buyer funds and a recorded supplier deposit. A failed inspection holds the lot for correction and a new report. Two failures leave the order on hold. A reviewer can explicitly cancel before shipping. Cancellation voids scheduled amounts and separates the buyer refund from recovery of money already sent to the supplier. Closing a funded cancellation also requires a recorded review of sample rights. No membership entitlements are issued or reversed.

An invoice must match every charge, amount and payee in the accepted snapshot. Finance sees which charges changed, are missing or were duplicated. A mismatch stays visible when a corrected invoice arrives. Unmatched transfers prevent a clean close. These records simulate reconciliation only.

## Evidence and exceptions

The test harness runs [the offline importer](evidence.js) under `lotwise_pilot_import`. It accepts previously verified synthetic evidence. It has no HTTP endpoint, signing keys or payment credentials. A real provider would have to authenticate its source and map stable, namespaced IDs into this format. All input records carry `id`, `ref` and `verifiedAt`. Each ID is unique within its record type. Exact retries return `replayed`. Reuse with changed content fails.

| Record | What it records |
| --- | --- |
| Transfer | Order, party, transfer type, currency, positive whole cents and verification time. Local receipts stay in the warehouse. |
| Invoice | Currency and a list of charge keys, payees and amounts in cents. Local and China orders both support this record. |
| Notice | A China order dispute, resolution of one earlier dispute or externally confirmed misassignment of an unmatched transfer. A notice requires an evidence reference. |

The importer cannot read accepted snapshots, assign roles or write order decisions. The Worker cannot insert or alter provider evidence. All incoming evidence and decisions acquire the same per-order database lock.

1. In **Order pilot**, finance can select **Needs attention**. The list includes pending transfers, disputes, open invoices, returns and cancellations awaiting reconciliation.
2. Check the reference, payment step, date, amount and currency. Match individual transfers only after checking the source. A short transfer requires an explicit partial match. This records what arrived and leaves the unpaid amount due. It never changes the agreed schedule. A mismatch, overpayment or premature supplier transfer stays visible with no match button.
3. An open dispute blocks decisions. Resolving one dispute leaves every other hold intact. Only the independent source can confirm a misassigned transfer, and only before it has been matched. The original evidence remains in the export. Unmatched funds block cancellation, fulfilment and a clean close.
4. A new invoice reopens reconciliation, including after an earlier match. Finance must review pending invoices in order of verification. Older backfilled invoices, unexpected currency, changed payees and incorrect amounts remain visible as differences. A corrected invoice can reconcile the order while preserving prior attempts.
5. **Download reconciliation (JSON)** saves a private, simulated report for one accepted order from a consistent database read. It includes the frozen terms, totals, inspections, events, transfers, notices and invoices, including open items. Local orders include the receipt, warehouse history and return quantities. This file contains private partner terms. Keep it within finance.

The [evidence scenario](../scripts/qa/pilot-evidence.mjs) tests resubmission, reference conflicts, split payments, a partial supplier payout followed by cancellation, multiple disputes, linked returns and late invoices. The restore drill rechecks permissions under each database role.

## Before a paid pilot

Resolve the actual contracting and importing parties, pricing and FX basis, buyer deposit, fee and refund terms, approval authorities and sample rights. Obtain signed supplier and partner terms, verified freight and broker evidence, and the product-specific compliance review. Connect and test an authenticated provider in its sandbox. Resolve chargebacks, overpayments and local returns with approved procedures before any real settlement. Provide separately scoped access for real buyers. Review the legacy checkout separately before enabling transactions. A local pass does not authorise staging or production use.
