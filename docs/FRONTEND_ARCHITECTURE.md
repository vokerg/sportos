# Angular frontend architecture

## Status

This document defines the target architecture for `apps/web`. It is the baseline for new substantial Angular work and for the incremental migration tracked in issues #74-#80.

The current application is intentionally not being reshuffled in one pass. Existing flat files under `apps/web/src/app` remain valid until the issue that owns their migration changes them. New feature work should follow the target boundaries below rather than adding more root-level feature files or recreating the removed global `ApiService` pattern.

## Goals

The frontend should make four responsibilities explicit:

1. application-wide infrastructure is owned by `core/`;
2. reusable, application-agnostic presentation and utilities are owned by `shared/`;
3. product workflows are owned by feature slices under `features/`;
4. routed page components remain thin and delegate durable workflow state to feature-scoped state/facade classes.

SportOS does not need NgRx. Angular signals, focused injectable facades/stores, RxJS at asynchronous boundaries, and small pure model helpers are sufficient.

## Target layout

```text
apps/web/src/app/
  app.component.ts
  app.routes.ts
  app.config.ts                 # application bootstrap providers; introduced by #74

  core/
    auth/                       # session bootstrap, sign-in/out, auth expiry
    config/                     # API base token/configuration
    http/                       # interceptors and HTTP-wide infrastructure
    jobs/                       # generic durable-job polling/cancellation

  shared/
    ui/                         # reusable presentational components
    model/                      # truly cross-feature, UI-safe types
    util/                       # pure reusable helpers

  features/
    daily/
      pages/
      state/
      data-access/
      model/
      ui/
    imports/
      pages/
      state/
      data-access/
      model/
      ui/
    providers/
      pages/
      state/
      data-access/
      model/
      ui/
    monthly-stats/
      pages/
      state/
      data-access/
      model/
      ui/
    dynamics/
      pages/
      state/
      data-access/
      model/
      ui/
```

A feature does not have to create every directory. Add a layer only when the feature has code that belongs there. Small features may consist of a page, a data-access client, and a model helper without an otherwise empty state or UI layer.

## Layer responsibilities

### `pages/`

Pages are route-level composition components.

Pages may:

- read route and query parameters;
- provide/inject the feature state facade;
- bind signals and view models to feature UI components;
- translate UI events into feature intents;
- coordinate navigation.

Pages should not own durable polling loops, multi-request workflow orchestration, HTTP translation, or large domain transformations. A page can perform a trivial one-shot read directly through feature data access when introducing a store would add no value, but once cancellation, stale-response protection, durable jobs, multiple dependent calls, or reusable workflow state appear, move that orchestration to `state/`.

### `state/`

State owns feature workflow orchestration.

Prefer a small injectable signal-based facade/store when the feature has one or more of:

- multiple dependent API calls;
- loading/error/terminal workflow state shared by several UI elements;
- cancellation or stale-response protection;
- durable-job polling;
- retry/cancel flows;
- state that survives child-component replacement inside the route;
- non-trivial coordination between route/query state and remote data.

Feature state may depend on its feature `data-access/`, feature `model/`, and generic `core/` infrastructure such as durable-job polling. It must not import Angular components. It should expose state and intent methods rather than DOM concerns.

Feature stores should normally be scoped to the route/page through providers. Use `providedIn: 'root'` for genuine application-wide singletons, not merely because injection is convenient.

Do not introduce NgRx for these workflows.

### `data-access/`

Data access owns transport concerns for one feature:

- `HttpClient` calls;
- API URL construction through the centralized core configuration;
- request/response transport contracts when they are feature-specific;
- transport-to-feature-model translation;
- safe normalization of HTTP errors into feature-consumable results where useful.

Data-access code must not depend on UI components or feature state. UI components must not inject `HttpClient`.

### Endpoint placement example

When adding a Daily endpoint such as `GET /daily/streak`:

- put the response/request transport types in `features/daily/model/daily.models.ts` (or a focused sibling model file if the contract grows independently);
- add the `dailyStreak(...)` HTTP translation to `features/daily/data-access/daily-api.service.ts` and inject `SPORTOS_API_BASE` there;
- let Daily state/pages depend on `DailyApiService` and the Daily model types;
- do not add the endpoint, types, or URL construction to a root catch-all service or a shared/core model file.

Use the same ownership rule for Dynamics, Performance, Imports, Rules, Export, and future features: endpoint method and transport contract stay with the feature that owns the workflow.

Do not add feature methods to a global catch-all API service. #77 removed `api.service.ts`; feature transport methods and their transport contracts belong with the owning feature.

### `model/`

Model code contains feature-owned types and pure transformations:

- view-model builders;
- date/range normalization specific to the feature;
- pure selectors/presenters;
- feature API/domain types that are reused by state and UI.

Model code should remain framework-light. Pure helpers should not inject services or depend on components.

### `ui/`

UI contains focused presentational components.

UI components receive data through inputs and emit user intents through outputs. Local ephemeral interaction state is fine. They do not own HTTP calls, durable polling, cross-component workflow state, or page navigation policy.

A component that begins coordinating remote workflows is no longer merely presentation and should push that responsibility up to feature state or the page.

## Dependency direction

The normal direction is:

```text
app shell/routes
      |
      v
feature pages ---> feature ui
      |
      v
feature state
      |
      v
feature data-access
      |
      v
core HTTP/config/jobs

feature pages/state/ui ---> feature model
feature code -----------> shared
core -------------------> shared pure utilities only when useful
```

Required rules:

- pages -> state -> data-access;
- pages/state/UI -> feature model as needed;
- features may depend on `shared/`;
- `shared/` must not depend on features;
- `core/` must not depend on features;
- data access must not depend on UI;
- state must not depend on Angular components;
- presentation components must not inject `HttpClient`;
- avoid feature-to-feature deep imports. If two features truly share a concept, extract the smallest stable concept to `shared/` or define an explicit public boundary instead of reaching into another feature's internals.

## Analytics date-range and query-state pattern

Reusable analytics calendar/query behavior lives in `src/app/shared/util/analytics-query-state.ts`.

- Treat `YYYY-MM-DD` values as calendar dates, not instants. The current browser day is derived from local calendar fields; do not round-trip a date-only query value through `toISOString()` or construct a UTC-midnight `Date` merely to identify a quick range.
- Use `readAnalyticsDateRange` for the common `from`/`to` query pair and derived quick-range selection. It preserves deep links while normalizing malformed dates to the feature's explicit fallback range.
- Use the allowlist readers for enum and CSV query state. Keep feature semantics in the feature: Monthly Stats still owns granularity/measure/metric-count rules, while Dynamics owns rolling measure/window behavior.
- `quickRangeDates`, `boundedAllTimeRange`, and `matchingQuickRange` define the shared quick-range semantics. Do not copy these calculations into a page.
- Future Run Lab date-range/query controls must reuse this shared pattern rather than introducing another parser or UTC-based date conversion. Run/performance-specific filters and ranking semantics remain owned by the Run Lab feature.

The helper is intentionally pure and feature-agnostic. It must not import Angular router types or feature models; pages pass only the minimal query-reader shape.

## Date display

Show full calendar dates as **DD-MM-YYYY**, with a four-digit year. On web,
use `src/app/date-time.ts`; the native app uses `src/ui/format.mjs`.
Date-only values retain their calendar day across time zones. Timestamps use
the viewer's timezone unless a source timezone is specified. Month-only and
year-only labels keep their precision. Retain ISO for URLs, API payloads,
exports, sorting and machine-readable attributes. Native date pickers may
follow the device locale.

## Core ownership

### Browser color preference

The application follows `prefers-color-scheme` with no saved override or toggle.
`src/styles.css` owns semantic light/dark CSS variables and native `color-scheme`;
component styles use those variables for text, surfaces, borders and status colors.
AG Grid's legacy Quartz variables inherit the same palette, including editors and
filter popups. Keep white text on solid action backgrounds separate from link
colors, which become lighter in dark mode.

`core/theme/color-scheme.service.ts` adapts the same media query to a read-only
signal for ECharts canvas rendering. Bind chart `[theme]` to its `chartTheme()`;
ngx-echarts recreates charts on theme changes. Keep theme handling outside pure
analytics models, and let axis/grid colors inherit the chart theme. Series colors,
provider logos and the native OpenStreetMap raster/heatmap color scale retain
their visual identity. Theme changes do not request SportOS data or write settings.

Application-wide infrastructure belongs in `core/`:

- authentication/session state -> `core/auth/`;
- API base configuration/injection token -> `core/config/`;
- authentication/CSRF interceptors and generic HTTP infrastructure -> `core/http/`;
- generic durable-job polling and cancellation -> `core/jobs/`.

Bootstrap and API-base configuration is centralized by the #74 pattern:

- `app.config.ts` owns application bootstrap providers; keep `main.ts` limited to bootstrapping `AppComponent` with that configuration.
- `core/config/api-base.ts` defines the single `SPORTOS_API_BASE` injection token and the local-development default.
- HTTP clients inject `SPORTOS_API_BASE` directly. A feature API client must not inject `ApiService`, `WebAuthService`, or another feature service merely to discover the API URL.
- `core/http/auth-http.interceptor.ts` consumes the same token when deciding whether credentials, CSRF headers, and auth-expiry handling apply. Never attach SportOS credentials to a request whose origin does not match the configured API base.
- The root HTTP/origin exports are compatibility shims only. New infrastructure imports should target `core/http/` directly.

For tests or a different browser deployment, override the `SPORTOS_API_BASE` provider at the application/test injector boundary. Do not introduce feature-local hard-coded origins or a second runtime-configuration mechanism.

### Durable-job polling

Generic durable-job polling lives in `core/jobs/durable-job-poller.ts`. Feature state should call `pollDurableJob` with a one-shot status request, a feature-owned terminal-state predicate, a polling interval, and at least one bound (`maxAttempts` and/or `maxDurationMs`).

The poller emits explicit `loading`, `terminal`, `error`, and `exhausted` states. The feature remains responsible for interpreting terminal success/failure/cancellation and for translating request errors into user-facing copy. Unsubscribing cancels the scheduled timer and current request, so feature state must unsubscribe on teardown and before starting a replacement poll.

Do not add direct `setTimeout`, `setInterval`, or RxJS `timer` polling loops for durable jobs. Keep provider/import/rule models out of `core/jobs/`; the poller depends only on the caller-supplied request and terminal predicate.

Imports and Providers now own durable-job polling in route-scoped feature stores under `features/imports/state/` and `features/providers/state/`. Their components bind store signals and forward intents rather than scheduling timers. Daily quick-entry Strava refresh remains another feature-state reference adoption: the Daily store owns the provider job lifecycle and uses the core poller rather than a component timer. The Rules route is now a read-only guide under `features/rules/pages/`; its single cancellable read needs no workflow store or job polling.

### Daily feature-state reference

The Daily Log implementation is the reference pattern for migrating an existing route from component-owned orchestration to feature-scoped state without combining that work with the API-client split:

- `daily-log.component.ts` provides `DailyLogStore`, binds its signals, forwards UI intents, and keeps route navigation policy in the page;
- `features/daily/state/daily-log.store.ts` owns summary/range loading, selected-date breakdowns, recalculation, manual facts, quick entry, Strava refresh, request replacement, stale-response protection, and workflow errors;
- `features/daily/model/daily-quick-entry.models.ts` owns quick-entry state contracts and pure row transformations so state does not import an Angular component;
- the store consumes `core/jobs/durable-job-poller.ts` for the bounded Strava job lifecycle and cancels active requests/polls on replacement or teardown;
- state-layer tests own workflow/cancellation coverage; page tests should stay focused on composition, intent forwarding, and navigation.

The Daily store consumes `features/daily/data-access/daily-api.service.ts` for summary transport, the transitional focused `ScoreBreakdownApiService`, and the root `ProviderApiService` compatibility export that now forwards to `features/providers/data-access/`. Do not use compatibility exports or focused transitional clients as precedent for a new catch-all service. The reusable pattern is the route-scoped state boundary and the page -> state -> feature data-access dependency direction.

### Overview combined update

`features/sync/` owns the Overview **Update everything** composition boundary:
its UI provides `SyncEverythingStore`, which runs the shared framework-free
`packages/shared/src/sync-everything.ts` workflow through dedicated data access.
The core durable-job poller bounds observation; teardown aborts observation and
prevents subsequent stages. The workflow composes existing account-scoped API
operations without importing other feature internals. Native Home uses the same
workflow with its existing operation scope. Success refreshes Overview canonical
reads. Navigation is read-only; automatic stage progression is screen-scoped.
See [behavior and limits](implementation/issue-268.md).

### Reusable Garmin sync control

The separate `features/daily/index.ts` composition boundary exports
`DailyCalculationControlComponent` for standalone composition. Overview now uses
the combined update control above. Its route-instance
`DailyCalculationStore` owns status recovery, submit/retry/cancel, stale-response
protection and bounded polling through the core durable-job poller. Transport and
models stay under the Daily feature. Completion refreshes score reads, including
partial success before failure/cancellation. The browser never advances or
computes a scoring cursor. The standalone native `CalculateAllCard` uses existing
abortable operations and bounded waits.

`features/providers/index.ts` exports `GarminSyncControlComponent` for shell-level
standalone/Providers composition. Each instance provides `GarminSyncStore`, which
owns capability recovery, submit/cancel/retry state, stale-response protection
and bounded polling through the core job poller. Transport stays in the feature's
`data-access/garmin-sync-api.service.ts`; pages never select cursor dates or
calculate progress. Its completion output lets a consumer refresh canonical reads
without recalculating scores. Native Providers reuses `GarminSyncCard` and the
existing abortable operation/job tracking infrastructure.

### Providers and Imports feature-state reference

Issue #78 establishes the same orchestration boundary for the provider and import workflows:

- `features/providers/state/provider.store.ts` owns connection loading, latest-job recovery, sync/retry/cancel/disconnect state, normalized errors, and bounded provider-job polling through `core/jobs/durable-job-poller.ts`;
- `provider-panel.component.ts` is the route component and provides `ProviderStore`; it renders store state and owns only the browser OAuth redirect side effect;
- provider transport and HTTP-error normalization live under `features/providers/data-access/`, while provider contracts and pure state predicates live under `features/providers/model/`; the root `provider-api.service.ts` export is a compatibility shim for transitional consumers such as Daily and is not a location for new provider API methods;
- `features/imports/state/imports.store.ts` owns upload progress, active-job polling, cancellation/retry, history, selected-batch detail, diagnostic pagination, and normalized workflow errors;
- `imports-page.component.ts` scopes `ImportsStore` to the route, while `import-panel.component.ts` renders state and forwards upload/history/detail intents;
- import transport and HTTP-error normalization live under `features/imports/data-access/`; pure workflow/view-model helpers live under `features/imports/model/`; the root import-workflow view-model export is compatibility-only.

Use this pattern when a feature coordinates durable jobs, replacement/cancellation, dependent requests, or shared loading/error state. Feature stores may depend on their own model/data-access code plus generic `core/` infrastructure; they must not import components or reach into another feature's internals.

## Concrete example: a new Activities feature

A substantial Activities workflow should start approximately as:

```text
features/activities/
  pages/
    activities-page.component.ts
    activity-detail-page.component.ts
  state/
    activities.store.ts
  data-access/
    activities-api.service.ts
  model/
    activity.models.ts
    activity.view-model.ts
  ui/
    activity-list.component.ts
    activity-summary.component.ts
```

`app.routes.ts` should lazy-load the page entry point. The page injects `ActivitiesStore`; the store calls `ActivitiesApiService`; the API client owns HTTP translation; presentational components only render inputs and emit intents.

Do not place `activities-page.component.ts`, `activities-api.service.ts`, and all activity models back at the root of `src/app`.

## Incremental migration

Migration is deliberately issue-scoped:

- #74: bootstrap and API configuration -> `app.config.ts`, `core/config/`, `core/http/`; use the established `SPORTOS_API_BASE` token for all SportOS HTTP clients;
- #75: durable-job polling -> `core/jobs/`; use `pollDurableJob` rather than feature-local timers;
- #76: Daily orchestration -> `features/daily/state/` and related feature layers;
- #77: completed — removed the global `ApiService`; Daily, Dynamics, Performance, Imports, Rules, and Export transport methods/contracts live in feature `data-access/` and `model/`;
- #78: completed — Providers and Imports orchestration -> route-scoped feature state with shared durable-job polling;
- #79: reusable analytics range/query behavior -> `shared/` where semantics are genuinely common;
- #80: fast architecture guardrails and focused test guidance.

Do not mass-move unrelated files for cosmetic consistency. When an issue materially changes an existing feature, move only the files that are part of that issue's responsibility and update imports/tests in the same change.

New substantial product features should use the target layout immediately, even while older features remain flat.

## Parallel product and architecture work

The architecture lane must not freeze unrelated product work.

Before editing:

1. check the selected GitHub issue, its dependencies/claims, current `main`, and open PRs, following `AGENTS.md` selection rules;
2. identify which feature and infrastructure files the active work owns;
3. avoid a second PR that substantially rewrites the same page/store/API client;
4. if product work needs a pattern currently being introduced by an architecture PR, either build on the merged pattern or keep the product change narrow and document the migration point.

Architecture work that touches `main.ts`, `app.config.ts`, shared routes, central API configuration, or generic job infrastructure has a larger collision radius than a feature-local change. Prefer one active owner for those files at a time.

## Fast architecture guardrails (#80)

Run `pnpm check:web-architecture` from the repository root, or `pnpm --filter @sportos/web lint:architecture` for the source-only rule scan. The root command invokes the TypeScript-aware checker in `scripts/check-web-boundaries.mjs` and its synthetic Node regression tests in `scripts/check-web-boundaries.test.mjs`. It reads the local Angular TypeScript source tree and does not require a database, browser, code generation, external services, or a new ESLint toolchain. CI executes it as a fast step within the existing job; no separate or heavier pipeline is introduced.

The checker currently enforces:

- `core/` and `shared/` source must not import anything from `features/`;
- feature slices must not directly import a different feature's internal source (including literal dynamic imports);
- files in feature `state/` must not import components, `ui/`, or `pages/`;
- files in feature `data-access/` must not import `state/`, `ui/`, or `pages/`;
- `*.component.ts` files must not directly import `HttpClient`; feature `ui/` must not import `@angular/common/http` at all.

Static module imports, re-exports and literal dynamic imports are checked using TypeScript's parser. Diagnostics include a file, line and rule. Legacy top-level app files remain in their existing locations; the feature-layer rules apply to paths **inside** `features/`, and should not be bypassed by adding new flat files. This is a bounded architectural guardrail, not an all-purpose linter: it does not yet enforce selectors, unused declarations, dependency injection through arbitrary aliases, or semantic intent of timers. Angular/TypeScript compilation catches additional typing and template errors. Avoid direct durable-job timers in UI; use `core/jobs/durable-job-poller.ts` from the owning feature store. Raw `HttpErrorResponse` normalization belongs in feature data access, rather than rendering components.

If a new cross-feature concept is genuinely shared, extract its smallest stable model or utility into `shared/` instead of disabling a check or importing another slice's private state. Keep root compatibility shims only for existing migration paths; do not introduce new ones as an escape hatch. When extending a boundary rule, add positive and negative synthetic fixtures beside the checker. Use this documented boundary pattern for any new feature, provider client, state facade, or presentation component.

## Frontend test pyramid

Choose the lowest-cost level that covers the change:

1. **Pure model/presenter tests:** Vitest tests beside model and view-model helpers; prove data transformation and edge conditions without Angular rendering.
2. **Store/state workflow tests:** Vitest with stub transport, fake jobs, navigation replacement and cancellation cases; prove idempotence and stale-result protection.
3. **Focused component tests:** Vitest with lightweight Angular TestBed/mocks for inputs, outputs, loading and user interaction; avoid external API calls.
4. **Small router/integration tests:** Angular Router/TestBed only for route boundaries, lazy composition, DI and navigation lifecycle that unit tests cannot prove.

For an Angular-only PR, from the root run:

```bash
pnpm check:web-architecture
pnpm --filter @sportos/web exec vitest run src/app/features/daily/state/daily-log.store.test.ts
pnpm --filter @sportos/web typecheck
# Only when templates, routes, bootstrap or bundling changed:
pnpm --filter @sportos/web build
```

The Vitest command uses an existing Daily store test as an example; replace the path (relative to `apps/web`) with the changed test file(s). Database migrations, importer suites, worker suites and a full repository test matrix are **not required** for a frontend-only change unless it crosses those boundaries. Repository-wide CI still runs its previously configured gates, but local agent validation should stay focused.

## Validation policy

Use the smallest evidence that matches the frontend change.

For a focused feature change:

```bash
pnpm --filter @sportos/web exec vitest run src/app/features/daily/state/daily-log.store.test.ts
pnpm --filter @sportos/web typecheck
```

Run the web build when templates, lazy routes, application providers, or bundling integration changed:

```bash
pnpm --filter @sportos/web build
```

A documentation-only frontend architecture change does not require database, worker, importer, or backend integration suites.

Run broader root validation only when the change crosses package/runtime boundaries, changes shared contracts consumed outside the web app, or focused evidence is insufficient:

```bash
pnpm typecheck
pnpm test
pnpm build
```

Do not routinely run migrations, database integration, worker suites, importer suites, or the full repository CI matrix for frontend-only refactors.

## Agent checklist

When adding or changing Angular code:

- decide whether the code is application infrastructure, shared reusable code, or feature-owned code;
- put new feature code under `features/<feature>/`;
- keep route pages thin;
- use feature-scoped signal state for real orchestration, not for every component;
- keep HTTP in data access;
- keep durable polling out of components;
- keep pure transformations in model helpers;
- keep presentational UI free of feature workflow dependencies;
- avoid new global service/model dumping grounds;
- run targeted frontend tests and typecheck first;
- update this document when a reusable frontend pattern changes.

## Authenticated heatmap slice (#138)

`features/heatmap/` uses a lazy page, `data-access/heatmap-api.service.ts`
for the authenticated owner-scoped bulk feed, `state/heatmap.store.ts`
for pagination and cancellation, `model/` for bounded pure GPS transformations,
compact transport decoding and an incremental dataset builder,
and `ui/heatmap-style.ts` for MapLibre layer declarations. The lazy MapLibre
loader lives in `shared/util/maplibre-loader.ts` for both heatmap and activity
maps; the old Activities loader path is a compatibility re-export. Heatmap
must not import another feature's UI implementation or create a global HTTP
client. Browser memory caps and no partial map on feed failure are deliberate.
The API may return mixed Strava summary/streams/detail or Garmin FIT geometry;
the store validates per-page resolution-quality totals, accumulates those counts
over all pages, and renders each MultiLineString part without artificial joins.

Heatmap #140 consumes compact pages incrementally, aggregates uniform-distance
samples into three shared density resolutions and bounds simplified display lines
separately from input. Filter replacement discards the entire pending builder;
only a successfully completed dataset reaches MapLibre.


## Read-only scoring guide (#164)

The `/rules` route uses `features/rules/pages/rules-page.component.ts`. It makes
one account-scoped `GET /rules` request, cancels it on refresh/navigation, and
renders current effective rules by activity with version history collapsed.
`model/rules-guide.models.ts` groups and orders server descriptions without
calculating scores. The browser Rules client exposes only the read operation;
there are no edit, preview, publish, retry or cancel controls on this route.

The API adds deterministic `guide` descriptions to rule versions using
`packages/domain/src/rule-guide.ts`. This keeps units, moving/elapsed semantics,
subtype coefficients, tier thresholds and multiplier examples outside Angular.
Default run/bike subtype rates reuse the same domain coefficient helper as
scoring. Disabled and scheduled versions retain their own descriptions and are
excluded from the current cards using the local calendar date. The audited
backend rule-publication/recomputation API remains available for maintained
workflows; this UI change does not disable it or modify rule definitions.

## Reusing activity cards

Activities owns `ui/activity-card.component.ts`, an input-only card used by its
list and the application Overview. `features/activities/index.ts` exposes the
card, existing canonical read client and response type as a small public
composition boundary. Keep sport-specific formatting and provider badges owned
by Activities; do not duplicate them in Home or move feature logic into `shared/`.
The native client follows the same pattern with `activities/ActivityCard.tsx`
and its public index. Both Home and Activities use the same safe canonical
activity projection on native. Cards never fetch provider detail themselves.


## Dynamics history and local exploration (#271)

`features/dynamics/pages/rolling-dynamics-page.component.ts` is the lazy route.
Its route-scoped `state/dynamics.store.ts` owns one cancellable in-memory history
read, refresh and error state. Column presentation, chart options and
paged table/heat transformations live under `model/`. Date controls continue to
use `shared/util/analytics-query-state.ts`; actual All time is the returned
history range. Shared `metric-heat.ts` also serves Daily/Monthly. Full history
stays available for linked ECharts local zoom; table paging never rebuilds all
DOM rows. No account-independent global history cache is retained. See
[record/recalculation semantics and validation](implementation/issue-271.md).

Personal Records lives under `features/stats/` and loads a compact account-scoped
report from `GET /stats/personal-records?to=YYYY-MM-DD`. Its rolling highs share
the existing Dynamics calculation. The period and metric filters work locally.
Sport cards link to canonical activities when available. Running uses Run Lab
ranking; cycling and swimming use elapsed time for qualifying full sessions.
