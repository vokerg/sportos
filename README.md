# SportOS

Web **Chat** answers training questions using retained athlete MCP evidence.
See [chat setup](docs/CHAT.md) to configure the server-side DeepSeek connection.

SportOS is a local-first, account-scoped sports-data cockpit for importing training records, synchronizing provider activity, preserving source provenance, calculating deterministic scores, reviewing canonical results, and producing cited read-only analysis.

> **Project status:** the foundational roadmap is complete through issue [#16](https://github.com/vokerg/sportos/issues/16), and routed frontend follow-ups are complete through #54. The primary schema is defined through Flyway V149, with the dedicated activity-detail database initialized by its own migration set. The [open GitHub issues](https://github.com/vokerg/sportos/issues) are the active work backlog; [AGENTS.md](AGENTS.md) defines eligibility, selection, and maintainer-only exclusions.

## Release versioning

Every commit merged into `main` gets an immutable `rNNNNNN` Git tag, beginning
with the merge that introduces the versioning workflow. Web, API and worker
continue to deploy independently; a Git tag identifies source, not proof of a
successful deployment. See [Main-commit release versions](docs/RELEASE_VERSIONING.md)
for tagging, recovery and how to match deployed SHAs to releases.

## What SportOS can do

### Import and preserve training data

- Upload supported `my_sport` and running-performance XLSX workbooks from the browser.
- Validate file type, ZIP signature, workbook readability, filename, and a 20 MB size limit before queuing work.
- Keep uploaded bytes outside Postgres behind a replaceable storage contract.
- Upload supported Garmin CSV reports manually, retain raw rows, and converge overlapping observations in account-scoped staging without changing activities or scores.
- Process imports through durable Postgres-backed jobs with leases, progress, retries, cancellation, and stale recovery.
- Retain raw workbook rows before normalization and link them to canonical activities, daily metrics, and performance events.
- Re-import identical data transactionally and idempotently without duplicating canonical facts.
- Review import history, row-level diagnostics, warnings, and exact source provenance.
- Explicitly reconstruct missing historical run Activities from retained Excel evidence, with labelled day summaries and unchanged imported scores; see [historical backfill](docs/HISTORICAL_RUN_ACTIVITIES.md).

### Connect and synchronize Strava

- Connect Strava through OAuth without exposing access or refresh tokens to the browser.
- Encrypt provider credentials with versioned AES-256-GCM envelopes bound to the account, connection, provider, and envelope version.
- Run initial backfills and incremental synchronization through durable provider jobs.
- Refresh rotating credentials server-side and resume safely across pagination, retries, rate limits, cancellation, and stale leases.
- Persist bounded raw provider snapshots before normalization.
- Lazily fetch and owner-scope full provider detail resources in a separate Neon project, while keeping provider identity and credentials in the primary project.
- Use provider-native identity first, then apply a conservative exact/no-match/ambiguous cross-source policy.
- Preserve existing workbook provenance when one exact Strava activity matches an existing canonical activity.
- Retain Strava walks as non-scoring activity history, with conservative Garmin linkage and [retained-source backfill](docs/WALKING_ACTIVITIES.md).
- Retain unsupported or ambiguous provider records with warnings instead of guessing or discarding them.
- Preview/replay pending retained Garmin identities with `pnpm garmin:reconcile -- --all` (add `--apply` to link), without provider downloads or score changes.
- Acquire Garmin rich activity evidence through native JSON first, with feature coverage checks, bounded grouped execution and selective FIT fallback. Original FIT remains an explicit per-activity option. See the [coverage audit and benchmarks](docs/GARMIN_RICH_ACQUISITION.md).
- Stage compact Garmin identity metadata and conservatively reconcile it with existing canonical activities, preserving corrected Strava values; retained Garmin resources use the separate detail database. The optional [single-activity local extractor](docs/GARMIN_SINGLE_ACTIVITY.md) is implemented as #99’s first phase; live extraction, retention, cache reuse and matching passed; full archive ingestion remains follow-up work.
- Compare normalized Strava/Garmin activity-level values with independent processing status and existing canonical authority. Reprocess retained evidence without downloads; use the [bounded operator backfill](docs/ACTIVITY_METRICS.md) for history.
- Use explicit Fetch, View retained data, and Refresh controls for Strava/Garmin on an activity; opening the page reads canonical facts and coverage only. Garmin displays source-specific session/running-dynamics metrics, laps, exercise sets and bounded raw resources. New Garmin downloads run as explicit durable jobs on a configured worker, including for hosted API clients; retained data can be viewed without a provider request. See [Activities](docs/ACTIVITIES.md) and [Garmin worker setup](docs/GARMIN_WORKER.md).
- Disconnect safely by attempting remote revocation, removing local credentials, and cancelling queued or running synchronization work.

### Review, score, and export canonical records

- Use **Update everything** on web Overview or mobile Home to import Strava, sync Garmin and recalculate in sequence. Repeat any time; keep the screen open for progression or return and continue. See [workflow behavior](docs/implementation/issue-268.md).

- Classify linked Garmin treadmill/track runs in activity labels and filters, including existing retained links, while keeping ordinary run labels concise.
- Browse daily summaries and inspect exact score-ledger, immutable rule-version, activity, source-record, and import-batch provenance.
- Treat imported workbook `All` totals as authoritative until an explicit recalculation or manual edit; the complete day retains its imported, calculated, or manual authority status; Daily Log shows compact Strava/Garmin retained-source icons.
- Create or edit canonical daily facts in the focused form or the Daily Log's Excel-like Quick entry grid. Enter and vertical-arrow commits use the same manual-save/recalculation path, Escape cancels the active cell, and edits retain provenance, replace only prior manual activities, and append immutable score history.
- Explicitly Fetch/View/Refresh [one Garmin day](docs/GARMIN_DAY_FETCH.md) from the complete daily page, retaining movement, energy, body measurements, supported wellness and matched/staged activities as evidence without recalculation.
- Recalculate a selected date from canonical source activities, resolving steps and workout points from positive manual overrides, retained Garmin evidence and imported/stored fallbacks and replacing any manual bonus override with rule-derived bonuses; a Strava-only date can still create a daily row without changing scores implicitly during synchronization.
- From the full daily page, refetch a bounded calendar-day window from Strava to ingest newly added or corrected activity snapshots, then recalculate that date only after the durable provider job succeeds.
- Explore running performance, personal-best views, event detail, and source attribution in Run Lab.
- Preview scoring-rule changes without writes.
- Publish immutable rule versions with non-overlapping account-scoped effective ranges.
- Recompute affected scores atomically through audited background jobs.
- Reconcile persisted score totals against deterministic domain calculations.
- Award the highest qualifying universal run-pace tier per activity, using favourable 0.1 km and 0.1 min/km eligibility rounding and multiplying by rounded completed 5 km blocks.
- Score indoor cycling at 750 base points/km (7,500 per 10 km), outdoor at 600/km and unspecified at 650/km; preserve historical Excel totals until explicit recalculation.
- Award 1,000 cycling bonus points per completed 10 km in each qualifying ride, retaining the 20 km/h target with its 0.1 km/h tolerance.
- Multiply the highest qualifying moving-pace swim tier by each completed kilometre in that swim.
- Export bounded, versioned `sportos.canonical-export.v3` JSON from one repeatable-read snapshot, including each daily score's authority status.
- Exclude raw cells, formulas, provider payloads, credentials, account identifiers, storage internals, prompts, and generated analysis from canonical exports.
- Open the web Stats hub for Monthly Stats and the Average Pace / Speed report. The latter combines time/distance-weighted running and swimming pace or cycling speed from canonical Strava activities with total vs eligible training volume, shared date ranges, configurable thresholds, and activity drill-downs.
- Review canonical score, steps, run, bike, swim, workout, and bonus totals in Monthly Stats, and graph their true day-by-day trailing 7/20/30/60/365-day totals, averages, or positive activity-day frequency in Dynamics with explicit data coverage and an authoritative stacked 30-day score-contribution view.

### Ask cited, read-only questions

- Analyze either a bounded daily range or one persisted daily score breakdown.
- Keep totals, averages, extrema, comparisons, and official score explanations in deterministic application code.
- Return exact citation keys for canonical dates, activities, score-ledger rows, immutable rule versions, source records, and import batches.
- Separate generated observations, uncertainty, and suggestions from official SportOS evidence in both API contracts and the Angular UI.
- Reject requests to edit authoritative records before tool or generator execution.
- Add explicit uncertainty for insufficient data, conflicts, medical conclusions, recovery claims, and overtraining questions.
- Use a deterministic local fallback by default, sending no question or SportOS record outside the API process.
- Optionally call an operator-controlled HTTPS JSON generator with bounded sanitized evidence and strict citation validation.
- Store only append-only redacted audit metadata: a question digest, bounded tool input, citation identifiers, generator metadata, outcome, and data-quality status.

### Isolate every account

- Authenticate with OIDC Authorization Code + PKCE; SportOS stores no passwords.
- Map an immutable external `(issuer, subject)` identity to an internal account UUID.
- Use opaque server-side sessions with idle and absolute expiry, immediate revocation, HttpOnly cookies, and session-bound CSRF protection.
- Scope uploads, imports, jobs, providers, canonical facts, scores, rules, audits, analysis runs, performance records, and exports to the signed-in account.
- Enforce ownership with account-scoped constraints, same-owner foreign keys, immutable owner columns, and forced PostgreSQL row-level security.
- Return the same generic result for foreign and nonexistent identifiers to reduce account enumeration.
- Separate the narrow cross-account queue dispatcher from owner-scoped worker-data execution.

## ChatGPT plugin

The [ChatGPT plugin guide](docs/CHATGPT_PLUGIN.md) covers the optional authenticated
read-only MCP connection on the existing Render API, private SportOS packaging,
consent/revocation, deployment checks and current activation status.

## Local read-only athlete MCP

The [athlete MCP guide](docs/ATHLETE_MCP.md) documents five bounded local stdio
read tools and the shared versioned snapshot service. `pnpm athlete:snapshot`
creates a private JSON snapshot and comprehensive Russian report outside all Git
worktrees for manual IronMan handoff. An explicit trusted local account binding
and non-owner runtime connection are required. No provider fetch, canonical write
or automatic IronMan update occurs.

## Garmin worker requests

Explicit day/activity Garmin Fetch/Refresh now queues durable jobs for a configured
worker, including when the API and worker run on different machines. Garmin
sessions are encrypted in the primary database and available only to owner-scoped
worker execution. See [Garmin worker setup](docs/GARMIN_WORKER.md). Fetch remains
evidence-only; scoring requires explicit Recalculate.

The [worker idle-compute review](docs/WORKER_IDLE_COST.md) explains current Neon
keep-awake traffic and issue #260's proposed authenticated on-demand wake design.
The [wake implementation and operating guide](docs/WORKER_WAKE.md) preserves
polling as the compatibility default. GCP wake mode, signed transport and Neon
suspension are verified; the [activation record](docs/implementation/issue-260-activation.md)
lists remaining acceptance limits.

## Native iPhone client

The Expo/React Native workspace in `apps/mobile` reads the same authenticated
canonical API: Home/Daily, activities and sport detail, Run Lab, native GPS maps,
a bounded private heatmap, Dynamics and Monthly Stats. Local simulator validation
and production-bundle checks are recorded in the [mobile guide](apps/mobile/README.md).
Apple signing, physical-device acceptance and distribution remain human-controlled.

## Completed milestones

| Milestone | Delivered outcome |
|---|---|
| Trustworthy ingestion | Sanitized fixtures, transactional/idempotent imports, source provenance, score explanations, reconciliation, diagnostics, and documented scoring semantics |
| Usable local cockpit | Browser upload, durable import jobs, Rules Studio, audited recomputation, Daily Log, Run Lab, and canonical export |
| Accounts and integrations | OIDC sessions, per-account ownership, forced RLS, split worker authorization, encrypted provider credentials, and the first Strava adapter |
| Read-only analysis | Fixed authorized read tools, deterministic calculations, validated citations, safe generation fallback, append-only audit metadata, evaluations, and explicit generated-versus-official UI separation |

See [docs/ROADMAP.md](docs/ROADMAP.md) for milestone evidence and remaining operational gaps.

## Architecture

```text
OIDC provider -> opaque API session + CSRF
                         |
                         v
       account-bound pooled connection -> forced RLS + same-owner constraints
                         |
        +----------------+-------------------+
        |                                    |
        v                                    v
browser XLSX/CSV -> upload storage   Strava OAuth -> encrypted credentials
        |                                    |
        v                                    v
   import_jobs                       provider_sync_jobs
        |                                    |
        +---------- narrow queue dispatcher--+
                         |
                    persisted owner
                         |
                         v
              owner-scoped worker-data executor
                         |
                         v
              import_batches + source_records
                         |
          +--------------+----------------+
          |                               |
          v                               v
 activities + provider links       performance_events
          |                               |
          +---------------+---------------+
                          v
                    scoring_rules
                          |
                          v
        daily_metrics + score_ledger + score_snapshots
                          |
                          v
       owner-scoped read repositories + deterministic analysis tools
                          |                         |
                          |                         v
                          |            validated generator + safe fallback
                          |                         |
                          |                         v
                          |                 analysis_runs audit
                          |                         |
                          +------------+------------+
                                       |
                                       v
                   canonical export + Angular cockpit
```

Postgres is authoritative for accounts, external identities, sessions, ownership, provider metadata, encrypted credential envelopes, synchronization cursors, job leases, audit history, provenance, overlap-safe Garmin staging, canonical facts, rule versions, official current scores, append-only score snapshots, and analysis-run metadata. Uploaded source bytes remain outside Postgres. Generated guidance is non-authoritative and cannot calculate or persist official scores.

The runtime uses separate non-superuser database identities:

| Role | Responsibility |
|---|---|
| `sportos_app` | Authentication, sessions, account-scoped API work, provider authorization, and append-only analysis-audit inserts |
| `sportos_worker` | Narrow cross-account queue discovery and leasing only |
| `sportos_worker_data` | Owner-scoped import, provider-sync, and rule-recomputation execution |
| `sportos_legacy` | Fixed legacy-account local CLI and compatibility paths |
| Flyway/schema owner | Migrations only; never used by runtime processes |

For the complete invariants and data flows, read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Prerequisites

For the Vercel frontend and Render backend setup, including personal
username/password sign-in, see [Hosted deployment](docs/DEPLOYMENT.md).
Manual ARM64 image publishing and parallel Oracle preparation: [Oracle deployment](docs/ORACLE_DEPLOYMENT.md).

- Node.js 22
- pnpm 9.12.0
- a Neon PostgreSQL project and branch
- Flyway CLI 10 or newer on `PATH`
- an OIDC provider for normal sign-in
- optionally, a Strava API application
- optionally, an operator-controlled HTTPS JSON model endpoint

Use pnpm exclusively. Do not create npm or Yarn lockfiles.

## Quick start

```bash
git clone https://github.com/vokerg/sportos.git
cd sportos
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env
```

The example file contains placeholders. For a fresh development database, fill
in the connection settings below **before** running the migrations:

```bash
pnpm db:migrate
pnpm db:migrate:activity-detail
```

Before `pnpm db:migrate`, set the three Neon migration variables from `.env.example`: `SPORTOS_FLYWAY_URL`, `SPORTOS_FLYWAY_USER`, and `SPORTOS_FLYWAY_PASSWORD`, plus the runtime URLs for `sportos_app`, `sportos_worker`, `sportos_worker_data`, and `sportos_legacy`. Configure all four `SPORTOS_ACTIVITY_DETAIL_*` values against a separate Neon project before running `pnpm db:migrate:activity-detail`; neither runtime nor migration credentials are shared with the primary project. The migration identities are separate from every runtime identity.

SportOS uses API/web ports `3010`/`4210` by default. The supported development
setup uses the Neon URLs configured in `.env`.

### Inspect an existing database locally

If the target databases already have the schema required by this checkout, skip
the migration commands. Confirm the Neon project, branch, and database for each
URL before starting. Configure `DATABASE_URL` and
`SPORTOS_ACTIVITY_DETAIL_DATABASE_URL` with their respective non-owner
application connections; the activity-detail database must be in a separate
project. Do not copy schema-owner credentials into the runtime settings.

For inspection, use read-only database connections and run `pnpm dev:api` and
`pnpm dev:web` in separate terminals. Do not start `pnpm dev` or
`pnpm dev:worker` against a live database just to inspect it: they start a worker
that can process queued work. Skipping the worker alone does not make the API
read-only. Keep local development ports private and do not forward them while
using the development sign-in mode below.

### Configure local development auth

For this single-user hobby project, local development uses the fixed legacy account directly. No OIDC provider, login page, or browser session cookie is required:

```dotenv
SPORTOS_AUTH_MODE=dev-single-user
SPORTOS_API_ORIGIN=http://localhost:3010
SPORTOS_WEB_ORIGIN=http://localhost:4210
```

### Configure OIDC for hosted or multi-user deployments

```dotenv
SPORTOS_OIDC_ISSUER=https://identity.example.com
SPORTOS_OIDC_CLIENT_ID=sportos-local
SPORTOS_OIDC_CLIENT_SECRET=
SPORTOS_API_ORIGIN=http://localhost:3010
SPORTOS_WEB_ORIGIN=http://localhost:4210
SPORTOS_COOKIE_SECURE=false
```

To let one OIDC identity claim data migrated from the former single-user installation, configure both `SPORTOS_LEGACY_OIDC_ISSUER` and `SPORTOS_LEGACY_OIDC_SUBJECT` before that identity's first login. Keep the mapping stable until the claim is verified.

`POST /auth/dev-session` is available only when `SPORTOS_DEV_AUTH_TOKEN` is explicitly configured. Keep it unset outside isolated development.

### Optional Strava configuration

Register the exact callback URL with Strava, then configure the API and worker with the same provider secrets and encryption-key ring:

```dotenv
STRAVA_CLIENT_ID=
STRAVA_CLIENT_SECRET=
STRAVA_REDIRECT_URI=http://localhost:3010/providers/strava/callback
SPORTOS_PROVIDER_CREDENTIAL_KEYS=k1=<base64-encoded-32-byte-key>
SPORTOS_PROVIDER_ACTIVE_KEY_ID=k1
```

Generate a 32-byte key outside source control, for example:

```bash
openssl rand -base64 32
```

During key rotation, add the new key, retain older keys for decryption, and change `SPORTOS_PROVIDER_ACTIVE_KEY_ID`. Removing an old key before all stored envelopes rotate forces those connections to reauthorize.

### Optional external analysis generator

Read-only analysis uses the deterministic local fallback by default. External generation is opt-in:

```dotenv
SPORTOS_AI_JSON_ENDPOINT=https://model-gateway.example.com/sportos-analysis
SPORTOS_AI_MODEL=approved-model-name
SPORTOS_AI_API_KEY=
SPORTOS_AI_TIMEOUT_MS=15000
```

HTTPS is required except for localhost development. The external endpoint receives only a bounded question, sanitized official tool output, allowed citation keys, and the read-only policy. See [docs/AI_ANALYSIS.md](docs/AI_ANALYSIS.md) for the exact request and response contract.

## Run the application

Start the API, worker, and web application together:

```bash
pnpm dev
```

Open `http://localhost:4210`. In `dev-single-user` mode, the application opens
as the local legacy account; otherwise use the configured sign-in flow.

For focused work, `pnpm dev:api` starts only the compiled/watch API, while
`pnpm dev:web` and `pnpm dev:worker` remain available for separate processes.
The combined/API/worker launchers rebuild and watch the relevant backend projects
and restart exited runtime processes with bounded backoff. Database connections
and worker queue scans recover from transient disconnects after wake; interrupted
requests may still need a refresh. See [local recovery](docs/LOCAL_RECOVERY.md).

Dynamics loads all available daily history once and supports local linked chart zoom
and paginated heat-colored tables. Historical recalculation is reflected on Refresh
data or reopening the screen. See [Dynamics behavior and validation](docs/implementation/issue-271.md).

**Stats → Personal Records** shows all-time running, cycling and swimming times.
The Daily & rolling view shows the best day and trailing calendar-day averages by
metric, for all time or for a selected year. Running times use the Run Lab ranking.
Cycling and swimming use whole-session elapsed times within 1% of the target distance.

Daily and Dynamics charts include today and mark it Incomplete while Garmin and
Strava data may still arrive. Future dates are excluded. Use the date pickers to
choose an earlier end date when only completed calendar days are wanted.

## Cockpit workflows

The cockpit follows the browser's light/dark color preference automatically,
including forms, tables and charts. Preference changes apply without a page reload.

After authentication, the Angular cockpit provides:

- **Overview** — recent official score highlights and a selected-day quick sheet, with explicit paths to the complete ledger and day workspace.
- **Analysis** — cited daily-range or score-breakdown guidance, official evidence, quality flags, and audit reference.
- **Daily Log** — filterable canonical summaries and a trend chart. On phones, a paged list of scores links to the full day workspace. The desktop table opens a quick sheet when you select a row.
- **Daily Log Quick entry** — the exact editable manual fact fields, with a per-day durable Strava refresh followed by deterministic recalculation.
- **Daily score** (`/daily/:date`) — Overview shows daily totals, editing/recalculation, concise training sessions and Garmin day metrics. Manual total entries stay out of the session list. Score contains calculations and reconciliation; Sources contains workbook/provider provenance and explicit Garmin resource inspection.
- **Activities and Heatmap** — inspect canonical activities, their retained individual GPS maps, and the private all-time multi-route density map at `/heatmap` with sport/date filters, approximate-summary labeling and quality counts for existing retained Strava streams/detail or eligible Garmin FIT traces.
- **Run Lab** — paginated distance rankings, original-record detail, and provenance.
- **Rules** — a read-only scoring guide grouped by activity, with plain-language base rates, pace bonus ladders, distance-block examples and collapsible rule-version history.
- **Providers** — Strava connection, backfill, incremental sync, status, retry, cancellation, disconnect, and provenance.
- **Imports** — XLSX and manual Garmin CSV upload, durable job status, history, diagnostics, retry, cancellation, and reconciliation handoff. Garmin CSV uploads are staging-only and never trigger score recalculation; an explicit daily recalculation can consume exact `daily_summary` steps.
- **Export** — bounded canonical JSON export with deterministic ordering and explicit provenance.

The browser renders API truth only. It never receives provider tokens, selects an owner, normalizes canonical facts, computes official scores, or treats generated guidance as authoritative.

Each major workflow is a lazy-loaded Angular route behind an authenticated header. On compact screens, Menu opens all primary sections and sign-out. Route components own page-level orchestration; focused presentation components remain reusable between Overview, Daily Log, and the complete daily workspace.

## Local workbook import CLI

The fixed legacy-account CLI remains available:

```bash
pnpm import:local -- \
  --mySport=/absolute/path/to/my_sport.xlsx \
  --runDb=/absolute/path/to/running-performance.xlsx
```

## API surface

Public routes:

```text
GET  /health
GET  /auth/login?returnTo=/
GET  /auth/callback
POST /auth/dev-session        explicit local secret only
```

Authenticated routes:

```text
GET  /auth/session
POST /auth/logout

GET  /daily/summary?from=YYYY-MM-DD&to=YYYY-MM-DD&limit=365
GET  /daily/manual-facts?from=YYYY-MM-DD&to=YYYY-MM-DD&limit=365
GET  /daily/:date/garmin
POST /daily/:date/garmin
GET  /daily/:date/garmin/resources/:category
GET  /daily/:date/score-breakdown
POST /daily/:date/recalculate
GET  /daily/recalculation
POST /daily/recalculation
GET  /daily/recalculation/jobs/:id
POST /daily/recalculation/jobs/:id/cancel
POST /daily/recalculation/jobs/:id/retry

GET  /performance/leaderboard?distanceM=5000&limit=100
GET  /performance/best?distanceM=5000&limit=50
GET  /performance/events?distanceM=5000&from=YYYY-MM-DD&to=YYYY-MM-DD&limit=100
GET  /performance/events/:eventId

GET  /exports/canonical?from=YYYY-MM-DD&to=YYYY-MM-DD

POST /analysis/tools/execute
POST /analysis/answers

GET  /imports?limit=20&offset=0
GET  /imports/:batchId?diagnosticLimit=100&diagnosticOffset=0
POST /imports/upload
POST /imports/local-files
GET  /imports/jobs/:jobId
POST /imports/jobs/:jobId/retry
POST /imports/jobs/:jobId/cancel

GET  /providers/connections
POST /providers/strava/connect
GET  /providers/strava/callback
POST /providers/connections/:connectionId/sync
GET  /providers/connections/:connectionId/jobs?limit=20
POST /providers/connections/:connectionId/disconnect
GET  /providers/jobs/:jobId
POST /providers/jobs/:jobId/retry
POST /providers/jobs/:jobId/cancel

GET  /rules
POST /rules/preview
POST /rules/activate
GET  /rules/changes?limit=50
GET  /rules/changes/:changeId
POST /rules/changes/:changeId/retry
POST /rules/changes/:changeId/cancel
```

All unsafe authenticated routes require `X-SportOS-CSRF`. The API validates real dates, ordered ranges, maximum spans, positive distances, limits, UUIDs, exact tool fields, and bounded questions before repository execution.

## Repository layout

| Path | Responsibility |
|---|---|
| `apps/api` | NestJS authentication, account context, HTTP validation, provider OAuth, reads, exports, analysis orchestration, and audit inserts |
| `apps/web` | Angular authenticated cockpit and user-safe workflow states |
| `apps/worker` | Queue dispatch plus owner-scoped import, provider, and rule workers; legacy CLI |
| `packages/domain` | Pure deterministic scoring, reconciliation, rule validation, and preview logic |
| `packages/db` | Kysely schema, account context, repositories, jobs, audits, read models, and export assembly |
| `packages/importers` | Upload storage, XLSX/Garmin CSV extraction, provider contracts, normalization, warnings, and import transactions |
| `packages/shared` | Shared schemas, serialization, real-date utilities, and export contracts |
| `packages/analytics` | Pure analytics without database dependencies |
| `flyway/sql` | Append-only schema migrations, constraints, RLS, grants, views, indexes, and privilege assertions |
| `docs` | Architecture, roadmap, operational guidance, ADRs, and evidence |

## Validation

Run the root gates used by CI:

```bash
pnpm typecheck
pnpm test
pnpm build
```

The [CI workflow](.github/workflows/ci.yml) also runs focused architecture,
operational-contract and integration checks. See [CI coverage](#ci-coverage)
for the distinction between local disposable database tests and optional Neon
integration.

For database integration, create a disposable Neon branch/database whose name ends in `_test` or `-test`, apply the migrations with a separate schema-owner connection, and run the suites through their intended non-owner roles:

```bash
SPORTOS_FLYWAY_URL=postgresql://<schema-owner>:<password>@<test-project>.neon.tech/sportos_test?sslmode=require \
SPORTOS_FLYWAY_USER=<schema-owner> \
SPORTOS_FLYWAY_PASSWORD=<password> \
  pnpm db:migrate

SPORTOS_TEST_DATABASE_URL=postgresql://sportos_legacy:<password>@<test-project>.neon.tech/sportos_test?sslmode=require \
SPORTOS_OWNER_TEST_DATABASE_URL=postgresql://sportos_app:<password>@<test-project>.neon.tech/sportos_test?sslmode=require \
  pnpm --filter @sportos/db test:integration

SPORTOS_OWNER_TEST_DATABASE_URL=postgresql://sportos_app:<password>@<test-project>.neon.tech/sportos_test?sslmode=require \
  pnpm --filter @sportos/api exec vitest run src/analysis/analysis.integration.test.ts --no-file-parallelism

SPORTOS_TEST_DATABASE_URL=postgresql://sportos_worker:<password>@<test-project>.neon.tech/sportos_test?sslmode=require \
SPORTOS_WORKER_DATA_DATABASE_URL=postgresql://sportos_worker_data:<password>@<test-project>.neon.tech/sportos_test?sslmode=require \
  pnpm --filter @sportos/worker test:integration

SPORTOS_TEST_DATABASE_URL=postgresql://sportos_legacy:<password>@<test-project>.neon.tech/sportos_test?sslmode=require \
  pnpm --filter @sportos/importers test:integration
```

### CI coverage

The workflow has three jobs with different evidence boundaries:

| Job | Validation | External credentials |
|---|---|---|
| `build` | Frozen install, Angular architecture guardrails, deployment/wake/versioning/plugin contract checks, local recovery, performance operator checks, typecheck, workspace tests, offline Garmin extractor tests and build. Optional Neon integration also runs here. | Neon secret set required only for the Neon-specific steps below. |
| `garmin-worker` | Disposable PostgreSQL 16; fresh and populated-upgrade migrations of both primary and activity-detail schemas, retained fixture survival, detail CONNECT grants, non-owner Garmin and daily recalculation worker tests, idle/wake checks and Garmin day/JSON API integration. | None; uses an isolated runner-local database. |
| `gcp-worker-package` | Native release packaging, deployment tests, isolated release installation, Python tests and systemd unit verification. | None; no GCP or production VM access. |

When the complete Neon CI secret set is provisioned, `build` also migrates the
fresh primary test branch through the latest committed migrations (no fixed
V128 target), verifies a populated ownership upgrade from V105, and runs the
configured DB, athlete MCP, API analysis/personal-records, worker and importer
integration suites. The worker import/rule/provider steps collect JSON diagnostics
before a final assertion checks that all three succeeded; their temporary
`continue-on-error` settings do not make integration failures acceptable.

For the runner-local database gate, the workflow builds `@sportos/worker` and
runs `node scripts/test-garmin-worker-db.mjs` with
`SPORTOS_GARMIN_DISPOSABLE_ADMIN_URL` pointing to a fresh, disposable PostgreSQL
cluster at `127.0.0.1`, database `postgres`, and with Flyway on `PATH`. This
script creates databases and changes test-role passwords; never point it at a
shared, personal or production cluster. See [Garmin worker validation](docs/GARMIN_WORKER.md#validation).

A successful CI run is evidence of the checks actually executed, not proof of a
live provider connection, successful production deployment or a completed Neon
integration run when those steps were skipped.

The CI workflow expects dedicated Neon test branches and these repository secrets:
`SPORTOS_CI_FLYWAY_URL`, `SPORTOS_CI_FLYWAY_USER`,
`SPORTOS_CI_FLYWAY_PASSWORD`, `SPORTOS_CI_UPGRADE_FLYWAY_URL`,
`SPORTOS_CI_UPGRADE_FLYWAY_USER`, `SPORTOS_CI_UPGRADE_FLYWAY_PASSWORD`,
`SPORTOS_CI_UPGRADE_DATABASE_URL`, `SPORTOS_CI_LEGACY_DATABASE_URL`,
`SPORTOS_CI_APP_DATABASE_URL`, `SPORTOS_CI_WORKER_DATABASE_URL`, and
`SPORTOS_CI_WORKER_DATA_DATABASE_URL`. Keep these branches separate from user data;
the runtime roles remain non-owner and the Flyway role is migration-only.
When any of these secrets is missing, `build` records the missing configuration
in its job summary and skips the Neon-specific migration and integration steps.
The independent `garmin-worker` disposable database job still runs, as does
`gcp-worker-package`. Check the actual job/step results before reporting which
database invariants were validated; a green build alone does not establish that
the Neon-specific suites ran.

## Current limitations

The completed roadmap is a strong local and account-scoped foundation, not a finished hosted service. Work not yet implemented includes:

- full Garmin archive/bulk ingestion; targeted day/activity Fetch/Refresh and explicit incremental day sync with durable checkpoints are implemented through a configured worker;
- public multi-user Garmin sign-in/OAuth, list-wide rich-data coverage badges, richer provider charts, Google Sheets and other provider integrations;
- operational provider-webhook subscription verification and inbox processing;
- a broader cross-provider time-zone and locale policy;
- hosted object deletion, backup, restoration, and account-erasure workflows;
- managed key storage and automated credential-envelope migration;
- hosted monitoring, alerting, deployment, external rate limiting, and wake-up acceleration;
- streaming or durable hosted-scale export;
- hosted model-gateway operations, broader semantic evaluation, and additional analysis tools.

Track new product and operational work in individual [GitHub issues](https://github.com/vokerg/sportos/issues), using issue priority labels or explicit maintainer direction when needed. Deferred Garmin archive/incremental/enrichment work (#98–#100) and the remaining hosted worker/storage operations (#95) require an explicit human decision before an agent may begin them.

## Documentation

- [Activities and explicit provider detail](docs/ACTIVITIES.md)
- [Garmin worker Fetch/Refresh and incremental day sync](docs/GARMIN_WORKER.md)
- [Local Garmin setup and single-activity import](docs/GARMIN_SINGLE_ACTIVITY.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Authentication and ownership](docs/AUTHENTICATION.md)
- [Read-only analysis operations](docs/AI_ANALYSIS.md)
- [Canonical export v1](docs/CANONICAL_EXPORT.md)
- [First milestone evidence](docs/FIRST_MILESTONE.md)
- [Architecture decision records](docs/adr/)
- [Agent guidance](AGENTS.md)
- [Contributing](CONTRIBUTING.md)

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) before changing authentication, ownership, imports, providers, jobs, scoring rules, migrations, read models, analysis, or exports. For a generic next-task request, select an eligible open GitHub issue according to [AGENTS.md](AGENTS.md), checking active PRs and deferred/human-triggered exclusions first.

Per-run [running efforts](docs/RUNNING_EFFORTS.md) compare independently calculated retained Strava/Garmin windows with clearly labeled Strava summary estimates. Processing is explicit and pause-excluded; canonical facts, scores and Run Lab remain independent. Primary V135 is required for bounded distance and pause qualifications.

Distance leaderboard and private local reconciliation/catch-up operations: [guide](docs/DISTANCE_LEADERBOARDS.md).

## GCP worker operations

Native systemd deployment and GitHub start/stop/restart/status controls for the
existing small GCP VM are documented in [GCP worker deployment](docs/gcp-worker-deployment.md).
The pipeline is prepared only; activation requires the documented operator setup,
including internet egress and source-storage availability.
