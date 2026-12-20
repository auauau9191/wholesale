# Lotwise member preview

The first Phase 5 change is an opt-in view of the existing member catalogue. Open `/member-preview` on an isolated build. The route uses the existing signed-in layout. No navigation links were added to the current app. The field rehearsal runs separately.

The server requires `LOTWISE_MEMBER_PREVIEW=1`. Without that exact value, `GET /api/member-preview` returns 404 before connecting to the database. Unset the variable to stop serving new reads. The feature does not change existing routes, user roles, billing settings, tables, jobs or access rules.

## What a member can check

- Search products by name, code, supplier, colour or recorded materials. Filter by category or Australian sample stock. Filters persist while opening a product and returning to the list.
- Compare up to four products, including order minimums, production times, recorded visits and specification details. The selection lives in memory and clears on reload or leaving the preview.
- See checked sample counts by colour and hub. These describe stock at the last refresh. A positive count grants no credit, eligibility, reservation or dispatch.
- Read personal request history, carrier references, delivery dates, recorded decisions and existing decision deadlines. A missing listing leaves an archived entry in the history. The page never generates deadlines or changes a decision.

## Read boundaries

The API takes its identity from the existing authenticated client. It checks the membership flag and requires one active, settled profile paid through the current UTC day. It follows every result page using caller-scoped entity reads. Only rows with a matching demo flag are considered. Responses are private and uncached. Session changes, lost connections and failed refreshes hide the member screens.

Products need a unique live code, a live category and a live supplier listing that category. For the preview, a signed specification requires one current product/revision match, signed status, a valid date through today and an HTTPS document reference with a path. The preview checks the record only. It never downloads, verifies or exposes the document. An incomplete record leaves the product visible with its signature unconfirmed.

Counts require a unique unit tag across stock states, an explicit non-master in stock, a dated matching QC result, a current matching revision and listed colour, and an active Brisbane or Sydney hub. A missing evidence field may make these totals lower than those in the current app. Verify legacy data before publishing any claims.

The response omits supplier contacts, fees, payment details, private notes, links to evidence, shelf locations and unit tags. This filtering applies only to this endpoint. The older generic entity API and current product page require their own review before launch. Ordinary sign-in can still provision the app's user record through the existing auth middleware.

## Local verification

Use installed project dependencies, Chromium for Playwright and a disposable local PostgreSQL cluster. Run from the repository root with no hosted overrides.

```sh
npm run lint
npm run test:unit
export FIELD_TEST_DB=postgresql://postgres@127.0.0.1:55455/postgres
npm run test:member-preview
node scripts/qa/expansion-member.mjs
```

Replace the example port with the disposable cluster's port. The browser harness accepts only a loopback test URL in this form. It creates and drops a randomly named database, creates tables from the repository schema, supplies a loopback identity provider and starts the built Worker locally. The preview checks exercise real scoped reads with synthetic data. The last command exercises the previous member screens with their original fixtures and verifies the new endpoint is disabled by default.

The interactive run covers 40 categories, 120 suppliers, 360 products, both hubs, identity isolation, pagination, filters, comparison, personal history and failure recovery. It replays rendered HTML through `scripts/qa/check.mjs` for layout, links, reduced motion and accessibility checks. Results and screenshots stay in ignored `qa-report/gate-member-preview/` and `qa-report/gate-member-expansion/`.

## Release boundary

This preview reads existing member records only. It does not publish from the staff launch catalogue or import the two legacy datasets. Before wider use, verify real membership and evidence coverage, test on Safari and physical devices, measure larger catalogues and review the member data permissions. The current read builds one view in memory across pages. Concurrent changes can affect counts. Transactional reservation, supplier publication, sample unlock rules, quotations and payments remain separate work.
