# Lotwise Field rehearsal

Run this staff-only app on its own staging origin. The storefront build, root Worker, catalogue, scheduled jobs and payments do not use it. There is no publication or live inventory action here. Use fictional companies and consented test media on assigned, locked devices.

## Local checks

From the repository root, run the following in order with Node 22.12+ or 24 and a disposable PostgreSQL 16 instance. Build the field bundle last because the storefront build clears dist.

~~~sh
npm ci
npm run lint
npm run test:unit
npm run build
npx playwright install chromium webkit
npm run build:field
npx wrangler deploy --dry-run --config field/wrangler.jsonc
~~~

Only use a new test cluster listening on loopback with local trust, with no other users or data. The test creates and drops its own schema and roles. It skips hosted Vault provisioning and enables only a disposable loopback login. It refuses an existing field schema or Lotwise field roles. Keep the database port private. Set the port to your disposable instance.

~~~sh
export FIELD_TEST_DB=postgresql://postgres@127.0.0.1:55455/postgres
npm run test:field
node scripts/qa/field.mjs --wrangler
node scripts/qa/field.mjs --wrangler --webkit
~~~

The first run calls the Worker in Node. The second starts Wrangler on loopback ports 8834 and 9231. The third runs the same scenario with headless WebKit. Its server drops HTTP requests during the outage because Playwright’s WebKit offline switch also blocks local blob reads. Chromium uses the browser offline switch. All runs write private file parts to PostgreSQL and test two concurrent requests for the last available bytes. All use a local Auth fixture and real PostgreSQL. The browser checks one-time setup, password retry, replay prevention on an already signed-in device, an interrupted three-part synthetic file, a lost save response, a duplicate label, two operators, a reviewer, low storage, rejection, replacement, sign-in expiry and version conflicts. To check the entry screen, serve dist/field on loopback and run the repository gate.

~~~sh
node scripts/qa/check.mjs --base http://127.0.0.1:4196 --paths /,/#invite=fixture --out qa-report/field
~~~

## Dedicated hosted staging

1. Confirm the separate staging project, Worker, private media tables, Auth identities, isolated email capture and lack of production credentials with a second operator. Keep the field schema outside exposed API schemas. For a fresh, empty Supabase staging project with Vault enabled, apply the SQL under field/supabase/migrations in filename order. Skip the login provisioning migration if the dedicated service login has not been approved. Check migration history first. Never replay the storefront schema or either seed dataset here.
2. Create staging Auth identities only for approved staff. For private setup, use Supabase Auth admin generateLink with type invite in a trusted staging environment. Match the returned email and new Auth UUID to the approved recipient before granting a role. Deliver each recipient only their own staging origin followed by /#invite= and the URL-encoded hashed_token. Treat that value as a one-time credential. Never put it in the query string, source control, screenshots or logs. The client strips the fragment and waits for password submission before verification. Close any tabs running an older app before opening the invitation.

   Copy the Auth UUIDs into field.staff. Use distinct people and codes. Omit the reviewer row until an independent reviewer is appointed. Use Sync draft while review is unassigned because submission locks editing. Example placeholders follow.

~~~sql
insert into field.staff(id,code,role) values
  ('<first-auth-uuid>', 'FIELD-A', 'operator'),
  ('<second-auth-uuid>', 'FIELD-B', 'operator'),
  ('<review-auth-uuid>', 'REVIEW-A', 'reviewer');
~~~

3. The first four migrations leave the scoped database login disabled. The staging-only login provisioning migration creates a random password inside PostgreSQL and stores it in Vault. Configure a staging-only Hyperdrive origin using the direct Supabase host on port 5432, database postgres and user lotwise_field_worker. Use the restricted password through a trusted secret handoff. Set the origin limit to five, disable caching and require verify-full with the official Supabase CA. Keep the original app credentials separate. Keep credentials out of source control, logs and chat.

4. Use a new Worker named lotwise-field-staging with the capped PostgreSQL configuration. R2 stays disabled. Configure only this Worker. No production routes, cron triggers, live email or payment credentials.

| Worker setting | Value |
| --- | --- |
| FIELD_MODE | staging |
| FIELD_STORAGE | capped-postgres |
| FIELD_SUPABASE_URL | Dedicated staging project URL, with no trailing slash |
| FIELD_PUBLISHABLE_KEY | Staging Auth publishable key beginning with sb_publishable_ |
| FIELD_DB | Staging Hyperdrive binding. The build takes its ID from FIELD_HYPERDRIVE_ID. No database URL or password goes into the deployed Worker. |

Only the URL and publishable key reach the client. For initial commissioning only, FIELD_VERIFY=1 checks the restricted role, budget table and Auth health on the configuration request. Remove this temporary setting after a successful check so ordinary app starts make no unauthenticated database queries. Test with an isolated mail destination. Build from the reviewed branch with npm ci and npm run build:field. Set FIELD_HYPERDRIVE_ID, FIELD_SUPABASE_URL and FIELD_PUBLISHABLE_KEY in the trusted build environment. The preparation step creates a local, ignored configuration for the dedicated Worker. Verify the binding and URL both correspond to the isolated staging project before deployment. The root configuration targets the storefront.

~~~sh
node scripts/prepare-field.mjs
npx wrangler deploy --config field/wrangler.staging.jsonc --dry-run --minify
npx wrangler deploy --config field/wrangler.staging.jsonc --minify
~~~

Confirm the Worker version, project reference, media limit and absence of scheduled triggers. Check that /api/config works, /api/visits returns 401 without a session and unlisted users get 403. A missing binding should give a setup error. Check actual permission boundaries before importing any real data. For rollback, disable the field route or restore the last known good field Worker version. Disable the dedicated database login if needed. Preserve all database records, local drafts and objects. Test backup restoration on a separate project before any live migration.

## Supplier review and launch progress

Before deploying this version, apply the additive supplier register migration to the dedicated rehearsal schema. Existing drafts and acceptance history stay intact. Earlier acceptances without a reviewed link are excluded and flagged. Preserve those rows for manual reconciliation. Old clients can still save drafts. Close older tabs and refresh the app before review.

- Without an active independent reviewer, keep using Sync draft. The Worker checks for another eligible person at submission, including when an offline queue reconnects. A past visit contributor cannot accept or return that visit.
- The reviewer checks the registration file attached to the entire visit, the registered legal name and the registration number. For the China rehearsal only, the Worker normalises letter case, Unicode width and whitespace, plus registration hyphens. It does not verify a number against an official registry. An exact match requires an explicit decision to link. A new company requires confirmation. Conflicting names or numbers require clarification before proceeding. Return the visit for corrections. Do not invent a new registration to bypass a conflict.
- Acceptance links the original candidate and event version to a stable S-number in the same transaction. A competing acceptance must refresh and recheck the proposed match. Operator totals use only the records they can see. Reviewers see all accepted records. Drafts, returns and pending submissions add no coverage.
- Track each distinct model by supplier and supplier model code (SKU). Repeated models count once. Missing codes or conflicting category assignments are excluded. The category breakdown uses normalised product category names. Each covered category needs at least three suppliers with three distinct models each. The 120 supplier total counts each company once. Check the separate count for suppliers with three models. These private rehearsal counts do not indicate inventory received or publication.

## Local recovery drill

Run the register tests, then the full drill against a disposable local PostgreSQL instance with matching major versions of pg_dump and pg_restore on PATH.

~~~sh
node --test scripts/qa/register.test.mjs
node scripts/qa/field.mjs --wrangler --restore
~~~

The drill creates a private temporary archive and a fresh database in the same disposable cluster. It checks all field rows, sequence positions, file and part digests, restricted-role permissions and quota enforcement. It removes only the temporary restoration database and archive. It does not test hosted Auth, role recreation on a fresh cluster, offsite retention, device-only drafts or external object backups.

## Rehearsal on the trip equipment

- Sign in online with the assigned operator and wait for Offline ready. Start in the browser or installed app you will use throughout. Reopen offline. Create one candidate, two categories, three distinct products and three tags. Each product currently has one candidate unit. A C-number identifies a visit candidate, not a deduplicated legal supplier. P-numbers identify product records. Keep the UUIDs for cross-checks. Relabelling keeps the previous tag reserved.
- Select a phone photo, a document and a DJI clip transferred through Files. Classify and link each. Keep originals. Wait until copying finishes before closing. The shared staging limit is 64 MiB across all files. Use a short test clip. Check local free space, camera model and file format. Test larger media separately before relying on the workflow.
- Use Sync draft to share with a second operator by code. When a reviewer is assigned, include a fictional registration number, a company registration attachment and model codes. Use Submit for review when ready. Reconnect in the foreground. Interrupt a large upload, force-close, reopen offline, then reconnect and retry twice. Check counts and hashes. Upload progress is recovered from the last acknowledged 4 MiB part. Keep the original through review and compare with the original camera checksum.
- Have the second operator add evidence and make an overlapping edit. Inspect the server version before choosing which copy to keep. There is no automatic merge. Copy any conflicting work you want to retain before choosing Use server copy.
- On another device, verify and download each file. Confirm byte counts and SHA-256, play the entire clip and check content and permissions. Return a document with a reason. Confirm an unrelated account has no access. Replace the file, submit and independently review again. The same rejected bytes cannot be submitted under another filename. Acceptance is private.
- Record device, iOS version, app mode, network, tested version, free space, officer IDs, visit and file IDs, elapsed time, failures, reviewer and outcome. Repeat on mobile data and on mainland China networks. Test sign-in expiry and low storage. Keep a separate field record until all tests pass.

## Private object storage rehearsal

The deployed configuration remains capped-postgres. Apply the additive media location migration after the supplier register migration for this branch. Existing reservations stay in PostgreSQL. The storage location belongs to the individual file and cannot be switched by the browser. There is no automatic migration or deletion of evidence.

Run the following on the same disposable loopback setup to exercise the optional backend. The test creates a temporary local Wrangler configuration and deletes it at shutdown. No hosted bucket or Cloudflare billing change is needed.

~~~sh
node scripts/qa/field.mjs --wrangler --r2
~~~

The Worker selects private-r2 only with an explicit FIELD_STORAGE change and a private FIELD_MEDIA R2 binding. Access goes through the same authenticated Worker routes. Immutable object keys contain a UUID and part index. A lost database acknowledgement can be retried with the same bytes. Keep the binding available for reads and interrupted uploads if the default changes back.

Do not use this rehearsal configuration for original field footage. The shared 64 MiB limit still applies in both modes. A future hosted rollout needs a separately authorised private bucket, a sizing and retention decision, object backup and restore validation, reconciliation of abandoned uploads, and tests on actual devices with full-sized clips. The database drill alone cannot restore external objects.

## Shared file budget

The database reserves each file’s full size on first registration. Concurrent reservations compete for the same 67,108,864 bytes. Identical retries keep their original reservation. The limit covers original payload bytes only. Database indexes, metadata, history and database overhead are additional. There is no automatic release for abandoned uploads or rejected evidence. Preserve audit history. Check the remaining budget before each run.

~~~sql
select reserved,67108864-reserved as available from field.media_budget;
~~~

## Known limits

Drafts and file parts live in browser storage and can be evicted or accessed by someone with the unlocked device. Signing out does not erase them. Use one assigned profile per device and keep a separate secure backup. Reconnect to sign out. Clear confirmed file copies only after review. Removed or interrupted files may leave local parts or database reservations for later reconciliation. There is no automatic retention policy yet. Review downloads can consume significant memory on a phone. Use a desktop for large-file review until device limits are measured. The test fixture provides no evidence of actual iOS, DJI, mainland connectivity, hosted email, backup recovery or live Auth performance.
