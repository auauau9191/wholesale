# Lotwise member preview

Phase 5 adds an opt-in view of the existing member catalogue, account, sample history and orders. Open `/member-preview` on an isolated build. The route uses the existing signed-in layout. No navigation links were added to the current app. The field rehearsal runs separately.

The server requires `LOTWISE_MEMBER_PREVIEW=1`. Without that exact value, `GET /api/member-preview` returns 404 before connecting to the database. Unset the variable to stop serving new reads. The feature does not change existing routes, user roles, billing settings, tables, jobs or access rules.

## What a member can check

- Search products by name, code, supplier, colour or recorded materials. Filter by category or Australian sample stock. Filters persist while opening a product and returning to the list.
- Compare up to four products, including order minimums, production times, recorded visits and specification details. The selection lives in memory and clears on reload or leaving the preview.
- See checked sample counts by colour and hub. These describe stock at the last refresh. A positive count grants no credit, eligibility, reservation or dispatch.
- Read personal request history, carrier references, delivery dates, recorded decisions and existing decision deadlines. A missing listing leaves an archived entry in the history. The page never generates deadlines or changes a decision.
- Open a product's supplier profile for its published range and recorded visit checks. Only recognised checklist entries from a dated visit are shown. A filming date does not give access to private recordings.
- Save products to a separate shortlist from a listing or supplier profile. The shortlist and four-product comparison stay in memory while this preview is open. Reload, sign-out, a lost session or leaving the preview clears the selection. Nothing is synced across devices.
- Open **My account** for membership dates, the recorded plan, pending sample decisions, shipped order counts and out-of-date arrival estimates. Updates appear in the app only. There is no outbound messaging or account editing.

## Orders and shipment tracking

Open **Orders** or `/member-preview?view=orders`. Search by order reference, product, colour, confirmed container or route, or filter by status. The server follows every order page. The list displays ten rows at a time, newest first. A detail link works only for a unique reference in the member's own history. The purchased quantity, colour and revision come from the order. Only a current product with a matching supplier code provides a catalogue link.

`GET /api/member-preview?section=orders` runs when opening the account or order views. It uses the same membership check as the catalogue. It accepts no buyer identifier or order selector. It only returns the authenticated buyer's records in their current demo partition, even for an administrator. Dated events are sorted, including repeat inspections. The view discards private notes, report links, amounts, future dates, unsupported events and contradictory terminal states. A cancelled order makes no assertion about a refund.

The raw container entity stays restricted to staff. A separate, parameterised server read rechecks order ownership and the demo setting before selecting the shipment state and estimates. It requires a shipped order, a unique order number and container, a matching destination hub, a commercial LCL or FCL container and reciprocal links. A single container may carry multiple orders. A conflicting manifest, a sample consolidation, a one-sided link or a direct delivery produces no hub tracking. The query never returns the manifest, other order numbers, broker references or notes.

Only booked and at-sea containers can show an estimated arrival. Past estimates are flagged for follow-up using the UTC date. Arrival, clearance and unpacking do not establish customer delivery. Only the order record can do that. A freight lookup outage hides estimates while leaving the order history available. Use **Refresh** to retrieve changes. These are recorded updates without live carrier polling or last-mile delivery estimates.

## Read boundaries

The API takes its identity from the existing authenticated client. It checks the membership flag and requires one active, settled profile paid through the current UTC day. It follows every result page using caller-scoped entity reads, with the separate shipment lookup described above. Only rows with a matching demo flag are considered. Responses are private and uncached. Session changes, lost connections and failed catalogue refreshes hide the member screens. Failed order refreshes hide order data.

Products need a unique live code, a live category and a live supplier listing that category. For the preview, a signed specification requires one current product/revision match, signed status, a valid date through today and an HTTPS document reference with a path. The preview checks the record only. It never downloads, verifies or exposes the document. An incomplete record leaves the product visible with its signature unconfirmed.

Counts require a unique unit tag across stock states, an explicit non-master in stock, a dated matching QC result, a current matching revision and listed colour, and an active Brisbane or Sydney hub. A missing evidence field may make these totals lower than those in the current app. Verify legacy data before publishing any claims.

The response omits supplier contacts, fees, transfer details, private notes, links to evidence, shelf locations and unit tags. The [Phase 6 checks](launch-hardening.md) also cover the older generic entity API and product page. The preview has a smaller field set. For example, an existing order detail can show a buyer their own approved sample number and totals. Ordinary sign-in can still provision the app's user record through the auth middleware.

## Local verification

Use `npm run test:release -- --members` for an automatic local database and both browser suites. See [release checks](launch-hardening.md) for prerequisites. To run the original harnesses separately, use installed dependencies, Chromium for Playwright and a disposable local PostgreSQL cluster. Run from the repository root with no hosted overrides.

```sh
npm run lint
npm run test:unit
export FIELD_TEST_DB=postgresql://postgres@127.0.0.1:55455/postgres
npm run test:member-preview
node scripts/qa/expansion-member.mjs
```

Replace the example port with the disposable cluster's port. The browser harness accepts only a loopback test URL in this form. It creates and drops a randomly named database, creates tables from the repository schema, supplies a loopback identity provider and starts the built Worker locally. The preview checks exercise real scoped reads with synthetic data. The last command exercises the previous member screens with their original fixtures and verifies the new endpoint is disabled by default.

The interactive run covers 40 categories, 120 suppliers, 360 products, 114 orders for one buyer, both hubs, nine preview views, two existing product page states and two public homepage states. It also checks the existing order and sample histories against a demo entry sharing the same email. It checks identity isolation, final-page records, duplicate and mismatched shipment references, the raw staff access restriction, comparison, the shortlist, account updates and failure recovery. It replays rendered HTML through `scripts/qa/check.mjs` for layout, links, reduced motion and accessibility checks. Results and screenshots stay in ignored `qa-report/gate-member-preview/` and `qa-report/gate-member-expansion/`.

## Release boundary

The ordinary preview uses existing records and the limited shipment lookup above. A separate [Phase 7 rehearsal](../handoff/README.md) runs the reviewed staff catalogue through the preview on a disposable loopback pair. It does not publish to hosted members or import either legacy dataset. Before wider use, verify real membership and evidence coverage, test on Safari and physical devices, measure larger catalogues and review the member data permissions. The current read builds one view in memory across pages. Concurrent changes can affect counts. Transactional reservation, supplier publication, sample unlock rules, quotations and payments remain separate work.
