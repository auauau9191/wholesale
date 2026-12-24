# Lotwise private rehearsal

Open [/lab](https://lotwise-test.nurali-rustamov-projects.workers.dev/lab) with an individual test pass. Choose the workspace again from **Test menu** to switch roles. Use one tester per browser profile. Sessions last 12 hours. Keep devices locked, sync drafts before signing out, and remove local site data on shared devices after testing.

This branch is isolated from the storefront release process. Its app, test Worker and native identities are specific to the rehearsal. Never merge the generated checkout, run this against the live database or put a pass, cookie or database address into source control.

## Scenarios

- **Member catalogue, samples and orders.** Use the buyer's own SAMPLE reference in Scan a sample. Another buyer's reference must return no match. TRACK is an existing shipment. Support requests stay in the test workspace.
- **Operations and Reviewer.** Create a fictional visit with a small registration file. Leave the partner field blank for independent review. Only a non-contributor can accept. Two contributors can share a draft, but a third reviewer would then be needed for approval. Accepted visits get a practice specification in Warehouse. The publication desk separately controls the rehearsal preview.
- **Warehouse.** Scan a numbered batch or sample label, check master protection, receive stock, confirm and dispatch a local order. Label lookups are read-only.
- **Order pilot.** CN exercises deposit, manufacturing, inspection, balance, shipment, clearance, delivery and invoice. AU goes through local stock. QC allows failed inspections, corrective work, cancellation, refund, recovery and rights review. RATE requires the carrier's reason and an alternative before approval. Each reference ends in the buyer code. Staff can see other testers' actions. There is no live provider, external email or store publication.
- **Persistence.** Orders and receipts remain in staging across devices. The order pilot projects milestones into member history. The practice shop and warehouse use separate inventory models. A storefront click does not automatically generate a new pilot offer. There is no automatic reset. Use new versioned fixtures for repeats.

## Boundaries

The test host serves static assets and the login page publicly. Application data requires a secure same-site session cookie, valid seat and unexpired pass. The browser's role marker cannot switch people. Revoke a tester by clearing their digest and expiring their sessions in the private lab schema. Disable their staff seats during retirement. Offline files on a device require separate removal.

The only remote database binding is LAB_DB, the existing restricted Field **staging** Hyperdrive. The rehearsal uses private lab schemas. Media reservations share the original rehearsal project's 64 MiB aggregate limit. Only use small fabricated test files. The original Field user accounts and records are separate. External account onboarding, real signatures, bank transfers, carrier activity and customs data are outside this test.

## Building and verification

1. Use the test/private-lab branch with Node 24 and the repository's locked dependencies. Run node lab/build.mjs ../new-lab-build in a clean checkout. This copies selected inputs, applies changes in the disposable directory and builds both interfaces. The original release entry points stay unchanged.
2. For a fresh isolated Field rehearsal database only, inspect the SQL emitted by node lab/schema.mjs. This is a one-time bootstrap, including synthetic launch records, security policies, mock events and inventory. Never run it again against an existing lab. Provision each tester with a separate 192-bit random base64url pass through a private channel. Store only its SHA-256 hex digest. No pass is shipped in a bundle.
3. Bind only the staging database and the test flags declared by build.mjs. Publish the generated server modules and client assets as lotwise-test. Serve /api/*, /lab and /lab/* through the Worker first. Do not inherit routes, secrets, cron jobs or release configuration. The hosted rehearsal uses a reduced-size copy of the pallet jack clip.
4. Use local Wrangler at 127.0.0.1 port 4264 with TEST_DB on loopback and a disposable database. Set LAB_PASS to a local QA pass file and run node lab/verify.mjs with Playwright Chromium. Set LAB_PEER to a second local fixture pass for node lab/visit-check.mjs. The latter uses only loopback. Provide an output folder at ../lab-out for browser screenshots.
5. LIVE_TEST=1 explicitly selects the pinned test hostname. Use the temporary CHECK seat for the full order lifecycle or DRILL=AU, QC or RATE against new scenarios. DRILL=access with LAB_NAME verifies untouched participant offers. DRILL=scan takes OWN_LABEL and OTHER_LABEL file paths. DRILL=labels takes a LAB_LABELS JSON array of barcode, batch and tag. Disable CHECK immediately after QA. Do not silently repurpose a participant for tests that write orders.
6. The private rehearsal builds workflow packages the test origin under separate app IDs. Android debug, iPhone simulator, unsigned macOS and Windows artifacts are development builds. No signing credentials, store submissions or background deployments are involved.
