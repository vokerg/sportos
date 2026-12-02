# Authentication and account ownership

SportOS supports OpenID Connect (OIDC) Authorization Code flow with PKCE and an
explicit personal deployment mode. OIDC identities map from the immutable
`(issuer, subject)` pair to an internal `accounts.id` UUID. The personal mode
authenticates only the existing legacy account. Account UUIDs own uploads,
imports, canonical facts, scores, jobs, exports, rule configuration and analysis metadata.

## Personal hosted sign-in

The maintainer selected `SPORTOS_AUTH_MODE=single-user` for the initial hosted
deployment, postponing external identity-provider selection. Configure one
`SPORTOS_SINGLE_USER_USERNAME` and `SPORTOS_SINGLE_USER_PASSWORD_HASH` in Render.
The hash format is `scrypt-v1:<16-byte salt in hex>:<64-byte derived key in hex>`,
with scrypt N=65536, r=8, p=1. Generate a random password outside source control;
never put the plaintext password in deployment settings or logs.

`GET /auth/config` exposes only the login mode. `POST /auth/password` accepts
exactly username/password, requires the configured browser Origin, and issues
the same opaque session and CSRF cookies as OIDC. It always selects the fixed
legacy account; it cannot register users or choose another owner. Wrong names
and passwords share a generic error. Password checks are serialized, bounded to
ten attempts per minute per process, and use constant-time comparisons. The
limiter resets on process restart; this deployment is intentionally one instance.
OIDC login/callback and development bootstrap are unavailable in this mode.
Production startup rejects development bypass settings.

Changing to OIDC later requires the explicit legacy issuer/subject claim mapping
before the first login so the owner retains the same data. Replacing the password
hash does not revoke existing sessions: revoke those separately if rotating after
a compromise. See [hosted deployment](DEPLOYMENT.md) for the proxy and storage setup.

See [ADR 0005](adr/0005-authentication-and-data-ownership.md) for the accepted identity decision and threat matrix, and [ADR 0007](adr/0007-read-only-ai-analysis.md) for the analysis authorization and audit boundary.

## Google-only owner sign-in

Use [Google Auth Platform](https://console.cloud.google.com/auth/clients) to
create a **Web application** OAuth client for the exact
`SPORTOS_API_ORIGIN/auth/callback` redirect. For the hosted web/API proxy, append
`/api/auth/callback` to the production frontend origin. Request only
`openid profile email`. If the Google consent screen is in Testing, add the
owner as a Google test user where required. Store the Web client ID and
client secret as `SPORTOS_OIDC_CLIENT_ID` and `SPORTOS_OIDC_CLIENT_SECRET` in
the API environment. The OAuth secret is the app's credential for Google's
token endpoint.

1. Confirm the deployed API and web both contain this change. Keep
   `SPORTOS_AUTH_MODE=single-user` and the existing password credentials.
   Set `SPORTOS_GOOGLE_ENROLLMENT=true` and `SPORTOS_GOOGLE_OWNER_EMAIL` to the
   exact Google mailbox approved for the existing owner. Deploy the API.
2. In SportOS, sign in with the existing password, select **Link Google
   account**, and complete Google sign-in. A successful callback returns to
   SportOS as the same owner. Linking requires the current browser session,
   its CSRF token, one-time session-bound OAuth state, PKCE, and a
   signature-verified Google ID token with the expected issuer, audience,
   expiry, nonce and verified email. An account with a prior incompatible
   identity link requires maintainer review. Never reassign its data or
   identity to resolve an enrollment error.
3. Switch `SPORTOS_AUTH_MODE=single-user-google` and clear the enrollment flag.
   Keep the password settings temporarily available for rollback. Verify a
   fresh browser profile can sign in as the same owner. Verify an unrelated
   Google account gets denied and the password endpoint returns HTTP 401.
   Check session cookies, logout, mobile browser approval and ChatGPT MCP
   consent with the owner.
4. Remove the password username and verifier from the hosted environment
   after verification. Remove the enrollment mailbox too. Google-only mode
   accepts only the linked Google issuer and immutable subject for the
   existing owner. It cannot create a new account or link another identity.

If fresh Google sign-in fails, restore `SPORTOS_AUTH_MODE=single-user` with
enrollment off and redeploy using the retained password verifier. Account
ownership and the linked subject stay in the database across rollback. Keep
the existing session, CSRF, and API Origin settings throughout.

## Mobile iOS authentication (issue #187)

**Transport:** The React Native client does not send browser cookies, fake an Origin
header, store the SportOS password or select an account. The configured SportOS login remains **in the system browser**: the personal
password form uses exact-Origin enforcement, while OIDC and Google-only owner
sign-in use Authorization Code + PKCE and immutable issuer/subject identity.
The mobile handoff begins only after the web user is authenticated.

**Browser-approved handoff (five-minute, single-use, PKCE protected):**

1. The native client generates a cryptographically random PKCE verifier and
   correlation state (base64url). It submits only `codeChallenge` (S256) and
   `state` via `POST /auth/mobile/start`, without cookies or an Origin header.
   The API persists an opaque request digest, PKCE challenge and state in a
   short-lived control-plane table; it returns a browser URL pointing to
   `/mobile-connect?request=...`. The URL does not contain a session.
2. Expo opens that URL in the **system browser** (never an embedded webview).
   The normal browser login UI handles password or OIDC. Once authenticated,
   the user must explicitly approve the request on `/mobile-connect`. The
   web-only `POST /auth/mobile/approve` requires the usual session cookie,
   session-bound CSRF header and account context; bearer approval is rejected.
   The owner comes only from the verified browser session.
3. Approval creates a one-time code and returns the fixed
   `sportos://auth/callback?code=...&state=...` link. The app must register
   this scheme in #188. Even if another app intercepts the custom scheme, the
   one-time code cannot be exchanged without the original PKCE verifier.
   The mobile app must verify the callback scheme, host/path, exact state and
   query fields before calling `POST /auth/mobile/exchange` with the code,
   state and verifier (no Origin/cookies). The request is consumed atomically
   with an exact challenge/state/hash match; expiry, replay and unapproved
   requests fail closed.
4. Exchange creates a distinct opaque `smo_` bearer session with only SHA-256
   token digest in the existing `auth_sessions` store. Mobile sessions use
   existing idle/absolute expiry, active-account checks and server revocation.
   The API accepts `Authorization: Bearer smo_...` without ambient CSRF,
   rejects mixed bearer/cookie credentials, and will **not** accept mobile
   bearer tokens in the browser cookie channel or browser tokens as bearer.
   All normal API account/RLS rules and forbidden mutations still apply.

**Native implementation boundary:** `packages/shared/src/mobile-api.ts` is a
thin, dependency-free client contract for #188. Pass an adapter backed by iOS
Keychain through `expo-secure-store` for `SecureSessionStore`; never ordinary
AsyncStorage, committed app constants, browser storage, URL parameters,
analytics or logs. Generate PKCE verifier/state with a CSPRNG; keep the pending
verifier protected across the system-browser round-trip and clear it on finish
or cancellation. The client rejects non-HTTPS API origins (except explicit
local-loopback testing), requests with cookies, unexpected callback URLs and
unsafe paths. 401 invalidates the in-memory credential and secure-store entry;
there is no long-lived refresh token. At absolute expiry, repeat browser
sign-in. `POST /auth/logout` with bearer revokes its session. If offline,
local storage is still cleared, but server revocation cannot be confirmed;
the client reports `local-only` and the session lasts only to its server expiry
unless separately revoked. The UI must disclose this outcome.

**Deployment and security:** Apply primary Flyway V142 before enabling mobile
handoffs. The short-lived `mobile_auth_requests` table is deliberately an
app-only auth control plane (created before any account is known), with forced
RLS and an allow policy only for `sportos_app`; it is not general user data.
Only fixed `SPORTOS_WEB_ORIGIN` constructs the browser URL and only the fixed
`sportos://auth/callback` target constructs the deep link. A bounded
per-process limiter covers start requests; the existing password attempt
limiter is unchanged. Existing CORS keeps **only the configured web Origin**;
there is no wildcard, new provider scope, server-side mobile credential, direct
Neon access, automatic rich provider download or canonical scoring change.

Local Codex at epic QA must verify real hosted HTTPS/proxy routing, Safari
password and future OIDC login, Expo SecureStore wiring, lifecycle/re-auth,
universal-link or custom-scheme interception, expiry/replay, cross-account
authorization and device logout on simulator/iPhone. This branch adds code and
fixture tests but claims **no on-device or production verification**.

## Remote ChatGPT MCP authentication

The optional [ChatGPT plugin](CHATGPT_PLUGIN.md) uses a separate public-client
OAuth code + S256 PKCE flow, browser cookie/CSRF approval, exact resource and
callback binding, and opaque `smc_` credentials stored only as digests. These
credentials authorize only the five retained-evidence MCP tools, never normal
API or mobile routes. Approval is bounded by its real browser session and can
be revoked from Services → ChatGPT. V145 adds an explicitly documented API-only
authentication control plane; it is unavailable to dispatcher, worker-data,
legacy and shared roles. It is disabled unless `SPORTOS_MCP_PUBLIC_ORIGIN` is set.
Production activation and live ChatGPT verification are tracked separately in
[the plugin guide](CHATGPT_PLUGIN.md#status).

## Runtime identities

Flyway runs as the schema owner. Runtime processes must not use that superuser or table owner because PostgreSQL superusers and table owners can bypass row-level security.

SportOS uses these non-superuser roles:

| Role | Purpose | Ownership policy |
|---|---|---|
| `sportos_app` | NestJS API, identity provisioning, session persistence, account-scoped reads, and append-only analysis audit inserts | account-owned work reserves one pooled connection, sets `sportos.account_id` for that connection, and clears it before release; auth/provider credential/analysis-audit control planes are app-only |
| `sportos_worker` | queue dispatcher | may select upload metadata and select/update import/rule/provider queue rows across owners; cannot read source, canonical, scoring, ledger, analysis audit, provider credential, or auth tables |
| `sportos_worker_data` | import, provider-sync, and recomputation execution | uses the claimed immutable owner through ordinary account-isolation policies; cannot read analysis audit rows |
| `sportos_legacy` | local CLI and compatibility integration tests | fixed legacy account `00000000-0000-4000-8000-000000000001`; cannot read analysis audit rows |
| `sportos_data` | shared privilege role | no login; authentication, provider credential, and analysis audit control planes are explicitly excluded |

The worker requires both dispatcher and data connections and fails closed if either is absent. A single broad worker connection is not supported.

Neon must provision the runtime login roles with deployment-managed credentials. Never reuse runtime credentials for migrations. Migration V105.1 creates upgrade-safe `NOLOGIN` placeholders when a role is absent; the Neon schema-owner identity must provision login capability before starting runtime processes.

## Ownership model

Migration V106:

- creates accounts, external identities, authorization transactions, and opaque sessions;
- creates one explicit legacy account and backfills existing rows without changing canonical, source, batch, job, rule, or ledger UUIDs;
- adds non-null `owner_id` columns to all user-visible tables;
- changes date, duplicate, job, rule-family, effective-range, and audit uniqueness to account scope;
- replaces cross-table links with same-owner composite foreign keys;
- enables and forces row-level security;
- recreates account-aware views and window partitions.

Migration V107 keeps owner/private identity fields out of the public performance view. Migration V108 separates cross-owner queue dispatch from owner-scoped worker data access, removes authentication-table access from the shared privilege role, makes future table grants explicit, and makes every `owner_id` immutable. Migration V109 applies the same owner/RLS/least-privilege model to provider connections, encrypted credentials, OAuth state, sync jobs, and activity links.

Migration V110 adds `analysis_runs`. It is forced-RLS account data, but it is intentionally append-only for `sportos_app`: the role may `SELECT` and `INSERT`, not `UPDATE` or `DELETE`. Dispatcher, worker-data, legacy, and shared roles cannot read it. V112 adds the same owner-scoped append-only boundary for `daily_score_snapshots`; the API and worker-data roles may append/read their account's score history, while the queue dispatcher cannot access it. The migration asserts those privileges.

Account-owned repository work reserves one connection from the Kysely pool and sets `sportos.account_id` on that connection with `set_config(..., false)`. Repository-owned transactions can run on the same reserved connection. A `finally` block clears the setting before the connection returns to the pool. Without a selected account, API and worker-data roles see no account-owned rows. Valid foreign UUIDs therefore resolve through the same generic result as nonexistent UUIDs.

The dispatcher is a narrow shared-system exception. It can locate and lease work across accounts but cannot read the facts used by imports or recomputation. Its claim result includes the persisted owner; the data executor then opens a separate account-scoped connection. Same-owner foreign keys and immutable owner columns prevent cross-account reassignment or linkage.

Analysis is not a dispatcher exception. It always runs under the authenticated API account context and reuses ordinary read services. The browser and generator cannot submit an owner ID. Dedicated integration creates two owners with the same date and proves that facts, citations, and audit rows remain isolated.

## OIDC configuration

Required settings:

```dotenv
SPORTOS_OIDC_ISSUER=https://identity.example.com
SPORTOS_OIDC_CLIENT_ID=sportos
SPORTOS_OIDC_CLIENT_SECRET=
SPORTOS_API_ORIGIN=https://api.example.com
SPORTOS_WEB_ORIGIN=https://sportos.example.com
SPORTOS_COOKIE_SECURE=true
```

The issuer must use HTTPS except for `localhost` or `127.0.0.1` development. The API discovers provider endpoints, creates one-time state and PKCE records, exchanges the authorization code, fetches OIDC `userinfo`, and provisions or updates the external identity.

Provider configuration, optional AI-generator configuration, database credentials, and session material must be injected by deployment configuration. Do not commit them, place them in browser bundles, or log them.

## Sessions and CSRF

SportOS issues random opaque session tokens. Only their SHA-256 digests are stored
in Postgres. Browser and native sessions have bounded idle and absolute expiry
and server-side revocation. Browser sessions are returned in an `HttpOnly`,
`SameSite=Lax` cookie; production cookies must be `Secure`.

A second readable browser cookie contains a random CSRF token. Unsafe
cookie-authenticated requests must echo it in `X-SportOS-CSRF`; the API verifies
cookie/header equality and the digest bound to the active server-side session.
Credentialed CORS accepts only `SPORTOS_WEB_ORIGIN`.

Native clients send a separate `Authorization: Bearer smo_...` session without
cookies or ambient CSRF. Invalid bearer credentials never fall back to cookie
authentication; mixed credentials are rejected. Browser-only enrollment and
approval operations still require a real browser session and CSRF. Remote MCP
uses a distinct `smc_` bearer grant restricted to its read-only resource (see
[ChatGPT plugin authentication](CHATGPT_PLUGIN.md#authentication)). Neither
mobile bearer nor MCP grants substitute for browser approval.

Analysis uses `POST` because it accepts bounded structured questions and may
insert audit metadata. Browser calls to `/analysis/tools/execute` and
`/analysis/answers` therefore require normal session-bound CSRF validation even
though the canonical tools are read-only.

Sign-out revokes the server-side session and expires both cookies. A browser 401 clears the authenticated cockpit state and prevents protected components from continuing to poll or issue analysis requests.

## Analysis audit privacy

`analysis_runs` stores only:

- the owning account internally;
- SHA-256 hash of the bounded question or tool-only request descriptor;
- tool name and date/range input summary;
- citation/source identifier keys;
- generator/provider/model metadata;
- outcome and data-quality status; and
- timestamp.

It does not store raw questions, generated answers, prompts, official fact payloads, imported notes, filenames, source/upload hashes, provider payloads, credentials, session material, or account profile fields. Public answers expose an audit UUID but never the owner ID.

An optional external JSON generator receives a bounded question and sanitized official tool result only when explicitly configured. Operators are responsible for that endpoint's access control, retention, regional processing, and vendor terms. See [AI_ANALYSIS.md](AI_ANALYSIS.md).

## Local development sign-in

`SPORTOS_AUTH_MODE=dev-single-user` is the simplest local mode: protected API routes resolve the fixed legacy account directly, so every browser can open the app without sharing cookies. It must not be used for hosted or multi-user deployments. OIDC remains available when this setting is unset.

`POST /auth/dev-session` remains available as an explicit local-only session bootstrap when `SPORTOS_DEV_AUTH_TOKEN` is configured, but it is not needed in `dev-single-user` mode.

A normal development setup should use a local or test OIDC provider and the regular `/auth/login` flow.

## API routes

```text
GET  /health
GET  /auth/config
POST /auth/password          personal password mode only
GET  /auth/login?returnTo=/
GET  /auth/callback
POST /auth/dev-session       optional local-only bootstrap
POST /auth/mobile/start
POST /auth/mobile/exchange
```

These routes are exempt from the application session guard, but each sign-in or
exchange endpoint enforces its own mode, credential, Origin, state or PKCE
requirements as applicable. They do not grant anonymous access to athlete data.

Protected authentication routes:

```text
GET  /auth/session
POST /auth/logout
POST /auth/google/enroll     browser session, enrollment enabled
POST /auth/mobile/approve    browser session only
```

Ordinary protected application routes require an active session, except for the
explicit isolated local development bypass. Unsafe cookie-authenticated requests
also require CSRF; native bearer requests do not. Browser approval endpoints
remain outside the development bypass. The separate MCP discovery, OAuth and
resource endpoints are documented in [CHATGPT_PLUGIN.md](CHATGPT_PLUGIN.md).

The daily score authority transition is a protected unsafe route:
`POST /daily/:date/recalculate`. It derives the account from the authenticated
session, requires the normal CSRF header for browser-cookie requests, and never
accepts an owner ID in the request body.

## Local migration and worker configuration

Migration commands automatically load the repository-root `.env`, preserving
already configured process variables. Runtime URLs do not supply migration
credentials. Configure these six settings from each Neon project's existing
schema-owner connection, with direct (non-pooled) hosts and separate passwords:

| Database | URL | Owner role | Password |
|---|---|---|---|
| Primary | `SPORTOS_FLYWAY_URL` | `SPORTOS_FLYWAY_USER` | `SPORTOS_FLYWAY_PASSWORD` |
| Dedicated detail | `SPORTOS_ACTIVITY_DETAIL_FLYWAY_URL` | `SPORTOS_ACTIVITY_DETAIL_FLYWAY_USER` | `SPORTOS_ACTIVITY_DETAIL_FLYWAY_PASSWORD` |

The primary wrapper also accepts legacy `FLYWAY_URL/USER/PASSWORD`; the detail
wrapper requires its explicit separate settings. URLs may use `postgresql://`
or the `jdbc:` prefix; the wrapper supplies the JDBC prefix and sends owner/user
password fields only to the Flyway child environment. The URL need not embed the
password. `.env` remains ignored by Git and should have mode 0600. Garmin tokens
and CLI raw artifacts remain outside the repository. Uploaded originals stay
private under `SPORTOS_UPLOAD_DIR` and are never committed; the development
default is the ignored `data/uploads` directory.

Install Flyway on PATH (the maintained Mac setup used `brew install flyway`).
The Java/JDBC-specific URL options in `.env.example` use the Java truststore,
verify the server certificate/hostname, require channel binding and bound login/
socket waits. These are migration settings; do not copy the schema-owner
connection into an API, worker or local importer runtime URL.

```bash
pnpm db:info
pnpm db:info:activity-detail
pnpm db:migrate
pnpm db:migrate:activity-detail
```

Primary schema V124 and dedicated detail V002 are required for Garmin retention.
Already applied migrations should show no pending versions on repeat runs.
The wrapper accepts pnpm's optional `--` separator when passing Flyway flags.
If validation reports a checksum/version mismatch, compare the applied script,
repository SQL and deployed schema before making a history correction. In the
maintained environment, the old cache-move script recorded as V122 exactly matched
current V123, and the track-subtype V122 was absent. The original history entry
was preserved privately, its version/script reference aligned to identical V123
SQL without changing its checksum, and Flyway then applied missing V122 out of
order followed by V124. This was an evidence-checked one-off alignment, not a
change to an applied migration file or a generic checksum repair procedure.

Standalone `pnpm dev:worker` loads root `.env` before requiring both dispatcher
and worker-data URLs and resolves relative upload paths from the repository root.
The combined `pnpm dev` launcher shares the same configuration. Missing URLs
remain explicit errors, with no API/schema-owner credential fallback.
For the opt-in workstation Garmin login/helper and its production/account limits,
see [local Garmin operation](GARMIN_SINGLE_ACTIVITY.md) and [Activities](ACTIVITIES.md).

## Deployment checklist

1. Provision a PostgreSQL schema-owner/Flyway identity separately from runtime identities.
2. Provision distinct API, queue-dispatch, worker-data, and legacy identities.
3. Provision a separate Neon activity-detail project with its own schema-owner and `sportos_app` runtime role, then run the primary migrations through V124 and dedicated activity-detail V002 before starting the new runtime.
4. Configure both `SPORTOS_WORKER_DATABASE_URL` and `SPORTOS_WORKER_DATA_DATABASE_URL`; never point either at the schema owner.
5. Configure a trusted OIDC issuer and exact API callback URL.
6. Set exact HTTPS web/API origins and `SPORTOS_COOKIE_SECURE=true`.
7. Keep `SPORTOS_DEV_AUTH_TOKEN` unset.
8. Leave `SPORTOS_AI_JSON_ENDPOINT` and `SPORTOS_AI_MODEL` empty unless an approved operator-controlled endpoint and retention policy exist.
9. When external generation is enabled, keep the API key server-side, require HTTPS, bound the timeout, and monitor failures without logging questions or records.
10. Validate same-user access, denied cross-user access, account-context cleanup, and that dispatcher/worker/legacy roles cannot read canonical, auth, provider credential, or analysis audit tables.
11. Validate that `sportos_app` cannot update or delete `analysis_runs` and that raw questions/generated answers are absent from audit rows.
12. Back up the database and uploaded-object store together so ownership/provenance links remain consistent.
13. Monitor failed OIDC callbacks, expired/revoked sessions, authorization failures, model-gateway failures, and worker owner-context errors without logging tokens or another account's data.

## Deletion and disabling

Disabling an account prevents new session authentication but does not silently delete provenance or append-only analysis audit metadata. Hosted deletion requires an explicit audited workflow coordinating sessions, uploads/source bytes, jobs, source records, canonical rows, scores, rules, analysis audits, and exports. That lifecycle is not implied by sign-out.
