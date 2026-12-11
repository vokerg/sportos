# Architecture

## Goal

Replace spreadsheet formulas with a canonical, auditable sports-data system while preserving source provenance, deterministic score explanations, account ownership, conservative external-provider ingestion, and cited read-only generated analysis.

```text
OIDC provider -> opaque API session + CSRF
                         |
                         v
       account-bound pooled connection -> forced RLS + same-owner constraints
                         |
        +----------------+-------------------+
        |                                    |
        v                                    v
browser XLSX/CSV -> upload storage   Strava OAuth -> encrypted credential envelope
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
 activities + provider_activity_links   performance_events
          |                               |
          +---------------+---------------+
                          v
                    scoring_rules
                          |
                          v
        daily_metrics + score_ledger + daily_score_snapshots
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

## System boundary

SportOS is an authenticated account-scoped monorepo. Postgres is authoritative for accounts, external identities, sessions, ownership, provider connection metadata, encrypted credential envelopes, OAuth state, sync cursors, job leases, audit history, provenance, canonical facts, rule versions, official current scores, append-only score snapshots, and append-only analysis-run metadata. Workbook bytes remain outside Postgres behind a replaceable storage contract. Generated guidance is not authoritative state.

The API authenticates an opaque server-side session, validates CSRF for unsafe methods, reserves one pooled connection, establishes the authenticated account on that connection, runs repository-owned transactions, and clears the context before release. Angular renders API truth and explicitly separates generated guidance from official records. Its authenticated shell lazy-loads one route per major workflow. The Daily Log retains the dense canonical table and adds a Quick entry mode backed by the same owner-scoped manual-save scoring transaction; `/monthly-stats` provides deterministic calendar-bucket comparisons, `/dynamics` provides true calendar-day trailing-window movement with explicit coverage, a reusable selected-day sheet provides bounded highlights, and `/daily/:date` owns the exhaustive day read/edit/provenance workflow without duplicating scoring logic in the browser. `/activities` and `/activity/:id` read canonical activity facts directly through a separate account-scoped repository; they do not read the day ledger or Run Lab performance events. See [Activities](ACTIVITIES.md).

Background processing uses two database identities. A narrow dispatcher may discover and lease import, provider-sync, and rule-change jobs across accounts but cannot read provider connections or credentials, source rows, canonical facts, scoring rules, ledgers, performance data, analysis audit rows, or authentication data. A separate worker-data identity establishes the persisted owner before decrypting provider credentials or executing account data work.

Polling remains the compatibility default. The GCP worker activated issue #260's
[opt-in wake mode](WORKER_WAKE.md) on 2026-11-17: authenticated hints, bounded
passes across all five queues and disconnected idle pools. Signed transport and
Neon suspension passed; the application-origin check remains explicit in the
[activation record](implementation/issue-260-activation.md). Postgres retains
job/lease authority and the same account boundaries.

Read-only analysis is an API-only composition boundary. The authenticated web Chat
hosts the existing athlete MCP server over an in-memory transport bound to each
session account, with bounded model tool use, citation validation and redacted
append-only audit metadata; see [CHAT.md](CHAT.md). Fixed account-scoped tools return sanitized facts, deterministic calculations, citations, and data-quality flags. An optional generator may summarize those results but cannot invoke repositories, issue SQL, select an owner, or write official data. The only analysis write is an append-only audit insert through a repository whose database grant is limited to `SELECT, INSERT` on `analysis_runs`.

The optional remote [ChatGPT plugin](CHATGPT_PLUGIN.md) hosts the same five athlete
read tools on the API over stateless Streamable HTTP. Its separate OAuth code/PKCE
flow binds a real browser-approved account to expiring MCP-only credentials; it
does not expose the stdio fixed-account runtime. The model sees only retained
evidence and cannot use those credentials on ordinary API routes. V145 is an
API-only authentication control plane; canonical reads retain account context
and read-only transaction boundaries. External ChatGPT prose is outside the
internal Chat citation validator and answer-audit boundary.

## Architectural invariants

1. External `(issuer, subject)` maps to one immutable internal account UUID; mutable profile attributes are not ownership identity.
2. Every user-visible record has an explicit owner or documented shared-system exception.
3. Runtime identities are non-superuser and separate from the Flyway/schema owner.
4. API and worker-data access is account scoped by forced PostgreSQL RLS.
5. Account context is set on one reserved pooled connection and reset before release.
6. Valid foreign identifiers are indistinguishable from nonexistent identifiers at the API boundary.
7. Same-owner composite foreign keys prevent cross-account provenance, provider, canonical, rule, and job links.
8. Owner columns are immutable after insertion.
9. Queue dispatch is separated from owner-scoped data execution.
10. Raw input is retained before normalization with source, batch, record key, hash, owner, and source-specific metadata.
11. Uploaded bytes stay outside Postgres; storage keys, roots, and paths are private.
12. Provider authorization material remains server-side inside authenticated encrypted envelopes; the browser and dispatcher never receive it.
13. Provider credential encryption uses AES-256-GCM with versioned key IDs and owner/connection/provider/version additional authenticated data.
14. Provider-native identifiers are primary identities within a connection; workbook/provider overlap is resolved only by a documented deterministic policy.
15. Unsupported or ambiguous provider records are retained with warnings rather than guessed or discarded.
16. Official scoring is deterministic domain output and does not depend on Angular, providers, or generated text.
17. Every score contribution identifies the exact rule UUID, inputs, reason, and calculation payload.
18. Rule UUIDs are immutable semantic versions; enabled effective ranges are account scoped and cannot overlap.
19. Preview is read-only; rule publication and affected score replacement are atomic.
20. Re-imports and repeated provider delivery converge within an owner without duplicate canonical facts.
21. Postgres is authoritative for job state and leases; only the current lease owner may progress or complete work.
22. Sessions are opaque, digest-backed, bounded by idle/absolute expiry, revocable, and protected by session-bound CSRF.
23. Public dates are real `YYYY-MM-DD` calendar values normalized at repository boundaries.
24. Canonical exports are owner scoped, versioned, range bounded, deterministic, count checked, and assembled from one repeatable-read snapshot.
25. Raw cells, formulas, raw provider payloads, upload hashes, storage internals, account IDs, authentication data, credential envelopes, source bytes, prompts, and generated analysis are excluded from canonical export.
26. Analysis accepts only a fixed tool allowlist with exact, bounded inputs; models and browsers cannot provide owner identifiers, SQL, repository names, or arbitrary filters.
27. Totals, trends, comparisons, and official score explanations used by analysis are deterministic application output.
28. Generated observations may cite only evidence keys returned by the executed tool; invalid output falls back safely.
29. Imported/user-authored narrative and private source metadata are excluded from the generation boundary and never treated as instructions.
30. Analysis audit rows are owner scoped, append-only for the API role, and omit raw questions, generated answers, and canonical fact payloads.
31. Generated guidance, uncertainty, suggestions, and official records remain visibly and structurally distinct.

## Identity, sessions, and authorization

Authentication control-plane tables:

- `accounts`
- `external_identities`
- `auth_sessions`
- `auth_transactions`

SportOS supports OIDC Authorization Code with PKCE and configured personal
password/Google-only owner sign-in. OIDC identity uses the provider's immutable
issuer/subject pair; personal password mode uses a configured scrypt verifier
for the fixed legacy account, not a stored plaintext password. Browser and
native sessions are opaque and digest-backed; browser CSRF tokens are also
stored only as digests. Sign-out revokes the server-side session.

The migrated single-user data belongs to fixed legacy account `00000000-0000-4000-8000-000000000001`. One explicitly configured OIDC issuer/subject may claim that account atomically; a second identity cannot claim it.

Runtime database identities:

- `sportos_app` — authentication control plane, provider authorization callbacks, account-scoped API data, and append-only analysis audit inserts;
- `sportos_legacy` — fixed legacy-account local CLI and compatibility tests;
- `sportos_worker` — narrow cross-owner queue dispatcher;
- `sportos_worker_data` — account-scoped import, provider-sync, and recomputation execution;
- `sportos_data` — shared no-login privileges, excluding authentication, provider credential, and analysis-audit control planes.

Credentialed CORS accepts one configured web origin. Unsafe cookie-authenticated
requests, including browser analysis `POST` routes, require the readable CSRF
cookie to be echoed in `X-SportOS-CSRF` and matched to the active session digest.
Native clients instead send an explicit, revocable `smo_` bearer session without
cookies or CSRF; mixed credentials and browser-token substitution are rejected.
Browser-only approval still requires a real session and CSRF. Remote MCP has its
own `smc_` OAuth grant for the read-only resource, not ordinary application API
access. See [mobile authentication](AUTHENTICATION.md#mobile-ios-authentication-issue-187)
and [remote MCP authentication](CHATGPT_PLUGIN.md#authentication).

See [ADR 0005](adr/0005-authentication-and-data-ownership.md), [ADR 0007](adr/0007-read-only-ai-analysis.md), [AUTHENTICATION.md](AUTHENTICATION.md), and [AI_ANALYSIS.md](AI_ANALYSIS.md).

## Ownership, provider, and analysis migrations

- V105.1 creates upgrade-safe runtime-role placeholders.
- V106 creates identity/session tables, creates and backfills the legacy account, adds non-null owners, converts global identities to account scope, replaces links with same-owner foreign keys, enables forced RLS, and recreates owner-aware views.
- V107 removes owner/private identity fields from the public performance view.
- V108 separates dispatcher and worker-data authorization, restricts authentication-table grants, removes broad future grants, and makes ownership immutable.
- V109 creates provider connections, encrypted credential envelopes, OAuth transactions, sync jobs, activity links, and a bounded webhook inbox; it applies forced RLS, direct least-privilege grants, and migration-time privilege assertions.
- V110 creates append-only owner-scoped `analysis_runs`, grants only `SELECT, INSERT` to `sportos_app`, denies worker/legacy access, and asserts those privileges during migration.
- V112 promotes imported workbook `All` totals to the current authoritative score, adds append-only `daily_score_snapshots`, exposes `score_status`, and adds the explicit account-scoped Strava recalculation path. Snapshot privileges keep the queue dispatcher out of score history.
- V113 adds `manual` daily-score authority and the `manual_edit` snapshot trigger. Manual fact writes retain a private source record, expose current authority in canonical export v2, and preserve prior versions in append-only score history.
- V114 versions the bike achievement rule so a single canonical bike activity must cover at least 10 km and exceed 20 km/h average speed for its 1,000-point bonus. The prior definition remains retained as a disabled rule version.
- V115 replaces distance-specific run achievements with an account-scoped universal pace ladder. It adds explicit achievement grouping and point-multiplier semantics, selects only the highest qualifying tier per activity, multiplies it by completed 5 km blocks, atomically recomputes non-imported affected scores, appends score snapshots, and preserves the former 5k/10k rules as disabled UUID-backed history.
- V116 preserves the strict V115 pace rules as disabled immutable versions, adds explicit `rounded_5k_blocks` semantics, activates inclusive favourably rounded pace-rule versions, atomically recomputes non-imported affected scores, and records both raw and rounded eligibility inputs in the ledger.
- V117 preserves the strict V114 bike rule as a disabled immutable version, accepts a bounded 0.1 km/h tolerance around the 20 km/h target, and atomically recomputes calculated affected scores with the replacement rule UUID.
- V118 makes `bonus_points` the sole current daily bonus value, reclassifies imported manual bonuses without changing their authoritative totals, migrates canonical bonus activities and current snapshot facts, versions the manual bonus rule, and removes the duplicate `power_points` column.
- V119 adds manual Garmin CSV as an upload kind plus owner-scoped `garmin_observations`, forced RLS, same-owner raw provenance, overlap-safe identities, and dispatcher privilege assertions. It does not change canonical or score tables.
- V122 adds the canonical `track` run subtype so Strava TrackRun activities remain filterable without changing scoring authority.

Existing upload, batch, source-record, canonical, performance-event, rule, audit, daily, and ledger UUIDs are preserved during ownership backfill. Provider ingestion adds links rather than rewriting pre-existing workbook provenance. Analysis adds audit metadata only and does not rewrite canonical or scoring rows.

## Data and job layers

### Upload storage and metadata

`uploaded_files` stores account-owned metadata only. The `UploadStorage` contract lives in `packages/importers`; local objects use opaque keys and mode-`0600` writes. Public contracts omit object keys, roots, paths, bytes, hashes, and owner internals.

### Import jobs

`import_jobs` persists owner/upload/batch links, phase, progress, attempts, lease state, cancellation, result, and sanitized errors.

The dispatcher claims a job with `FOR UPDATE SKIP LOCKED` and returns the persisted owner. The worker-data executor establishes that owner before reading/writing account data. The transactional importer uses one account-bound connection; progress/cancellation callbacks use separate short owner-scoped connections so they do not deadlock the importer transaction.

### Manual Garmin CSV staging

Garmin CSV imports reuse the upload and import-job path. Exact files deduplicate
by account, import kind, and SHA-256. Known report rows are retained in
`source_records` before an account-scoped `garmin_observations` projection is
upserted by report type and source date. Weight observations also include a
normalized measurement fingerprint because the source can contain distinct
measurements in the same minute. Identical overlaps remain unchanged; corrected
weekly values replace only the current staging projection while all raw versions
remain linked and inspectable.

Garmin staging does not write canonical activities, daily metrics, score ledgers,
or score snapshots. See [ADR 0009](adr/0009-manual-garmin-csv-staging.md).

### Provider connections and credentials

`provider_connections` exposes user-safe connection status, granted scopes, expiry, cursor, last sync, and sanitized errors. `provider_credentials` contains only the encrypted envelope: key ID, algorithm, nonce, ciphertext, authentication tag, and envelope version.

The API and worker share the same external key ring through deployment secrets. The active key encrypts new or refreshed tokens; retained older keys decrypt existing envelopes during rotation. Envelope additional authenticated data binds ciphertext to the immutable owner, connection, provider, and version, preventing ciphertext transplantation.

`provider_oauth_transactions` stores one-time hashed state with owner, provider, safe return path, and expiry. Callback completion requires the initiating authenticated account and required Strava scope.

### Provider sync jobs

`provider_sync_jobs` is a durable queue separate from upload-only jobs. It persists owner, connection, mode, requested range, cursor, page/count state, attempts, leases, cancellation, sanitized errors, result, and linked import batch.

The dispatcher sees only queue lifecycle columns. The worker-data executor establishes the claimed owner, decrypts credentials, serializes refresh rotation through the database connection row, fetches bounded activity pages, and stops on an empty page. Rate-limit responses move the job back to queued with a durable retry time and do not consume the retry budget.

Incremental sync starts 72 hours before the connection high-watermark to replay recent activity start times. A targeted range leaves the general watermark in place. Page, counts, and the job high-watermark are persisted after each committed page so stale recovery or retry resumes safely.

### Raw provider provenance and cross-source identity

Every fetched provider activity is inserted into `source_records` under a `strava` import batch before canonical mutation. Unknown activity types remain warning-bearing raw records. Raw payload size is bounded and optional map/polyline fields are removed before a final truncation fallback.

`provider_activity_links` records provider activity ID, canonical activity ID, latest raw source record, deterministic fingerprint/version, availability, and provider update time.

Identity policy for a previously unseen provider activity:

1. one exact candidate matching canonical type, start instant, distance, and moving time is linked;
2. no candidate creates a new Strava canonical activity;
3. multiple candidates produce `POTENTIAL_DUPLICATE` and no canonical write.

When linking an existing workbook/manual fact, its source fields, values, and provenance are unchanged. Later provider updates mutate only Strava-owned canonical activities. Provider-linked running performance is written only for provider-owned canonical activities, avoiding duplicate performance facts for a workbook overlap.

### Explicit provider-detail storage boundary

Canonical/provider references and encrypted Strava credentials remain in the
primary Neon project. Activity navigation reads canonical facts and bounded
coverage metadata only. Provider GETs read retained data without upstream calls;
authenticated POST Fetch reuses a complete current version or downloads missing
resources, and POST Refresh explicitly requests a new version. The API resolves
the provider reference under account context and retains detail through a separate
Neon project with its own schema owner and non-owner `sportos_app` role. Forced RLS
uses the same account context; there are no cross-project foreign keys. Neither
runtime nor migration credentials are derived from the primary connection.

Strava detail/streams/laps/zones are derived caches versioned by the latest compact
summary hash. Garmin has separate immutable identity/hash resource chunks and a
private original-byte manifest. Primary V124 stores only compact Garmin identity,
matching/link/status/provenance/audit; detail V002 stores queryable rich resources,
and original FIT/ZIP bytes remain in private file/blob storage. Retention precedes
compact reconciliation, so retries converge without a distributed transaction.

The Garmin local bridge is opt-in, restricted to the non-production
`dev-single-user` legacy account and the existing protected workstation login.
Hosted/other owners can view retained data but cannot use workstation tokens.
Explicit missing-data fetch searches a capped compact date window, requires a
unique conservative match, then runs targeted extraction. No page visit, rich
Strava prerequisite, bulk catalog download or scoring write is introduced.
See [Activities](ACTIVITIES.md), [local Garmin operation](GARMIN_SINGLE_ACTIVITY.md)
and [ADR 0010](adr/0010-garmin-activity-reconciliation.md).

### Rule versions and recomputation

A rule family is `(owner_id, code)` and a version is `(owner_id, code, version)`. A GiST exclusion constraint prevents overlapping enabled inclusive ranges within an account.

Activation records the authenticated account as actor. The dispatcher claims the audit job; the worker-data executor establishes the owner and atomically closes the superseded range, enables the proposed UUID, recomputes affected totals, replaces ledger rows, and completes the audit.

Grouped achievements are mutually exclusive per canonical activity. A rule with the `completed_5k_blocks` multiplier calculates `floor(distance_m / 5000) × configured points`; the ledger records the overall pace, selected tier, completed-block count, per-block value, awarded total, and exact rule UUID. Separate runs are evaluated independently and never combined to create distance blocks or a faster aggregate pace.

Swim achievements use canonical moving duration per kilometre from V136. The
explicit `moving_pace_s_per_km` metric keeps historical elapsed-pace rule UUIDs
reproducible. Missing moving time fails closed without elapsed/provider fallback.

### Imported score authority and explicit recalculation

When a workbook row has a valid numeric `All`, the import transaction stores
that total as the current score with `score_status = 'imported'`. It does not
apply SportOS achievement bonuses. The live ledger uses one clearly labeled
workbook-total entry without a rule or activity link, while the source record
and raw workbook row remain available for provenance. Rows without `All` keep
the normal deterministic calculation path.

Every score write appends an owner-scoped `daily_score_snapshots` row before
updating the fast `daily_metrics` read model and live ledger. The migration
seeds the prior state as `legacy_migration`; later workbook imports, manual
recalculations, and rule recomputations record their trigger. Snapshots are
append-only for runtime roles, and the current row remains the normal read
path.

`POST /daily/:date/recalculate` is the explicit authority transition. In one
account-scoped transaction it rebuilds run, bike and swim from canonical sources,
resolves steps/workout from positive manual overrides then retained Garmin
projections then conservative imported/stored fallbacks, clears manual bonus
and workbook All authority, and appends a calculated snapshot/ledger. It accepts
an existing daily row or Strava/exact Garmin step evidence; otherwise it returns
a bounded conflict. Rule publication skips imported rows.

V126 adds immutable compact strength evidence with same-owner source-version
foreign keys, forced RLS and append-only API/worker-data grants. Set JSON stays in
the separate detail database; source retention publishes compact evidence before
scoring can use it. Scoring reads only primary projections. Unknown/partial or
unlinked evidence preserves prior workout points. Source-version references stay
in the owner UI/snapshots and are excluded from generation. See SCORING_RULES.md
for the versioned classification and 1,000-points-per-three-working-sets policy.

The full daily page also exposes a distinct targeted Strava refetch. It queues
a durable `webhook_refresh` provider job with a bounded timestamp window that
covers the selected Strava-local calendar date across UTC offsets. The browser
polls that account-scoped job with a fixed limit and invokes the normal daily
recalculation only after ingestion succeeds. Corrected or newly added Strava
activities can therefore update the selected score without making provider
synchronization an implicit score write.

`PUT /daily/:date/facts` is the manual authority transition. It accepts only
bounded canonical daily facts, creates a private manual source batch and source
record, and replaces only prior manual activities for that date. Workbook and
provider activities remain intact as source-owned context. Run and bike totals
are calculated from entered indoor, outdoor, and unspecified distances; each
component becomes a manual activity, with an unspecified remainder kept as the
`unknown` subtype. The editable bonus value is an exact manual override rather
than an additive second bonus source. The write appends a `manual_edit` snapshot,
recomputes through deterministic rules, and sets `score_status = 'manual'`.
Rule publication recomputes those facts without granting source activities
authority and preserves the manual status.

### Read models, analysis, and export

Invoker-security views operate over RLS-filtered tables and partition window functions by owner before omitting owner fields from public shapes.

Repositories provide narrow boundaries for daily score explanations, bounded cockpit summaries, account-scoped longitudinal facts, performance/provenance reads, rule workflows, import/provider diagnostics, and strict canonical export. Monthly and rolling aggregation treat absent rows as missing coverage and run in deterministic application code. Provider credentials and raw payloads are never part of public read models or canonical export.

The analysis tool service reuses the daily read service under the authenticated account. It emits fixed-shape facts, deterministic statistics, exact source/rule/activity identifiers, score authority status, and data-quality flags. It excludes filenames, notes, sheet names, hashes, rule codes/names/descriptions, and rule-name-derived ledger reason text before any external generation.

The generator boundary is provider-neutral. The deterministic fallback is the default. An explicitly configured HTTPS JSON endpoint may receive the bounded question plus sanitized official record and citation allowlist. Its output is accepted only when it matches the exact three-section schema and every observation cites returned evidence. Otherwise the fallback is used.

`analysis_runs` stores a question digest, bounded tool input summary, citation keys, generator metadata, outcome, and data-quality status. The raw question, generated text, facts, prompts, tokens, and user profile are not retained.

## Runtime flows

### Strava connect

1. Authenticated browser asks the API to connect Strava with a safe local return path.
2. API creates random state, stores only its digest with owner/expiry, and returns the Strava authorization URL.
3. Strava callback is handled under the current session; state is atomically consumed and required scope is checked.
4. API exchanges the one-time code server-side.
5. Tokens are encrypted with owner/connection-bound AES-GCM and stored with user-safe connection metadata.
6. Angular redirects back to the provider panel and never receives tokens or envelope fields.

### Provider worker

1. Authenticated API enqueues initial backfill, incremental, or webhook-refresh work.
2. Dispatcher claims globally and returns only job/owner/connection/range/cursor metadata.
3. Worker-data executor establishes the persisted owner.
4. Near-expiry credentials are refreshed and atomically rotated.
5. Worker fetches pages, writes raw rows, conservatively normalizes, commits counts/cursor, and continues until an empty page.
6. Rate limits durably reschedule; cancellation and stale leases preserve committed progress.
7. Terminal job/connection/batch state remains under the same owner.

### Disconnect

1. API loads/decrypts authorization under the authenticated owner and attempts remote revocation.
2. Remote failure does not prevent local safety cleanup.
3. Credential envelope is deleted.
4. Queued jobs are cancelled; running jobs receive cooperative cancellation.
5. Connection metadata/provenance remains for audit while future synchronization is disabled.

### Read-only analysis

1. Authenticated Angular submits a bounded question plus one fixed tool request; no owner identifier is accepted.
2. The API validates exact fields, real dates, ordered ranges, limits, and question length.
3. Requests to mutate authoritative data are refused before tool or generator execution.
4. The tool service enters the authenticated account context and retrieves only the fixed read model.
5. Deterministic application code computes totals/comparisons and emits sanitized facts, citations, and quality flags.
6. Missing data uses deterministic insufficient-data guidance. Otherwise the configured generator runs; invalid or unavailable external output falls back deterministically.
7. The API inserts an owner-scoped audit row containing only digest/metadata/source identifiers.
8. Angular renders generated guidance separately from official evidence, quality flags, citations, and audit reference.

## Package responsibilities

| Package or app | Responsibility |
|---|---|
| `apps/api` | OIDC/session/CSRF, provider OAuth, account context, HTTP validation, orchestration, reads, analysis tools/generation validation, audit inserts, export delivery |
| `apps/web` | authenticated accessible cockpit, provider workflows, and separated generated/official analysis UI; no authoritative calculations or credential handling |
| `apps/worker` | split queue dispatch and owner-scoped import/provider/rule execution; legacy CLI |
| `packages/shared` | serialization schemas, real-date utilities, canonical export contract |
| `packages/domain` | pure aggregation, scoring, reconciliation, rule validation, preview logic |
| `packages/db` | identity/session/provider/analysis-audit persistence, account context, typed schema, RLS-compatible repositories, dispatcher, leases, audits, reads, export assembly |
| `packages/importers` | storage, XLSX/Garmin CSV extraction, provider adapter/cipher contracts, normalization, warnings, import transactions |
| `packages/analytics` | pure analytics without database dependencies |
| `flyway/sql` | append-only migrations, grants, ownership constraints, RLS, views, indexes, privilege assertions |

## Current risks

- Workbook assumptions are based on a small known sample.
- Local source storage is single-host and needs coordinated database/object backup.
- Production OIDC/Strava registration, runtime-role provisioning, key management, monitoring, backup/restoration, and account deletion require deployment operations beyond source code.
- The dispatcher is trusted for queue lifecycle only; its credentials require strict isolation.
- Postgres polling adds periodic load; wake-up acceleration must preserve durable claims.
- Strava fixtures exercise documented contracts but cannot replace production sandbox/limited-athlete operational testing.
- Provider webhook subscription verification and inbox processing are not yet operational.
- Provider-local dates are retained conservatively; a broader cross-provider time-zone/locale decision remains future work.
- Rule recomputation, canonical export, and the initial analysis tool ranges remain intentionally bounded.
- Citation validation proves that generated observations reference returned evidence; it does not prove perfect semantic entailment for every external-model sentence.
- Operators enabling external generation are responsible for endpoint retention, regional processing, access control, vendor terms, and monitoring.
- Append-only analysis audit metadata must be incorporated into any future audited account-deletion workflow.

Milestone sequencing is tracked in [ROADMAP.md](ROADMAP.md).

### Garmin auxiliary activity reconciliation

Primary V124 stores compact Garmin identity, matching metadata, immutable source
versions and decision audits. Dedicated detail V002 retains source resource
versions even before a canonical link exists. Linking/reverse reconciliation
never changes canonical fields or scores, never creates Garmin-only canonical
activities and never requests rich Strava data. Local Connect authentication and
FIT parsing remain #99 prerequisites; bulk archive #98 is deferred. See
[ADR 0010](adr/0010-garmin-activity-reconciliation.md).

### Explicit Garmin day evidence

`GET /daily/:date/garmin` reads compact retained coverage and never contacts Garmin.
Explicit POST uses the existing local-helper policy. Detail V003 retains bounded
immutable category payloads before primary V125 publishes owner-scoped day versions
and current attempt pointers. Connect evidence stays separate from CSV observations;
explicit recalculation can consume retained steps and strength projections.
Partial retries preserve prior versions;
activities reuse the existing reconciliation/resource path. The dispatcher and
worker-data roles cannot access these new day tables. See
[Garmin day operation](GARMIN_DAY_FETCH.md) for fixed categories, bounds and failure
semantics. Today's explicit fetch remains provisional even with full category
coverage. Owner-scoped head metadata records successful check times separately
from immutable content versions; pre-completion evidence requires a post-day
check, and failed attempts cannot finalize it. Recalculation remains explicit.

## Non-scoring walking history

V128 expands Activities/Garmin identity constraints with `walk` and preserves
immutable matching-policy audits under versions 1/2/3. Strava Walk ingestion and
retained-source replay share the adapter, snapshot builder and owner-scoped
provider repository. Walking stays outside scoring rules, official calculations,
performance events and workout completeness; all-day Garmin steps are unchanged.
See [walking history and operations](WALKING_ACTIVITIES.md).

## Provider metric projections (#112)

Primary V129 stores immutable bounded scalar projection versions and observations
alongside one current processing checkpoint per activity/provider. Original
provider resources remain in the separate detail database. Canonical core fields
keep their current source authority; provider disagreements remain independent
and extended metric selections are deterministic read output. Projection writes
occur only after explicit retention/cache reuse, link review or retained-only
reprocessing/backfill. Navigation reads compact identity and primary projections,
never downloads or processes provider JSON. Source/version membership checks,
forced RLS, explicit runtime grants and immutable history protect the new model.
A current-source check under the reconciliation lock and full-precision inspection
timestamps prevent stale/out-of-order publication. These two database commits do
not pretend to be a cross-database transaction. See [metric operations](ACTIVITY_METRICS.md).

## Running effort projections (#122)

Primary V133 adds independent immutable per-run/provider/target analytical results and mutable current heads. The pure running-effort module calculates pause-excluded windows from retained native stream/FIT evidence and source-backed Strava summary estimates. It never changes canonical/scoring/performance authority. Current source references, expected mutable-resource fingerprints and precise inspection timestamps guard publication under the reconciliation lock. Original resources remain auxiliary; navigation reads compact projections only. Explicit provider retention and retained-only processing/backfill own all writes. See [running effort operations](RUNNING_EFFORTS.md).

Algorithm v4 excludes fully evidenced stopped distance as well as duration.
Unknown Strava recording gaps separate independently calculated sections; the
explicit coverage qualification is permitted by primary V134. V135 bounds
measured target shortfalls to 0.1% capped at 10 m and allows explicit pause-boundary
qualifications. Sparse Strava stopped markers bracketed by moving samples, with
at most 10 m drift and a resume within 30 seconds, can preserve continuous
analytical coverage; selected windows crossing these markers remain qualified. Longer targets
without continuous evidence remain labeled summary estimates.

## Private heatmap route aggregation

The personal heatmap route API (`GET /heatmap/routes`) is a session-authenticated,
read-only primary-database feed with optional auxiliary detail reads. It performs a bounded keyset page over
canonical `activities` with an indexed lateral lookup of the newest trusted normalized Strava
`provider_activity_links` / `source_records` snapshots, under account
context and forced RLS. The same trust selector powers the existing
single-activity summary fallback. Primary provider links independently gate
Garmin-only identities: an available Strava identity always blocks FIT fallback.
For each bounded page, up to 50 compact route projections and relevant retained
resource metadata are batch-read under a separate auxiliary owner context and
validated against primary source identity/version, algorithm, state, timestamp,
Strava summary visibility and retained FIT manifest. MultiLineStrings retain
recording gaps. Invalid, missing or over-budget geometry is omitted with
page and quality coverage; auxiliary failure falls back to primary Strava
summaries. No rich payload access, provider token, upstream request, new
persistence, tile server or public GPS cache is involved. See [Heatmap route feed](ACTIVITIES.md#heatmap-route-feed-137).

## Unified distance leaderboard (#151)

V137 adds immutable owner-scoped performance match decisions and a current head
per Excel event. Same-owner foreign keys, forced RLS, source/run validation and
append-only audit enforcement preserve original provenance across re-imports.
The pure deterministic matcher uses workout identity rather than exact interval
timing, allowing multiple record distances to share one canonical Strava run.
The primary-only leaderboard combines unchanged Excel achievements with current
measured effort heads, preferring historical Excel time and exposing alternatives
without duplicate activity/target ranks. Run Lab uses this as its sole results
table, with bounded offset pagination and a deduplicated total from the same SQL
statement. Global ranks survive paging; original event detail remains available
without a separate history table. Summary estimates, stale/failed values
and provider whole-run events never rank. Algorithm v5 extends measured efforts
to marathon. Explicit bounded local catch-up reuses retained evidence or existing
authenticated Fetch Detail POSTs; ordinary sync and GETs remain summary-first.
See [operations and timing semantics](DISTANCE_LEADERBOARDS.md).

## Historical Excel run reconstruction (#154)

An explicit bounded local operator fills missing run dates from retained daily
workbook totals or running achievements. Existing canonical runs suppress creation;
one summary represents the day without claiming a known number of workouts. Raw
source references and bounded reconstruction metadata distinguish these from
recorded provider sessions. Full-distance historical timing is optional; GPS,
start time, device and moving time are not invented.

V138 extends audited match decisions with a separate historical method validated
against owner-scoped workbook provenance/date/distance/subtype. Ordinary Strava
identity checks remain unchanged. Preview is read-only; apply shares the account
reconciliation lock and is atomic/replay-safe. The operator performs no scoring,
ledger, snapshot, rule or provider mutations. See [policy](HISTORICAL_RUN_ACTIVITIES.md).


## Durable Garmin execution (#226)

The API now submits owner-scoped day/activity jobs and never invokes Python for UI
Fetch/Refresh. `packages/garmin-runtime` contains the shared existing bounded
execution/retention/reconciliation pipeline, with API-compatible server exceptions;
it is a server runtime package, separate from pure domain/analytics packages.
`GarminJobRunner` runs it under fenced owner context and separate detail-worker
credentials. Encrypted primary session envelopes and a private in-memory Python
protocol replace dependence on API-local token files. A shared-system heartbeat
exposes capability freshness without host or owner data. Primary V143/V144 and
detail V005/V006 define jobs, ownership, credentials, immutable targets and narrow
worker grants. See [Garmin workers](GARMIN_WORKER.md) for lifecycle, role, storage,
calendar and deployment constraints. Official scoring remains separate.
