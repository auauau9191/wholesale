# Lotwise platform release

This branch prepares a member app for internal testing. The public website and the internal Field rehearsal are separate origins. No store account, publishing credential, live billing service or paid resource is required by the tests. A successful build does not authorise a public launch.

## What to test

| Phase | Candidate behaviour | Still held |
| --- | --- | --- |
| 8 | Open /install in a normal browser. Start on /browse and use the order, update or sample shortcuts. After a failed navigation, reconnect and retry. Field has its own install manifest, offline queue and build hash. | Branded host, account redirect allowlist and device installation checks |
| 9 | Read /privacy and /terms. Sign in at /support or /delete-account even with a pending membership. Submit one request per topic and check its history. An administrator can review requests from another account and answer support or corrections at /admin/requests. | Final operator, support contact, terms, retention rules, identity review and actual deletion process |
| 10 | Use device authentication on a secured phone, reopen on a supported link and read a Code 128 photo at /scan. Match a request, sample unit or tracking reference in recent history. | Store ownership, production application IDs, signed links, device tests and review of native functionality |
| 11 | Open the member workspace on desktop. Test navigation, reload, print and a keyboard barcode scanner. | Signed distribution packages, certificate identity, installation, updates and removal on real desktops |
| 12 | Check /updates, filter shipping or samples, mark a view read, and enable foreground alerts. Check the shipment milestone in the order. Exercise the English and Turkish request queue. | Background delivery, delivery channels, message policies and live provider setup |
| 13 | Compare a normalized statement with internal expectations. Rehearse disputes, inspection holds and settlement in the isolated order pilot. | Commercial decisions, payment provider verification, accounting approval and actual financial operations |
| 14 | Inspect the draft Australian listing and synthetic screenshots. Verify the clean checkout, artifacts, dimensions and revision. | Physical-device acceptance, beta testing, final store disclosures, signed releases and submission |

## Installation and data

The member service worker falls back only for offline navigation. It stores no account page, API response, form, photograph or payment. It does not replay submissions. Recheck the account after a connection loss. The Field shell has separate offline behaviour. Keep its rehearsal origin separate. Never change its service worker while devices have unsubmitted records.

Apply [the additive migration](../supabase/migrations/202612230001_account_requests.sql) with the application database owner on an isolated copy first. It creates a private schema with row security and no public access. Test with the actual backend connection role before setting the server binding `LOTWISE_REQUESTS=1`. Review permissions if that role differs from the schema owner. Never grant the browser roles direct table access. The request endpoint requires the existing bearer session. Writes also check the current viewer, JSON content type, size and same-origin browser metadata.

With the request binding absent, the app hides submission and review controls and keeps self-service help available. The terms route shows a holding message. Draft text is available only in a member preview with both `LOTWISE_MEMBER_PREVIEW=1` and `LOTWISE_POLICY_PREVIEW=1`. The data guide is informational. Keep draft policy text out of the membership agreement.

A repeated open request with the same text returns its existing record. A changed request must be withdrawn before replacement. Staff cannot answer their own requests, close a deletion by posting a message or send mail through this queue. The queue prioritises waiting requests and displays up to 200. The member sees up to 30 recent requests, including active ones. The review process for account erasure remains manual. Keep the feature disabled until someone owns it. To pause service, disable the binding and preserve the queue. Restore the prior Worker revision if necessary. Never drop outstanding requests to roll back code.

The updates screen refreshes every two minutes while active. Browser permission is optional and the opt-in lasts for this screen. A system notification contains only a generic message and opens /updates. Local read markers are scoped to a user and browser. This is a current-status view, not an immutable event log. Review uses a one-minute refresh. The administrator overview shows waiting counts without exposing request messages. No SMS, push gateway, email or billing API is called.

## Build previews

The [platform workflow](../.github/workflows/platforms.yml) builds development artifacts independently from the release rehearsal. For a custom test host set `LOTWISE_HOST` to one plain DNS name in the build environment. The preview default is the existing member Worker. The packages load the hosted application, so new pages require the corresponding web revision on that host. Never point previews at Field. No application package contains a privileged database login.

| Target | Local build | Output and controls |
| --- | --- | --- |
| Android | Gradle 8.13 and the Android 36 SDK. Run `gradle -p platforms/android :app:assembleDebug :app:bundleRelease`. | Debug APK and unsigned release AAB. System image picker, local device unlock when available and restricted top-level navigation. |
| iOS and iPadOS | Xcode with XcodeGen. Run `bash platforms/apple/build.sh` on a Mac. | Unsigned device compilation check and simulator app. Device authentication uses the configured system unlock method. |
| macOS | Same Apple script. | Unsigned desktop app. Command with [, U, R or P for back, updates, reload or print. |
| Windows | Run `./platforms/windows/build.ps1` with PowerShell, .NET 10 and the Windows SDK. | Unsigned x64 MSIX with a preview publisher. WebView2 is required. Control with Left, U, R or P for back, updates, reload or print. |

The local unlock supplements the Lotwise session. A phone without a system lock can still reach normal sign-in. Test system prompts, switching away, cancelling an image picker, rotating the device, deep links during unlock and sign-out on shared equipment. Do not distribute the debug or simulator builds as store releases.

Before enabling verified links, align the domain, Supabase redirects and bundle identity. The HTTPS Worker serves the two files below only for the configured host with valid public identifiers. Confirm the final Apple application identifier prefix and Play app signing certificate before enabling either. The codes in this branch use the proposed ID `au.lotwise.member`. The Mac preview has a separate identifier. Change all paired values together if the registered IDs differ.

| Worker setting | Public response |
| --- | --- |
| LOTWISE_HOST and LOTWISE_APPLE_TEAM_ID | /.well-known/apple-app-site-association |
| LOTWISE_HOST and LOTWISE_ANDROID_SHA256 | /.well-known/assetlinks.json |

Check /orders, /samples, /updates and /product?id=… with both valid and malformed links. Do not put account credentials, signing material or login links in the repository.

## Rehearsal and store preparation

From a clean checkout with Node 24, PostgreSQL 16 client and server tools, and Chromium available to Playwright, run the following as an unprivileged user.

```sh
npm ci --ignore-scripts --no-audit
npm run test:release
npm run verify:release
```

The full rehearsal creates and removes its own local database cluster. It checks the source fixtures, restore process, catalogue decisions, accounts, notifications, statement comparison and signed-in pages. The 28 page states are checked at seven widths. The separate `--workspace` mode of `scripts/qa/expansion-member.mjs` checks the wider staff and member surface using a disposable loopback FIELD_TEST_DB as described in DESIGN.md.

[Draft listing](../store/listing.en-AU.json) includes the proposed name, text, links and screenshot sequence. The run writes 15 browser layouts and their index under `qa-report/store-drafts`. The verifier compares each dimension and digest and the listing revision. The workflow retains these previews for seven days. The data, dates and examples are synthetic. Capture the final screens from tested applications. Never submit the fixtures as customer screenshots or supply a real member login for review.

### Store review rehearsal

1. Use a new test member with synthetic orders and samples. Check sign-in, password recovery, sign-out and access after expiry. Keep reviewer credentials outside source control.
2. Follow a shipped order. Check the stale-estimate state, then a delivery or cancellation. Confirm other orders in a shared container are absent.
3. Scan a local label, enter the same code using a keyboard and try a foreign or ambiguous reference. Check file-picker cancellation and denied permissions.
4. Check a sample decision, read markers, notification denial, opt-in and sign-out. Disable connectivity during navigation and confirm recovery without replay.
5. Submit support and withdrawal requests. Confirm separate staff access and the public deletion link. Verify removal and retention procedures before advertising account deletion.
6. Review data flows for identity, business and contact details, purchase history, sample decisions, freight, user messages, device storage and third-party media. Finalize the privacy disclosures, distribution regions, business and billing rules, support details and asset licences.
7. Confirm package identity, app-specific signing, supported device families, accessibility, upgrade behaviour and distribution channels. Rehearse release and rollback with approved beta accounts before public submission.

## Statement comparison

```sh
npm run -s reconcile:statement < pilot/statement.example.json
```

Use two normalized arrays, expected and observed, with stable pseudonymous transaction IDs, reference, party, three-letter currency, kind and positive safe integer cents. Observed rows add settled, pending, disputed or reversed status. The input limit is 12 MiB with up to 25,000 rows on each side. Never supply a raw bank export, passwords, names or account numbers.

Gross totals are grouped by currency and kind. They include duplicate rows for diagnosis. A match requires one exact, settled pair per ID. An extra payment cannot offset a missing refund. Output excludes party and order references. Exit 0 means a non-empty exact match, 1 means review or empty input and 2 means invalid input. This read-only tool does not verify provider signatures or authorise a membership, credit, refund or supplier payment.
