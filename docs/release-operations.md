# Release and rollback procedure

A successful run proves the isolated scenario for one commit. It leaves hosted field capture, member publication, inventory and payment settings unchanged. The phone rehearsal can continue while this work is reviewed.

## What the automated run covers

| Area | Evidence in the clean run | What still requires real evidence |
| --- | --- | --- |
| Field capture | Offline drafts, interrupted uploads, duplicate prevention, private files and restore | iPhone, DJI transfer and local connectivity results |
| Warehouse | Three distinct pools, labels, receiving, transfers, holds and balances | Physical labels, counts, signed specifications and hub assignments |
| Order pilot | Synthetic offers, receipts, inspection failures, refund and payout holds, invoice checks | Approved commercial terms, provider sandbox and settlement authority |
| Expansion | Category and supplier coverage, shortlist and stock planning | Actual selection, content rights and purchasing budget |
| Member access | Identity separation, catalogue, sample history, orders and shipments | Verified members and trusted tracking records |
| Release checks | Clean revision, isolated databases, builds, browser tests and cleanup | Approved target, application rollback and private media recovery on that target |
| Publication | Separate staff sessions, independent decisions, evidence changes and withdrawal | Named reviewers and real identity binding |
| Recovery | Preserved source records, exact restore comparisons and rollback on isolated copies | Operator-approved reconciliation and a current independent copy of every later decision |

## Candidate checks

1. Follow [the clean runner instructions](launch-hardening.md). Run `npm run test:release` and `npm run verify:release` on the candidate. A subset is useful for diagnosis. Only the full run supplies release evidence.
2. Match the workflow revision with the intended commit. Check the audit, test, verification and artifact steps. The summary contains aggregate results. Keep private evidence, raw data and credentials out of issue reports.
3. Check the latest staff queue for unexpected omissions, hidden items, stale versions and unavailable reviewers. Inspect the member response using a fresh session. The [staff desk](../handoff/README.md) is local only. The field operators have no implicit publication authority.
4. Before a future hosted rehearsal, identify the exact target, prior working version, configuration and database restore point. Verify the target has no production bindings. Keep commerce disabled. Rehearse on an isolated copy before routing any traffic. The stacked draft has no deployment step.

## Preserve the old datasets

Run `npm run --silent warehouse:hold` for a summary or append `-- --details` for the per-record manifest. Use `npm run --silent warehouse:reconcile -- --details` to compare sample fields. These commands parse the repository fixtures as text. Keep the detailed lists private.

- Both sources retain their own identifiers. The manifest checks required product, category, supplier, hub and container links within each source. It records a fingerprint and a hold for every record. The release test stages that manifest in a temporary PostgreSQL table, retries it, rejects a changed record and an attempted release, then verifies rollback.
- The fixture baseline has 267 records in each source and 392 sample rows in total. There are 33 shared unit identifiers. Across both sources, 376 sample rows lack a matching signed revision. The other 16 have an incomplete date or document reference. The same identifier can describe different stock. The records remain separate.
- If the fingerprint changes, compare the source revisions and inspect missing parents, duplicate keys, specification evidence, master status, hub and physical label. Preserve both originals. Record the verified mapping and reviewer before proposing a new baseline. Never reset the fingerprint just to pass a build.
- Real reconciliation requires a separate authorised inventory and a verified backup. There is no automatic promotion into sellable stock or a hosted import command here.

## Alert response

| Signal | First response |
| --- | --- |
| Unexpectedly hidden products | Check the affected specifications, signed evidence, accepted visit, partner and approving publisher. Withdraw the version if visibility must stay closed. |
| Changed proposal or uncertain acknowledgement | Refresh and inspect decisions. Retry only an identical command with its original request ID. Prepare a fresh selection if the version changed. |
| No independent publisher | Keep the proposal pending. Never promote a capture account to bypass review. |
| Failed release check | Keep the last working version. Check the first failed step and rerun the clean candidate after repair. |
| Cleanup unconfirmed | Identify the temporary cluster for that exact run. Stop only that cluster and verify removal before another run. |
| Restoration mismatch or missing later decisions | Keep the restored copy isolated. Reconcile against an independent current record before reopening reads. |

The desk refreshes on request. GitHub Actions annotates failures during the release runner and verification. Earlier installation failures appear in the failed workflow step. No external notification channel or continuous production monitor is configured.

## Rollback order

1. Stop new writes on the affected target. Preserve pending device drafts and evidence. Record the time, revision, latest decision and last known good configuration. For a catalogue incident, have a publisher withdraw the current version and verify a fresh member read is empty. A reader outage must show unavailable.
2. For an application regression, restore the previously verified application version and compatible bindings on the exact target. Keep the current data. Do not reverse migrations, clear device storage, reissue payments or switch to older listings as a fallback.
3. For database recovery, restore into a fresh isolated copy with the expected roles. Compare record fingerprints, sequences, media digests, permissions and the latest decisions with an independent current record. Recover any later withdrawals, stock changes and ledger activity before enabling reads or writes. A backup cannot prove what happened after it was made.
4. Recheck role denial, a new sign-in, interrupted upload recovery, stock totals and a member read. Restoring visibility requires a fresh proposal and independent approval. Keep settlement closed until finance reconciles all outstanding activity. Record the result and any remaining incident actions.

The automated drill uses two disposable PostgreSQL copies with roles already present. It compares all field, warehouse, expansion and handoff tables, then tests the reader and reviewer permissions. The first copy restores 360 visible listings and withdraws them. The second starts withdrawn with zero visible listings and independently reapproves the previous 359-item selection. The drill rejects an older decision history when a later decision is supplied. It verifies that both exercises leave the original source unchanged. These numbers describe synthetic fixtures only.
