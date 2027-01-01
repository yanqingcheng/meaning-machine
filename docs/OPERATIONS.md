# Operating the live service

The release target is the existing Cloud Run service in `us-east1`.
The Firebase App Hosting manifest describes an alternative deployment.
It does not configure this service. Keep project identifiers, account settings,
credit amounts and credentials outside the repository.

## Release and rollback

Use Python 3 with requests, Git, Node 22 and an authenticated cloud CLI. Set
`GOOGLE_CLOUD_PROJECT` to the destination project. Supply a short-lived access
token in `GOOGLE_OAUTH_ACCESS_TOKEN` through a credential helper. Disable shell
tracing. The token must never appear in build arguments or the uploaded source.

1. Check the diff, commit, and run `python3 scripts/release.py build` from a clean
   repository root. Only the committed archive goes to Cloud Build. Inspect the
   type check, test suite, production build and image push before staging.
2. Run `python3 scripts/release.py stage BUILD_ID`. Record the previous serving
   revision and the new candidate. Staging pins the current serving revision
   at 100%. The candidate URL uses the same production data and credentials.
3. Check the candidate homepage, admin and contributor pages, session response,
   and atlas redirect. Expect a live session, the intended launch mode, JSON
   from the public snapshot with the correct CORS origin, and 401 for anonymous
   admin and personal API requests. Don't copy session payloads to logs.
   Use the real domain for Turnstile and Google login.
4. Run `python3 scripts/release.py route REVISION` with the candidate revision.
   Repeat the checks on the real domain. Open `/admin` with the owner account
   and confirm that Refresh fetches a new snapshot. Then run
   `python3 scripts/release.py sync-jobs REVISION` to update both jobs.
5. To roll back, route to the previous revision by name and recheck the domain.
   Sync jobs to a known good release image if needed. The earlier source-only
   deployment has no corresponding job image. Routing changes do not undo
   database writes, migrations, job executions or billing changes.

### Existing infrastructure

The build identity `release-build` reads source and writes logs in
`PROJECT-releases-us-east1`, and pushes to the regional Artifact Registry
repository `app`. Sources and logs have a seven-day lifecycle. Keep the two
most recent images. The web identity `web-runtime` has Firestore and Firebase
Auth access, self-scoped signing for recovery, and access to individual secrets.
Revisions use up to four instances, concurrency 12 and 1 GiB per instance.
The template preserves existing environment variables and secret version pins.

Cloud Scheduler uses the `job-trigger` identity with invoke access on the two
Cloud Run jobs. Check both the trigger status and the job execution result.

| Job | UTC schedule | Command | Check |
| --- | --- | --- | --- |
| review-worker | Every 15 minutes | `node worker.cjs` | Pending screening moves to human review. Failed items stay queued. |
| media-backup | 02:15 daily | `node scripts/r2-backup.mjs backup` | New nonempty dated object in the private archive bucket. |

Each job has its own identity. The review worker uses Firestore, Gemini and
media credentials. The backup job uses media credentials and create-only access
to `PROJECT-private-backups-us-east1`. Its archive limit is 256 MiB and
50,000 files. Check capacity before increasing traffic. A second successful
backup for the same UTC date cannot overwrite the first.

## When something goes wrong

- In `/admin`, pause new generation, contributions or publication independently.
  Refresh to confirm the change. Work already in flight can finish. Pausing
  generation includes personal keys and screening. Users retain access to their
  collections, exports and withdrawals. Resume one control at a time.
- Inspect aggregate failures and the queue. Check Cloud Run request status,
  latency and job completion without logging tokens, URLs containing credentials,
  uploaded data or answers. Use `/admin/review` for manual screening. Only an
  owner decision can publish endorsed material.
- For a secret rotation, add a version, update all affected runtime references,
  test a candidate, and verify jobs before disabling the old version.
  Changing the token secret invalidates private return links and signed URLs.
- If the dashboard is inaccessible, use an authorized Firestore operator
  to update only the affected boolean fields in `config/runtime` with an
  update-time precondition. Preserve the other settings. Never open database rules.

## Costs and data quality

Daily limits count project-funded operations in UTC. Text includes drafting
and screening. Cost estimates use fixed per-call assumptions and can include
failed attempts. Event counts include repeat visits and sharing changes.
Do not interpret them as unique users or exact abandonment rates.

Check the Gemini monthly spend cap separately from the project-wide alert.
The cap uses gross estimates and can lag. Other projects share the billing
account. Confirm actuals, credit redemption and auto-reload in the provider
consoles. Cloud Monitoring exposes Firestore operations and Cloud Run requests.
Cloudflare provides R2 usage. Neither a dashboard estimate nor a snapshot of
shared credits enforces a limit. Update the optional display variables from
the environment at staging time. Record the credit snapshot date in UTC.

## Recover data

Deletion protection is enabled on the default database. Check that daily
Firestore backups are READY, less than a day old after the initial run and
retained for seven days. Restore a selected backup into a new isolated database
in the same location. Restrict access, validate counts and representative
records, reconcile deletions, then recover only approved missing records.
Never switch the site to a stale database or publish from a backup.
Remove the temporary database when validation is finished. Follow
[private media recovery](R2-RECOVERY.md) for R2. The media and database
snapshots have independent timestamps.

## Verification record, 2027-01-01

The production image from `c04f509` passed TypeScript, 23 tests and the
standalone build. The real domain passed checks after rollout, rollback
and rollout again. A disposable guest restored the same account, exported
and deleted it. Replaced links and deleted credentials failed. The guest
could not access owner telemetry or change pause controls. A cloud browser
rendered synthetic admin data at widths 360, 412 and 1280 and refreshed.
Both scheduled jobs completed. A synthetic private WebP survived the recovery
drill. An isolated Firestore collection survived export, removal and import.

Outstanding evidence includes a full scheduled database restore, owner
verification of the updated dashboard, live endorsement and withdrawal
of a designated public test entry, and reconciliation with provider bills.
See the [operational backlog](BACKLOG.md) for notification delivery.
