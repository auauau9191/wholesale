# Phase 2 warehouse rehearsal

This extension builds on the field visit register in #13. It runs against disposable, synthetic records. The default Worker configuration leaves the extension off. The existing sample catalogue, checkout, payment providers, customer balances and both legacy datasets remain separate.

## Running the checks

Use Node and the locked dependencies from the repository, the Playwright Chromium and WebKit browsers, local Wrangler and a new, disposable PostgreSQL 16 cluster. The integration runner requires local trust authentication and an empty cluster. It creates and drops schemas and roles. Never run it with a shared database.

```sh
# Replace 55455 with the port of the disposable local database.
export FIELD_TEST_DB=postgresql://postgres@127.0.0.1:55455/postgres
npm run test:unit
npm run test:warehouse
node scripts/qa/field.mjs --wrangler --warehouse --webkit
# Requires matching pg_dump and pg_restore on PATH
node scripts/qa/field.mjs --wrangler --warehouse --restore
node scripts/qa/field.mjs --wrangler
```

The restore drill copies both schemas to a second local database in the same cluster, compares row digests and availability, and checks service permissions. The last run checks that the warehouse endpoint stays unavailable with the feature off. The warehouse runs include the field scenarios first, then an accepted synthetic supplier, signed and unsigned revisions, restricted staff, sample rights and verified receipt fixtures. The browser tests save screenshots and static snapshots of the synthetic screens under `qa-report/field/`. The test database is discarded after each run.

## Isolation and access

- The migration lives outside the field migration directory. It depends on the accepted supplier register and creates a separate schema and a non-login role. The local runner explicitly grants this role to the temporary service login.
- Access requires `FIELD_WAREHOUSE=1`, an active authenticated staff account, service database permissions and a `warehouse.access` row with BNE, SYD or ALL scope. The Worker checks scope on reads, changes and request replays. Database policies restrict the tables to the service role. Staff do not connect to the database directly.
- The interface needs a connection. Warehouse commands never enter the field offline queue. Refresh reads current availability. Each successful command and result is recorded with its request ID, time, actor and batch in the same transaction.
- Only a trusted source can supply sign-offs, sample rights and receipts. Database grants exclude writes to these tables by the Worker. The fixture supplies these records directly. No business document or live payment is verified by this extension.

## Receiving and allocation

1. Plan a shipment for one hub and an accepted product with a signed variant and revision. Record the origin, shipment reference, batch code, quantities and costs. Incoming quantities stay outside available stock.
2. Receive the whole batch into QC. Record the outcome and a note. Blocked stock stays unavailable. Passing requires exactly one sealed reference per signed specification across both hubs, either received in this batch or already held. The first master gets a `-M` tag. Free samples get individual `-S001` style tags. The ready pool uses quantities.
3. Claim a sample against an unexpired, pre-authorised buyer right. The right and one matching sample are linked atomically. Queensland and the Northern Territory prefer Brisbane. Other states and territories prefer Sydney. If necessary the other hub can fulfil the same variant and revision, subject to staff access. A master cannot be claimed or sent.
4. Hold ready units from one batch at its entered wholesale price. The rehearsal assumes a 15-minute hold. Availability excludes active holds and committed orders exactly once. Cancellation or expiry frees the stock. A matching receipt for the buyer, order and amount is required to confirm. Confirmation after expiry or cancellation flags reconciliation and leaves stock alone.
5. Dispatch a confirmed order. Returned quantities stay unavailable until a QC decision releases or quarantines the entire return. Receipt processing, dispatch and returns in this rehearsal are internal state changes only.

## Opening investment

All inputs use integer AUD cents on the server. Enter the purchase price for each non-empty pool. Enter the share of freight, duty, import GST, warehousing and other costs applicable to this batch exactly once. Enter zero for a known zero. A blank charge leaves the batch incomplete and excludes it from the known cash total. Missing costs can be completed, while a recorded price stays fixed.

Opening cash includes master and free sample costs and all entered charges. Per-unit cash divides this sum by the saleable quantity. Estimated cash margin is the difference between projected wholesale revenue and opening cash divided by projected revenue. It assumes all ready units sell and makes no allowance for GST credits. Zero saleable units or missing wholesale prices leave margin unknown. Product and portfolio totals sum unrounded batch cash across the staff member’s authorised hubs. These figures describe the opening investment, independent of later stock movements.

## Before any rollout

Reconcile legacy IDs and signed specifications without overwriting either dataset. Agree the sign-off process, sample eligibility and swap rules, payment handling and hold period. Test a hosted warehouse backup and restore, physical labelling and scanning, master replacement, partial receipts and returns, transfers and damaged stock. Connect trusted inputs and test checkout and reconciliation separately. Review staff assignments and deployment in isolation from the field rehearsal.
