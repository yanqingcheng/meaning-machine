# Private media recovery

Run `node scripts/r2-backup.mjs backup` daily with the app's R2 endpoint,
access keys and both bucket names. Set `BACKUP_BUCKET` to a private Cloud
Storage bucket with public access blocked, soft delete off and a seven-day
deletion rule. Cloud Storage applies lifecycle changes asynchronously.
Use the job's metadata identity or inject a short-lived
`GOOGLE_OAUTH_ACCESS_TOKEN` for manual use. The backup job needs object
creation only in Cloud Storage. Keep recovery and drill permissions separate.

The job creates `r2/YYYY-MM-DD` once per UTC day. It lists private WebPs,
reads each at its listed ETag and checks the uploaded archive's MD5 and length.
The archive ends with a JSON index and its four-byte big-endian length.
An upload over 256 MiB or 50,000 files fails to bound costs. Check job
failures and compare counts with prior days. A failed or unexpectedly small
snapshot needs investigation before the last good one expires. New writes
during listing may be absent until the following day.

## Recover missing media

1. Pause writes and account changes. Match each requested key against current
   Firestore records, ownership and any later deletions. If the database was
   restored too, reconcile erasures first. Omit any uncertain key.
2. With Cloud Storage read permission, pipe a JSON array of those exact
   private keys into `node scripts/r2-backup.mjs restore YYYY-MM-DD`, using
   the date of a known good snapshot. Keep keys out of shell history and logs.
3. The command checks the source bucket and every requested checksum before
   writing. It creates missing objects only, then reads each back. On failure,
   investigate before resuming writes. A partial restore can be repeated.
   Verify the contributor's private view and resume writes.
4. Public copies and the atlas are excluded. Rebuild through the app's
   publication path only after confirming current endorsements and approval.
   Never replay an old public snapshot.

## Exercise recovery

Run `node scripts/r2-backup.mjs drill` with Cloud Storage create, read and
delete permissions. It backs up a synthetic WebP under a random private
prefix, removes it, checks rejection of an incomplete selection, restores
twice, verifies the bytes and headers, then checks cleanup in both services.
