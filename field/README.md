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

1. Confirm the separate staging project, Worker, private media tables, Auth identities, isolated email capture and lack of production credentials with a second operator. Keep the field schema outside exposed API schemas. For a fresh, empty Supabase staging project with Vault enabled, apply the SQL under field/supabase/migrations in filename order. Stop before the final provisioning migration if the dedicated service login has not been approved. Check migration history first. Never replay the storefront schema or either seed dataset here.
2. Create staging Auth identities only for approved staff. For private setup, use Supabase Auth admin generateLink with type invite in a trusted staging environment. Match the returned email and new Auth UUID to the approved recipient before granting a role. Deliver each recipient only their own staging origin followed by /#invite= and the URL-encoded hashed_token. Treat that value as a one-time credential. Never put it in the query string, source control, screenshots or logs. The client strips the fragment and waits for password submission before verification. Close any tabs running an older app before opening the invitation.

   Copy the Auth UUIDs into field.staff. Use distinct people and codes. Omit the reviewer row until an independent reviewer is appointed. Use Sync draft while review is unassigned because submission locks editing. Example placeholders follow.

~~~sql
insert into field.staff(id,code,role) values
  ('<first-auth-uuid>', 'FIELD-A', 'operator'),
  ('<second-auth-uuid>', 'FIELD-B', 'operator'),
  ('<review-auth-uuid>', 'REVIEW-A', 'reviewer');
~~~

3. The first four migrations leave the scoped database login disabled. The final staging-only provisioning migration creates a random password inside PostgreSQL and stores it in Vault. Configure a staging-only Hyperdrive origin using the direct Supabase host on port 5432, database postgres and user lotwise_field_worker. Use the restricted password through a trusted secret handoff. Set the origin limit to five, disable caching and require verify-full with the official Supabase CA. Keep the original app credentials separate. Keep credentials out of source control, logs and chat.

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

## Rehearsal on the trip equipment

- Sign in online with the assigned operator and wait for Offline ready. Start in the browser or installed app you will use throughout. Reopen offline. Create one candidate, two categories, three distinct products and three tags. Each product currently has one candidate unit. A C-number identifies a visit candidate, not a deduplicated legal supplier. P-numbers identify product records. Keep the UUIDs for cross-checks. Relabelling keeps the previous tag reserved.
- Select a phone photo, a document and a DJI clip transferred through Files. Classify and link each. Keep originals. Wait until copying finishes before closing. The shared staging limit is 64 MiB across all files. Use a short test clip. Check local free space, camera model and file format. Test larger media separately before relying on the workflow.
- Use Sync draft to share with a second operator by code. Use Submit for review when ready. Reconnect in the foreground. Interrupt a large upload, force-close, reopen offline, then reconnect and retry twice. Check counts and hashes. Upload progress is recovered from the last acknowledged 4 MiB part. Keep the original through review and compare with the original camera checksum.
- Have the second operator add evidence and make an overlapping edit. Inspect the server version before choosing which copy to keep. There is no automatic merge. Copy any conflicting work you want to retain before choosing Use server copy.
- On another device, verify and download each file. Confirm byte counts and SHA-256, play the entire clip and check content and permissions. Return a document with a reason. Confirm an unrelated account has no access. Replace the file, submit and independently review again. The same rejected bytes cannot be submitted under another filename. Acceptance is private.
- Record device, iOS version, app mode, network, tested version, free space, officer IDs, visit and file IDs, elapsed time, failures, reviewer and outcome. Repeat on mobile data and on mainland China networks. Test sign-in expiry and low storage. Keep a separate field record until all tests pass.

## Shared file budget

The database reserves each file’s full size on first registration. Concurrent reservations compete for the same 67,108,864 bytes. Identical retries keep their original reservation. The limit covers original payload bytes only. Database indexes, metadata, history and database overhead are additional. There is no automatic release for abandoned uploads or rejected evidence. Preserve audit history. Check the remaining budget before each run.

~~~sql
select reserved,67108864-reserved as available from field.media_budget;
~~~

## Known limits

Drafts and file parts live in browser storage and can be evicted or accessed by someone with the unlocked device. Signing out does not erase them. Use one assigned profile per device and keep a separate secure backup. Reconnect to sign out. Clear confirmed file copies only after review. Removed or interrupted files may leave local parts or database reservations for later reconciliation. There is no automatic retention policy yet. Review downloads can consume significant memory on a phone. Use a desktop for large-file review until device limits are measured. The test fixture provides no evidence of actual iOS, DJI, mainland connectivity, hosted email, backup recovery or live Auth performance.
