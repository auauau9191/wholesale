# Phase 6 · Release checks

Use this check before proposing a release. It exercises the field app and storefront in separate synthetic databases on one disposable local PostgreSQL cluster. A pass covers the tested builds and fixtures. Live data, external services, physical devices and the handoff from staff publication to the member catalogue have separate checks.

## Run locally

Use a clean checkout on a single-user Linux machine or an isolated runner, as a non-root user. Install Node 24 with npm, Git, the Chromium system dependencies and PostgreSQL 16. Put `initdb`, `pg_ctl`, `pg_dump` and `pg_restore` on PATH. On Ubuntu the tools normally live in `/usr/lib/postgresql/16/bin`.

```sh
npm ci
npx playwright install chromium
npm run test:release
```

Run one copy at a time. The test servers use loopback ports 4216, 4217, 8834, 9231 and 9232. The database gets an ephemeral loopback port and local trust authentication for the duration of the run. Use a separate checkout if you already have environment files. Keep existing secrets in place.

The runner refuses local `.env` and `.dev.vars` files in the root and field directories, except example files. It gives the tools a temporary home and passes through only a small set of environment variables for local binaries and Chromium. It generates the database address, verifies the cluster directory, runs Wrangler locally and removes the temporary cluster at the end. No cloud login, external database address or deployment command is needed.

| Command | Coverage |
| --- | --- |
| `npm run test:release` | All steps below, including lint and unit tests |
| `npm run test:release -- --field` | Lint, unit tests, field build, visit capture, warehouse, order pilot, expansion, PostgreSQL restore, simulated private R2 storage |
| `npm run test:release -- --members` | Lint, unit tests, storefront build, scoped member and public reads, account linking, existing member pages, preview on and off |

Read `qa-report/release-all.json` for the full run. Subsets write `release-field.json` and `release-members.json`. Check `status`, `cleanedUp`, the Git revision, `localChanges` and the per-step results. Repeat on the clean candidate commit before release. A failed step stops the run. A stale running report, cleanup failure or subset alone leaves the full result unconfirmed. If a machine stopped mid-run, confirm the cluster belongs to that run before stopping it. Never point the underlying field harness at a shared cluster.

Rendered public and member pages go through `scripts/qa/check.mjs` at seven widths from 360 to 2560 pixels. The checks include overflow, content visibility, links, console errors and axe at 390 and 1440. Review the images in `qa-report/gate-member-preview/` and `qa-report/gate-member-expansion/`. The replay uses captured HTML. Interactive checks run separately in Chromium against the local Worker. The disabled-preview suite uses the legacy entity fixtures. The signed-out homepage also runs with reduced motion both on and off to catch differences between the server and browser render.

The isolated GitHub workflow targets review-ready pull requests into `main` or `site-rebuild` and supports manual dispatch. It requests read-only repository access. It keeps the summary for seven days. The older public-page quality workflow remains separate. Code and workflow pushes to `phase6/launch-hardening` also run the checks so the stacked draft can be tested in isolation. Documentation-only pushes to that branch are skipped. The job has no deployment step.

## What the assertions cover

- A field operator can capture offline, recover a partial upload, retry without duplicating the result and encounter a clear block if no reviewer is assigned. The local object storage test uses a simulated bucket. The restore drill checks PostgreSQL rows, media digests, sequences, permissions and the capacity limit.
- A confirmed first sign-in can claim an unlinked legacy email once. Concurrent different identities cannot both claim it. Established links require the same provider identifier and normalised email. A mismatch requires account review. Users cannot change their own membership, hub, sign-in link or role through profile preferences.
- The browser API checks the signed-in actor, applies existing entity rules and limits the fields a buyer can read, filter and sort. Private responses use no-store. Errors omit database details. Test accounts cover a member, a new user, a warehouse operator and an administrator.
- The existing product page gets a signature date only for one live product and one exact revision in its dataset, with signed status, a valid date through today and an HTTPS document reference. The code checks the recorded reference without downloading or validating the document. Raw specification rows stay out of the generic buyer API.
- The public example requires matching live records. Only a demo product with recorded evidence can display a demo tag. Real warehouse units, free-text checklist entries and private video locations stay out of the example. Where the demo seed lacks a document reference, expect no signed example.
- Personal order and sample history, including credit reads, requires one profile with a known dataset. Demo activity stays separate even when the email matches. A missing or ambiguous profile requires review. These checks cover history reads. Transactional writes and the reconciliation of imported identifiers remain separate work.
- The member preview exercises 40 categories, 120 suppliers, 360 products and 114 orders for one synthetic member. It checks order ownership, shipment linkage, offline recovery, an identity outage and cross-tab sign-out. See [member preview](member-preview.md) for the remaining limitations.

## Before any release

1. Confirm real membership and provider links, the unique user email and identity constraints, the reviewer assignments and the evidence for each published revision. Preserve both legacy datasets until reconciled.
2. Complete the iPhone 14 Pro Max and DJI rehearsal, including offline recovery, two operators, physical labels and actual network conditions. Keep the current rehearsal isolated and within its storage budget.
3. On an approved separate target, rehearse backup, restore, rollback and private media access with the intended bindings. Record owners, target identifiers, build revisions, timing and results without copying credentials into reports.
4. Obtain the outstanding commercial decisions and test the approved quotation, sample, payment, inspection, cancellation and payout rules end to end before enabling transactions. Keep independent approvals and real provider calls outside the automated fixtures.
