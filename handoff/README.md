# Phase 7 · Staff catalogue to member preview

This is a local publication rehearsal. It tests what an authenticated demo member would see after a separate staff decision. It does not enable publication on a hosted Worker, create real assignments or copy rows into the legacy catalogue.

## Run the rehearsal

Use the prerequisites in [Release checks](../docs/launch-hardening.md). From the repository root run `npm run test:handoff`. For a release candidate use `npm run test:release` and `npm run verify:release` on the clean commit.

The harness starts PostgreSQL 16 on loopback and creates two random databases. One holds synthetic field, warehouse and expansion records. The second holds the existing member fixtures, including legacy products, orders and requests. Only the local test process enables both preview flags. The member Worker derives a paired local address from the disposable member database name. It accepts no source URL from a request. The rehearsal SQL belongs outside the hosted migration paths. Never apply it to a shared database.

Open the ignored `qa-report/gate-member-handoff/` folder after a run. It contains the catalogue, a product detail and the empty catalogue after withdrawal, each at seven viewport widths. The command closes the local preview and removes the databases and temporary roles. A failed or partial run is insufficient for release.

## Review sequence

1. A trusted process binds a verified staff identity to each call in `review.js`. The rehearsal supplies synthetic identities. No browser route accepts review commands or an actor ID.
2. An active field reviewer with expansion review access proposes a complete set of selected specifications at the current generation. Each variant must be explicitly confirmed as a colour. An internal reference alone cannot establish a member signature. The test uses synthetic HTTPS document references and checks the recorded dates. It never retrieves the documents.
3. Inspect the immutable proposed fields, additions, changes and removals. Compare every displayed name, category, colour, minimum and lead time against its source. Check permission to display the text. A change can include a replacement evidence reference even when the visible copy is identical.
4. A separately assigned publisher can return the proposal with a reason or approve it. The publisher cannot approve their own proposal or a visit they captured, assisted with or accepted. Approval rechecks the current generation and the exact proposed records. Conflicting decisions serialize. Retry the same request ID with identical content after an uncertain response.
5. A publisher can withdraw the active approval. The next successful read shows no listings. Withdrawal never reactivates an older approval. Restoring a previous selection requires a fresh proposal at the new generation and independent review. A stale withdrawal cannot remove a later release.

## What crosses the boundary

The review role reads a limited selection and appends proposals and decisions. It cannot edit field evidence, specifications or inventory. The separate reader can select only the approved projection in the handoff schema. The application requires one active, settled demo profile paid through the current day. The handoff has no access to historical orders or sample requests through the preview. An unavailable reader produces an unavailable catalogue, with no fallback to legacy data.

The projection contains product and supplier codes, product name, category, reviewed colour, revision, signature and visit dates, numeric minimums and lead times when recorded, and counts by hub. No private documents, supplier contacts, prices, unit tags, staff notes or free-text research travel to the member. The original staff document reference contributes to an internal change check. No field measurements are presented as contents of a signed specification.

Every read checks current selection, accepted visit, partner and signed revision. Ineligible rows disappear. An inactive publisher hides the release. Temporary conditions can clear if the exact approved evidence and staff eligibility return. Use withdrawal to keep the release offline. This is a refresh-based preview. An open tab can retain the previous result until refresh.

Sample counts use unallocated, undispatched free sample units in passed batches received at an active hub. The member database controls the active hubs. Protected masters, saleable units and incoming lots never increase the count. No stock is reserved. A stock change alone needs no new editorial decision.

## Before hosted use

Keep both legacy datasets intact. Reconcile identifiers and evidence, assign independent publishers, verify content rights and signatures, and review database isolation and recovery before designing a hosted transfer. This rehearsal uses a trusted process and simulated identities. It provides no external publisher login, live synchronisation, payment eligibility or ordering authority.
