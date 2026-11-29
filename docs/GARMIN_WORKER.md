# Durable Garmin Fetch/Refresh

Day and activity Fetch/Refresh run as durable Postgres jobs. The API authenticates,
validates and enqueues; a configured worker executes the existing bounded Python
helper, retains originals and projects/reconciles evidence. API and worker may run
on different machines. Neither the phone nor hosted API needs an inbound
connection to the worker, a Python installation, or local Garmin token files.

This supports targeted day/activity requests and explicit incremental day sync.
The worker also executes explicit [Calculate all](DAILY_CALCULATION.md) scoring
jobs with a separate completed-day cursor; primary V148 is required before
deploying that worker revision. These jobs use retained primary data only.
It does not implement archive import or automatic scoring. Recalculate remains an explicit retained-data-only operation. GETs do not
start provider downloads. Strava remains authoritative for its canonical metrics;
Garmin matching, walking policy and immutable source history are unchanged.

## Setup

Apply primary Flyway through V147 and separate detail through V007. The detail database
requires a dedicated non-owner worker login with membership in
`sportos_worker_data`. V006 grants database CONNECT; table grants alone are
insufficient because V001 revoked PUBLIC connection access. Never use the API or
schema-owner login for a running worker.

On the trusted workstation, establish Garmin login as before:

```sh
pnpm garmin:setup
pnpm garmin:login
pnpm garmin:import-session -- --legacy-account
```

The user enters passwords/MFA in the terminal. Import validates the existing
protected session file, extracts only the pinned SDK's three session fields,
encrypts them and binds them to the maintained account/connection. It does not
store a password, profile or email as ownership identity. The initial operator
command deliberately supports only the existing maintained legacy account; it is
not a public multi-user Garmin sign-in flow. Other owners cannot borrow that
session. Import is rejected while a connection has queued/running work.

The connection records the trusted workstation's IANA time zone. API future-date
validation and worker day checks use that calendar independently of server time
zones. Do not infer an account's Garmin calendar from a browser or provider UTC
start time.

Configure the worker's private environment:

```dotenv
SPORTOS_GARMIN_WORKER_ENABLED=true
# Optional: disable only uploaded CSV/XLSX imports on a separate provider worker.
SPORTOS_IMPORT_WORKER_ENABLED=false
SPORTOS_WORKER_DATABASE_URL=<primary-dispatcher-login>
SPORTOS_WORKER_DATA_DATABASE_URL=<primary-owner-scoped-worker-login>
SPORTOS_ACTIVITY_DETAIL_WORKER_DATA_DATABASE_URL=<separate-detail-worker-login>
SPORTOS_PROVIDER_CREDENTIAL_KEYS=<existing-versioned-key-ring>
SPORTOS_PROVIDER_ACTIVE_KEY_ID=<active-key-id>
# Optional; default is the isolated garmin:setup interpreter.
SPORTOS_GARMIN_PYTHON=<absolute-interpreter-path>
SPORTOS_UPLOAD_DIR=<persistent-private-original-storage-directory>
```

Run `pnpm dev:worker` or the built worker entry. The worker must have the pinned
`tools/garmin/requirements.txt` environment, repository helper code and persistent
original-file storage. `SPORTOS_IMPORT_WORKER_ENABLED=false` leaves Garmin
execution and original retention enabled; it only prevents uploaded-file job polling.
Retained JSON remains in the separate detail database;
original FIT/ZIP bytes remain outside Postgres. An operator moving/replacing a
worker must preserve the blob backend or allow explicit original recovery before
claiming its cache is complete. Hosted source views read retained database
resources, not worker-local artifact paths.

`SPORTOS_GARMIN_LOCAL_FETCH_ENABLED` is a compatibility setting for older direct
helper tools. It no longer enables API Fetch/Refresh. In legacy deployments,
availability combines the account connection with a ready heartbeat newer than
90 seconds. Wake deployments configure `SPORTOS_GARMIN_EXECUTION_ENABLED=true`
for both capability and enqueue checks, allowing requests while the worker sleeps.
Credential decryption and actual provider availability are validated on execution.

[Wake mode](WORKER_WAKE.md) was activated on GCP on 2026-11-17 with matching API
readiness configuration. Signed transport and Neon suspension passed; see the
[activation record](implementation/issue-260-activation.md) for remaining live
acceptance. Do not merely disable heartbeat on a legacy deployment.

## Credential boundary

`garmin_connections` stores owner-bound status, revision and calendar metadata.
`garmin_credentials` stores only a bounded AES-256-GCM envelope with random nonce,
versioned key ID and authenticated data binding owner, connection, Garmin and
session format/version. The API and dispatcher cannot read session ciphertext.
The owner-scoped worker-data role alone reads/rotates it. Encryption keys stay in
private runtime configuration, outside the database; retain old keys during
rotation. Never log a session, helper stdin/stdout or credential envelope.

The pinned SDK supports in-memory session import/export. `worker_bridge.py`
accepts a fixed bounded private stdin protocol and returns updated session state
only to its parent worker. It accepts no password, owner, arbitrary URL, path or
shell operation. It never writes session files. Updated sessions are encrypted and
committed under the current fenced job lease before their operation result is
used. Connection revision checks prevent overwriting another credential update.

Expired/rejected credentials produce `GARMIN_REAUTHORIZATION_REQUIRED`. Reconnect
with a fresh interactive login and explicit import after active work is terminal.
The original workstation token file is not kept in sync with worker rotations;
reimporting an old file is not a substitute for reconnecting.

## API and clients

- `GET /garmin/connection`: current account capability, date/time cursor and active
  job metadata.
- `POST /garmin/sync`: enqueue an inclusive cursor-day-through-today refresh. Empty
  body; the server derives the range from the connection calendar and cursor.
- `POST /daily/:date/garmin` and `POST /activities/:id/garmin-detail`: return HTTP
  202 with public job metadata; body permits only `refresh`.
- `GET /garmin/jobs/:id`: owner-scoped status.
- `POST /garmin/jobs/:id/cancel`: request cooperative cancellation.
- `POST /garmin/jobs/:id/retry`: enqueue a new bounded attempt after failure or
  cancellation. Empty mutation bodies; normal browser CSRF/native bearer auth.

Foreign and missing identifiers produce the same generic response. Public jobs
contain target, status, phase, attempt count and allowlisted error code, never
owners, leases, credentials, raw results or local storage paths.

A connection serializes requests because its refresh credentials may rotate.
Identical active requests return the same job; another target gets a busy result.
Later requests for the same date are allowed. Exact retained source bytes converge;
changed evidence adds immutable versions. Terminal failures retain successful
categories and previous versions. Durable rate-limit rescheduling waits 15 minutes
without consuming the retry budget; stale leases recover with bounded attempts.
An orderly worker interruption releases work for later execution. Only the current
lease holder may publish primary/detail/blob results; repository-owned transactions
compose with the worker's fencing transaction. Immutable auxiliary retention may
safely outlive an interrupted cross-database publication.

The **Sync Garmin** control is on web Overview and native Home, and on both
Providers screens. Navigation reads capability only. A fresh connection or V147
upgrade seeds the cursor at midnight two calendar days ago in its Garmin time
zone. General sync starts from the earlier of the cursor and two calendar days
ago and processes through today in date order. It refreshes all eight categories
on the cursor day and later dates. For earlier dates in the recent overlap it
rechecks the summary and activity discovery, plus any other category that lacks
complete retained coverage. A recent successful empty response can therefore be
checked again on the next run. A last refresh yesterday at 19:00 still re-fetches
yesterday's final steps and late uploads. The end date is fixed when queued.
A new click after midnight includes the new day.

Each day is a separate fenced worker claim. Its successful completion atomically
checkpoints the next job date and advances the connection cursor only if the day
is newer (or it completes the initial unprocessed seed). The cursor timestamp is
the worker completion time for that new day. Replaying an already processed day
leaves both cursor fields unchanged. Explicitly fetching one day retains evidence
for that date without advancing general sync progress. Failure, cancellation and
lost leases do not checkpoint the affected day. Earlier successful days remain
retained and checkpointed. Retry starts a new inclusive window using the current
cursor and recent overlap. Late arrivals outside the overlap can be fetched
explicitly. Active duplicate sync
clicks return one job; after completion another click creates a fresh refresh,
even on the same day. There is no once-per-day gate. The server bounds a job to
3,661 days. No browser date, owner or cursor is accepted on the sync endpoint.

Web and native submit jobs and poll status, then reload retained day/activity data.
Web uses the shared durable-job poller, capped at 120 checks/10 minutes for
targeted fetches or 200 checks/10 minutes for general sync. Native
checks at most 24 times over two minutes. Both offer manual continuation,
cancellation and retry. Screen teardown stops transport/polling, not the server
job. Reopening discovers active work. Navigation never enqueues a new fetch.

## Validation

`node scripts/test-garmin-worker-db.mjs` requires a fresh loopback-only disposable
Postgres cluster through `SPORTOS_GARMIN_DISPOSABLE_ADMIN_URL`. It runs Flyway fresh
and populated upgrades for both databases, verifies retained fixture survival and
CONNECT grants, and executes the non-owner worker suite. CI runs this without
private database secrets. The normal Neon migration/role gates remain in place.

Implementation and sanitized live validation: [issue 226](implementation/issue-226.md)
and [cursor sync #248](implementation/issue-248.md).

## GCP hosting

See [native GCP worker deployment](gcp-worker-deployment.md) for GitHub merged-PR
deployment, systemd and manual service controls. The package includes the pinned
Python helper and installs its wheels offline. This is prepared infrastructure,
not evidence of a deployed worker; egress, credentials, migrations and source
availability must be verified before activation.
