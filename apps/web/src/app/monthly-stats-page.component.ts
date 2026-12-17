import { formatDate } from './date-time';
import { ColorSchemeService } from './core/theme/color-scheme.service';
import { HttpErrorResponse } from '@angular/common/http';
import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgxEchartsDirective } from 'ngx-echarts';
import { Subject, takeUntil } from 'rxjs';
import { DynamicsApiService } from './features/dynamics/data-access/dynamics-api.service';
import {
  DYNAMICS_METRICS,
  type DynamicsGranularity,
  type DynamicsMeasure,
  type DynamicsMetric,
  type DynamicsResponse,
} from './features/dynamics/model/dynamics.models';
import {
  DYNAMICS_LABELS,
  MONTHLY_LEDGER_COLUMNS,
  buildMonthlyLedger,
  dynamicsChartOptions,
  formatDynamicsValue,
  monthlyLedgerDisplayValue,
  monthlyLedgerValue,
  type DynamicsMode,
  type MonthlyLedgerColumn,
} from './monthly-stats.view-model';
import {
  positiveMetricRange,
  relativePastelBackground,
  type DailyMetricRange,
} from './daily-log.view-model';
import {
  boundedAllTimeRange,
  isDateRangeOrdered,
  QUICK_RANGE_VALUES,
  quickRangeDates,
  readAnalyticsDateRange,
  readQueryCsv,
  readQueryEnum,
  type QuickRange,
} from './shared/util/analytics-query-state';

type DynamicsState = 'loading' | 'loaded' | 'empty' | 'error';
const DEFAULT_MONTHLY_QUICK_RANGE: Exclude<QuickRange, 'custom' | 'all'> = '1y';
const MONTHLY_CELL_RGB: Record<DynamicsMetric, string> = {
  score: '99, 129, 184',
  steps: '203, 176, 110',
  run: '116, 168, 132',
  bike: '119, 151, 194',
  swim: '104, 174, 183',
  workout: '176, 139, 190',
  bonus: '193, 151, 174',
};

@Component({
  selector: 'sportos-monthly-stats-page',
  standalone: true,
  imports: [NgxEchartsDirective, RouterLink],
  template: `
    <a class="stats-back-link" routerLink="/stats">← Stats</a>
    <section class="dynamics-heading" aria-labelledby="monthly-stats-title">
      <h1 id="monthly-stats-title">Monthly stats</h1>
    </section>

    <section class="card controls" aria-label="Monthly statistics controls">
      <div class="filter-bar">
        <label>Date range
          <select [value]="quickRange()" (change)="setQuickRange(inputValue($event))">
            <option value="custom">Custom range</option>
            <option value="1m">1 month</option>
            <option value="3m">3 months</option>
            <option value="6m">6 months</option>
            <option value="ytd">YTD</option>
            <option value="1y">1 year</option>
            <option value="3y">3 years</option>
            <option value="all">All time</option>
          </select>
        </label>
        <label>From <input type="date" [value]="from()" (input)="setFrom(inputValue($event))"></label>
        <label>To <input type="date" [value]="to()" (input)="setTo(inputValue($event))"></label>
        <label>Group chart by
          <select [value]="granularity()" (change)="setGranularity(inputValue($event))">
            <option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
          </select>
        </label>
        <label>Measure
          <select [value]="measure()" (change)="setMeasure(inputValue($event))">
            <option value="total">Total</option><option value="recordedDayAverage">Average per recorded day</option>
          </select>
        </label>
        <label>Scale
          <select [value]="mode()" (change)="setMode(inputValue($event))">
            <option value="absolute">Absolute</option><option value="indexed">Compare trends</option>
          </select>
        </label>
        <button type="button" (click)="apply()" [disabled]="state() === 'loading'">Apply</button>
      </div>

      <fieldset>
        <legend>Metrics (choose up to four)</legend>
        <div class="metric-picker">
          @for (metric of availableMetrics; track metric) {
            <label><input type="checkbox" [checked]="selectedMetrics().includes(metric)" (change)="toggleMetric(metric, checked($event))"> {{ labels[metric] }}</label>
          }
        </div>
      </fieldset>
      @if (selectionMessage()) { <p class="selection-message" role="alert">{{ selectionMessage() }}</p> }
      <details class="semantics"><summary>How the numbers are calculated</summary><p>Averages skip days without data. Days recorded compares days with data to days in the selected period. To compare trends, each metric starts at 100 at its first non-zero value.</p></details>
    </section>

    @if (state() === 'loading') {
      <section class="card state-card" role="status">Loading monthly statistics…</section>
    } @else if (state() === 'error') {
      <section class="card state-card error" role="alert"><p>{{ errorMessage() }}</p><button type="button" (click)="load()">Retry</button></section>
    } @else if (state() === 'empty') {
      <section class="card state-card"><h2>No data for these dates</h2></section>
    } @else {
      @if (data(); as current) {
        <section class="card chart-card" aria-labelledby="trend-title">
        <div class="section-title"><h2 id="trend-title">Trends</h2><span>{{ formatDate(current.range.from) }} → {{ formatDate(current.range.to) }}</span></div>
        @if (mode() === 'absolute' && hasMixedUnits()) { <p class="axis-note">Use Compare trends to compare metrics with different units.</p> }
        @if (phoneCharts().length > 1) {
          <div class="phone-charts">
            @for (chart of phoneCharts(); track chart.metric) {
              <section>
                <h3>{{ labels[chart.metric] }}</h3>
                <div echarts [theme]="colorScheme.chartTheme()" class="dynamics-chart" [options]="chart.options"
                  role="img" [attr.aria-label]="labels[chart.metric] + ' trend'"></div>
              </section>
            }
          </div>
        } @else {
          <div echarts [theme]="colorScheme.chartTheme()" class="dynamics-chart" [options]="chartOptions()" role="img" aria-label="Selected SportOS metric trends"></div>
        }
        </section>

        <section class="card table-card" aria-labelledby="monthly-title">
        <h2 id="monthly-title">Year and month totals</h2>
        @if (isPhone()) {
          <label class="table-metric">Show
            <select [value]="phoneLedgerMetric()" (change)="setPhoneLedgerMetric(inputValue($event))">
              <option value="distance">Distances (km)</option>
              <option value="days">Days recorded</option>
              @for (column of monthlyLedgerColumns; track column.key) {
                @if (column.key !== 'bike' && column.key !== 'run' && column.key !== 'swim') {
                  <option [value]="column.key">{{ column.label }}</option>
                }
              }
            </select>
          </label>
          <table class="phone-table" aria-labelledby="monthly-title">
            <thead><tr>
              <th scope="col">Month</th>
              @if (phoneLedgerMetric() === 'days') { <th scope="col">Days recorded</th> }
              @else { @for (column of phoneLedgerColumns(); track column.key) { <th scope="col">{{ column.label }}</th> } }
            </tr></thead>
            @for (year of monthlyLedger(); track year.year) {
              <tbody>
                <tr class="year-total">
                  <th scope="row">
                    <button type="button" class="tree-toggle" [attr.aria-expanded]="isYearExpanded(year.year)"
                      [attr.aria-label]="(isYearExpanded(year.year) ? 'Collapse ' : 'Expand ') + year.year" (click)="toggleYear(year.year)">
                      <span aria-hidden="true">{{ isYearExpanded(year.year) ? '−' : '+' }}</span>{{ year.year }}
                    </button>
                  </th>
                  @if (phoneLedgerMetric() === 'days') { <td>{{ coverage(year.recordedDays, year.calendarDays) }}</td> }
                  @else { @for (column of phoneLedgerColumns(); track column.key) { <td>{{ ledgerValue(year, column.key) }}</td> } }
                </tr>
                @if (isYearExpanded(year.year)) {
                  @for (bucket of year.months; track bucket.key) {
                    <tr>
                      <th scope="row">{{ monthLabel(bucket.key) }} @if (bucket.partial) { <small>Partial</small> }</th>
                      @if (phoneLedgerMetric() === 'days') { <td>{{ coverage(bucket.recordedDays, bucket.calendarDays) }}</td> }
                      @else { @for (column of phoneLedgerColumns(); track column.key) {
                        <td [style.background-color]="ledgerCellBackground(bucket, column.key)">{{ ledgerValue(bucket, column.key) }}</td>
                      } }
                    </tr>
                  }
                }
              </tbody>
            }
          </table>
        } @else {
          <div class="table-scroll" tabindex="0" role="region" aria-labelledby="monthly-title">
            <table class="ledger-table">
              <thead><tr><th>Year</th><th>Month</th><th>Days recorded</th>@for (column of monthlyLedgerColumns; track column.key) { <th>{{ column.label }}</th> }</tr></thead>
              <tbody>
                @for (year of monthlyLedger(); track year.year) {
                  @if (isYearExpanded(year.year)) {
                    @for (bucket of year.months; track bucket.key; let first = $first) {
                      <tr class="month-row">
                        <td class="year-cell">@if (first) { <button type="button" class="tree-toggle" [attr.aria-label]="'Collapse ' + year.year" [attr.aria-expanded]="true" (click)="toggleYear(year.year)"><span aria-hidden="true">−</span>{{ year.year }}</button> }</td>
                        <th scope="row" class="month-cell">{{ monthLabel(bucket.key) }} @if (bucket.partial) { <span class="partial">Partial</span> }</th>
                        <td class="coverage">{{ coverage(bucket.recordedDays, bucket.calendarDays) }}</td>
                        @for (column of monthlyLedgerColumns; track column.key) { <td [class]="column.key" [style.background-color]="ledgerCellBackground(bucket, column.key)">{{ ledgerValue(bucket, column.key) }}</td> }
                      </tr>
                    }
                    <tr class="year-total">
                      <th scope="row" colspan="2"><button type="button" class="tree-toggle" [attr.aria-label]="'Collapse ' + year.year" [attr.aria-expanded]="true" (click)="toggleYear(year.year)"><span aria-hidden="true">−</span>Total ({{ year.year }})</button></th>
                      <td class="coverage">{{ coverage(year.recordedDays, year.calendarDays) }}</td>
                      @for (column of monthlyLedgerColumns; track column.key) { <td [class]="column.key">{{ ledgerValue(year, column.key) }}</td> }
                    </tr>
                  } @else {
                    <tr class="year-total collapsed">
                      <th scope="row" colspan="2"><button type="button" class="tree-toggle" [attr.aria-label]="'Expand ' + year.year" [attr.aria-expanded]="false" (click)="toggleYear(year.year)"><span aria-hidden="true">+</span>Total ({{ year.year }})</button></th>
                      <td class="coverage">{{ coverage(year.recordedDays, year.calendarDays) }}</td>
                      @for (column of monthlyLedgerColumns; track column.key) { <td [class]="column.key">{{ ledgerValue(year, column.key) }}</td> }
                    </tr>
                  }
                }
              </tbody>
            </table>
          </div>
        }
        </section>

        <section class="card table-card" aria-labelledby="monthly-summary-title">
        <h2 id="monthly-summary-title">Monthly totals and averages</h2>
        @if (isPhone()) {
          <label class="table-metric">Show
            <select [value]="phoneSummaryMetric()" (change)="setPhoneSummaryMetric(inputValue($event))">
              @for (metric of current.metrics; track metric) { <option [value]="metric">{{ labels[metric] }}</option> }
            </select>
          </label>
          <table class="phone-table" aria-labelledby="monthly-summary-title">
            <thead><tr><th scope="col">Month</th><th scope="col">Total</th><th scope="col">Avg / day</th></tr></thead>
            <tbody>
              @for (bucket of current.monthly; track bucket.key) {
                <tr>
                  <th scope="row">{{ monthLabel(bucket.key) }} {{ bucket.key.slice(0,4) }} @if (bucket.partial) { <small>Partial</small> }</th>
                  @if (phoneSummaryMetric(); as metric) {
                    <td [style.background-color]="cellBackground(bucket, metric, 'total')">{{ value(bucket, metric, 'total') }}</td>
                    <td [style.background-color]="cellBackground(bucket, metric, 'recordedDayAverage')">{{ value(bucket, metric, 'recordedDayAverage') }}</td>
                  }
                </tr>
              }
            </tbody>
          </table>
          <p class="average-note">Averages use days with data.</p>
        } @else {
          <div class="table-scroll" tabindex="0" role="region" aria-labelledby="monthly-summary-title">
            <table>
              <thead><tr><th>Month</th><th>Days recorded</th>@for (metric of current.metrics; track metric) { <th>{{ labels[metric] }} total</th><th>{{ labels[metric] }} avg/day</th> }</tr></thead>
              <tbody>
                @for (bucket of current.monthly; track bucket.key) {
                  <tr>
                    <th scope="row">{{ bucket.key }} @if (bucket.partial) { <span class="partial">Partial</span> }</th>
                    <td>{{ bucket.recordedDays }} / {{ bucket.calendarDays }}</td>
                    @for (metric of current.metrics; track metric) {
                      <td [style.background-color]="cellBackground(bucket, metric, 'total')">{{ value(bucket, metric, 'total') }}</td>
                      <td [style.background-color]="cellBackground(bucket, metric, 'recordedDayAverage')">{{ value(bucket, metric, 'recordedDayAverage') }}</td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        </section>
      }
    }
  `,
  styles: [`
    .stats-back-link { display: inline-block; margin-bottom: 12px; color: var(--link); font-size: 13px; font-weight: 700; }
    .dynamics-heading { margin: 6px 0 22px; }.dynamics-heading h1 { margin: 5px 0; font-size: clamp(28px, 3vw, 40px); letter-spacing: -.035em; }.semantics, .axis-note, .section-title > span { margin: 0; color: var(--text-muted); }
    .table-card > h2 { margin: 0; }
    .table-metric { display: flex; align-items: center; gap: 8px; margin: 12px 0; font-size: 13px; }
    .table-metric select { min-width: 0; min-height: 44px; flex: 1; padding: 6px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: var(--text); font: inherit; }
    .phone-table { table-layout: fixed; white-space: normal; font-size: 13px; font-variant-numeric: tabular-nums; }
    .phone-table :is(th, td) { padding: 8px 4px; overflow-wrap: anywhere; }
    .phone-table thead th { position: static; letter-spacing: 0; text-transform: none; font-size: 11px; }
    .phone-table th:first-child { width: 30%; }
    .phone-table .tree-toggle { min-height: 44px; font-weight: 750; }
    .phone-table small { display: block; color: var(--text-muted); font-weight: 400; }
    .average-note { margin: 8px 0 0; color: var(--text-muted); font-size: 12px; }
    .semantics summary { cursor: pointer; }
    .controls { display: grid; gap: 12px; margin-bottom: 16px; }.controls .filter-bar { margin: 0; } fieldset { min-width: 0; margin: 0; padding: 12px; border: 1px solid var(--border-accent); border-radius: 12px; } legend { padding: 0 6px; color: var(--text-secondary); font-size: 12px; font-weight: 750; }
    .metric-picker { display: flex; flex-wrap: wrap; gap: 8px 18px; }.metric-picker label { display: flex; align-items: center; gap: 6px; }.metric-picker input { min-width: auto; }.semantics, .axis-note, .selection-message { font-size: 12px; }.selection-message { margin: 0; color: var(--danger); }
    .chart-card, .table-card { margin-bottom: 16px; }.section-title { display: flex; justify-content: space-between; align-items: end; gap: 16px; }.section-title h2 { margin: 4px 0 0; }.dynamics-chart { width: 100%; height: min(52vh, 620px); min-height: 400px; }.axis-note { margin-top: 8px; }
    .table-scroll { margin-top: 14px; min-height: 520px; max-height: 760px; overflow: auto; border: 1px solid var(--border); border-radius: 12px; } table { width: 100%; border-collapse: collapse; white-space: nowrap; } th, td { padding: 11px 12px; border-bottom: 1px solid var(--border); text-align: right; } th:first-child, td:first-child { text-align: left; } thead th { position: sticky; top: 0; background: var(--accent-surface); color: var(--text-muted); font-size: 10px; letter-spacing: .04em; text-transform: uppercase; }.ledger-table thead th:nth-child(n+4) { min-width: 78px; }.month-row .year-cell { width: 116px; }.month-cell { color: var(--text-secondary); font-weight: 650; text-align: left; }.coverage { color: var(--text-muted); font-size: 12px; }.tree-toggle { display: inline-flex; align-items: center; gap: 7px; border: 0; padding: 0; background: transparent; color: var(--text); font: inherit; cursor: pointer; }.tree-toggle span { display: inline-grid; width: 17px; height: 17px; place-items: center; border: 1px solid var(--border); border-radius: 4px; color: var(--link); font-weight: 800; line-height: 1; }.year-total th, .year-total td { background: var(--accent-surface); font-weight: 750; border-bottom-color: var(--border-accent); }.year-total.collapsed th, .year-total.collapsed td { background: var(--accent-surface); }.partial { margin-left: 5px; padding: 3px 6px; border-radius: 999px; background: var(--warning-surface); color: var(--warning); font-size: 9px; text-transform: uppercase; }.state-card { display: grid; gap: 12px; justify-items: start; }.state-card.error { color: var(--danger); }
    @media (max-width: 760px) {
      .phone-charts { display: grid; gap: 16px; margin-top: 14px; }
      .phone-charts section { min-width: 0; }
      .phone-charts section + section { border-top: 1px solid var(--border); padding-top: 12px; }
      .phone-charts h3 { font-size: 14px; margin: 0; }
      .phone-charts .dynamics-chart { min-height: 0; height: 190px; }
    }
    .table-scroll:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
    @media (max-width: 700px) {
      .section-title { display: grid; gap: 6px; }
      .dynamics-chart { height: 300px; min-height: 0; }
      .table-scroll { min-height: 0; max-height: 65vh; }
      .tree-toggle, .metric-picker label { min-height: 44px; }
    }
  `],
})
export class MonthlyStatsPageComponent implements OnInit, OnDestroy {
  readonly formatDate = formatDate;

  readonly colorScheme = inject(ColorSchemeService);
  readonly availableMetrics = DYNAMICS_METRICS;
  readonly labels = DYNAMICS_LABELS;
  readonly quickRange = signal<QuickRange>(DEFAULT_MONTHLY_QUICK_RANGE);
  readonly from = signal(defaultRange().from);
  readonly to = signal(defaultRange().to);
  readonly granularity = signal<DynamicsGranularity>('monthly');
  readonly measure = signal<DynamicsMeasure>('total');
  readonly mode = signal<DynamicsMode>('absolute');
  readonly selectedMetrics = signal<DynamicsMetric[]>(['score', 'steps', 'run']);
  readonly state = signal<DynamicsState>('loading');
  readonly errorMessage = signal<string | null>(null);
  readonly selectionMessage = signal<string | null>(null);
  readonly data = signal<DynamicsResponse | null>(null);
  readonly chartOptions = computed(() => dynamicsChartOptions(this.data(), this.measure(), this.mode(), this.selectedMetrics()));
  private readonly phoneLayout = inject(DOCUMENT, { optional: true })?.defaultView?.matchMedia?.('(max-width: 760px)');
  readonly isPhone = signal(this.phoneLayout?.matches ?? false);
  readonly phoneCharts = computed(() => {
    const data = this.data();
    if (!data || !this.isPhone() || this.mode() !== 'absolute') return [];
    return this.selectedMetrics().filter(metric => data.metrics.includes(metric)).map(metric => ({
      metric,
      options: dynamicsChartOptions(data, this.measure(), 'absolute', [metric], false),
    }));
  });
  readonly monthlyLedgerColumns = MONTHLY_LEDGER_COLUMNS;
  readonly phoneLedgerMetric = signal<'distance' | 'days' | MonthlyLedgerColumn>('distance');
  readonly phoneLedgerColumns = computed(() => {
    const mode = this.phoneLedgerMetric();
    return this.monthlyLedgerColumns.filter(({ key }) => mode === 'distance' ? key === 'bike' || key === 'run' || key === 'swim' : key === mode);
  });
  private readonly requestedPhoneSummaryMetric = signal<DynamicsMetric | null>(null);
  readonly phoneSummaryMetric = computed(() => {
    const metrics = this.data()?.metrics ?? [];
    const requested = this.requestedPhoneSummaryMetric();
    return requested && metrics.includes(requested) ? requested : metrics[0] ?? null;
  });

  setPhoneLedgerMetric(value: string) {
    if (value === 'distance' || value === 'days') this.phoneLedgerMetric.set(value);
    else {
      const column = this.monthlyLedgerColumns.find(({ key }) => key === value);
      if (column) this.phoneLedgerMetric.set(column.key);
    }
  }

  setPhoneSummaryMetric(value: string) {
    const metric = this.data()?.metrics.find(key => key === value);
    if (metric) this.requestedPhoneSummaryMetric.set(metric);
  }
  readonly monthlyLedger = computed(() => buildMonthlyLedger(this.data()?.monthly ?? []));
  readonly expandedYears = signal<Set<string>>(new Set());
  private readonly monthlyMetricRanges = computed(() => {
    const buckets = this.data()?.monthly ?? [];
    const ranges: Record<string, DailyMetricRange | null> = {};
    for (const metric of DYNAMICS_METRICS) {
      for (const measure of ['total', 'recordedDayAverage'] as const) {
        ranges[`${metric}:${measure}`] = positiveMetricRange(buckets.map((bucket) => bucket.values[metric]?.[measure]));
      }
    }
    return ranges;
  });
  readonly hasMixedUnits = computed(() => {
    const data = this.data();
    return data ? new Set(data.metrics.map((metric) => data.metricUnits[metric])).size > 1 : false;
  });

  private readonly destroy$ = new Subject<void>();
  private readonly requestCancelled$ = new Subject<void>();

  constructor(private readonly api: DynamicsApiService, private readonly route: ActivatedRoute, private readonly router: Router) {
    const update = (event: MediaQueryListEvent) => this.isPhone.set(event.matches);
    this.phoneLayout?.addEventListener('change', update);
    inject(DestroyRef).onDestroy(() => this.phoneLayout?.removeEventListener('change', update));
  }

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const range = readAnalyticsDateRange(params, defaultRange());
      this.from.set(range.from);
      this.to.set(range.to);
      this.quickRange.set(range.quickRange);
      this.granularity.set(readQueryEnum(params.get('granularity'), ['daily', 'weekly', 'monthly'] as const, 'monthly'));
      this.measure.set(readQueryEnum(params.get('measure'), ['total', 'recordedDayAverage'] as const, 'total'));
      this.mode.set(readQueryEnum(params.get('mode'), ['absolute', 'indexed'] as const, 'absolute'));
      this.selectedMetrics.set(readQueryCsv(params.get('metrics'), DYNAMICS_METRICS, ['score', 'steps', 'run'], 4));
      this.load();
    });
  }

  ngOnDestroy(): void { this.requestCancelled$.next(); this.destroy$.next(); this.destroy$.complete(); }

  apply(): void {
    if (!isDateRangeOrdered(this.from(), this.to())) { this.state.set('error'); this.errorMessage.set('From date must be on or before the to date.'); return; }
    void this.router.navigate([], { relativeTo: this.route, queryParams: {
      from: this.from(), to: this.to(), granularity: this.granularity(), metrics: this.selectedMetrics().join(','), measure: this.measure(), mode: this.mode(),
    } });
  }

  load(): void {
    if (!isDateRangeOrdered(this.from(), this.to())) { this.state.set('error'); this.errorMessage.set('From date must be on or before the to date.'); return; }
    this.requestCancelled$.next(); this.state.set('loading'); this.errorMessage.set(null);
    this.api.monthlyStats({ from: this.from(), to: this.to(), granularity: this.granularity(), metrics: this.selectedMetrics() })
      .pipe(takeUntil(this.requestCancelled$), takeUntil(this.destroy$))
      .subscribe({
        next: (response) => {
          this.data.set(response);
          const years = buildMonthlyLedger(response.monthly);
          this.expandedYears.set(years.length ? new Set([years.at(-1)!.year]) : new Set());
          this.state.set(response.monthly.some((bucket) => bucket.recordedDays > 0) ? 'loaded' : 'empty');
        },
        error: (error: unknown) => { this.data.set(null); this.state.set('error'); this.errorMessage.set(describeError(error)); },
      });
  }

  toggleMetric(metric: DynamicsMetric, selected: boolean): void {
    const current = this.selectedMetrics();
    if (selected && current.length >= 4) { this.selectionMessage.set('Choose at most four metrics.'); return; }
    if (!selected && current.length === 1) { this.selectionMessage.set('Keep at least one metric selected.'); return; }
    this.selectionMessage.set(null);
    this.selectedMetrics.set(selected ? [...current, metric] : current.filter((value) => value !== metric));
  }

  setQuickRange(value: string): void {
    if (!QUICK_RANGE_VALUES.includes(value as QuickRange)) return;
    const range = value as QuickRange;
    this.quickRange.set(range);
    if (range === 'custom') return;
    const dates = range === 'all' ? boundedAllTimeRange() : quickRangeDates(range);
    this.from.set(dates.from);
    this.to.set(dates.to);
    this.apply();
  }

  setFrom(value: string): void { this.from.set(value); this.quickRange.set('custom'); }
  setTo(value: string): void { this.to.set(value); this.quickRange.set('custom'); }
  setGranularity(value: string): void { const valid = validGranularity(value); if (valid) this.granularity.set(valid); }
  setMeasure(value: string): void { if (value === 'total' || value === 'recordedDayAverage') this.measure.set(value); }
  setMode(value: string): void { if (value === 'absolute' || value === 'indexed') this.mode.set(value); }
  inputValue(event: Event): string { return (event.target as HTMLInputElement | HTMLSelectElement).value; }
  checked(event: Event): boolean { return (event.target as HTMLInputElement).checked; }
  value(bucket: DynamicsResponse['monthly'][number], metric: DynamicsMetric, measure: DynamicsMeasure): string { return formatDynamicsValue(bucket, metric, measure, this.data()!.metricUnits[metric]); }
  cellBackground(bucket: DynamicsResponse['monthly'][number], metric: DynamicsMetric, measure: DynamicsMeasure): string | undefined {
    return relativePastelBackground(
      bucket.values[metric]?.[measure],
      this.monthlyMetricRanges()[`${metric}:${measure}`] ?? null,
      MONTHLY_CELL_RGB[metric],
    );
  }

  isYearExpanded(year: string): boolean { return this.expandedYears().has(year); }
  toggleYear(year: string): void {
    const expanded = new Set(this.expandedYears());
    if (expanded.has(year)) expanded.delete(year); else expanded.add(year);
    this.expandedYears.set(expanded);
  }
  monthLabel(key: string): string {
    return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(key.slice(5, 7)) - 1] ?? key;
  }
  coverage(recordedDays: number, calendarDays: number): string { return `${recordedDays} / ${calendarDays}`; }
  ledgerValue(
    bucket: DynamicsResponse['monthly'][number] | ReturnType<typeof buildMonthlyLedger>[number],
    key: MonthlyLedgerColumn,
  ): string {
    const value = 'months' in bucket ? bucket.totals[key] ?? null : monthlyLedgerValue(bucket, key);
    return value === null ? '—' : new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(monthlyLedgerDisplayValue(value, key));
  }
  ledgerCellBackground(bucket: DynamicsResponse['monthly'][number], key: MonthlyLedgerColumn): string | undefined {
    if (key === 'score') return this.cellBackground(bucket, 'score', 'total');
    const value = monthlyLedgerValue(bucket, key);
    if (value === null) return undefined;
    const rgb = {
      bike: '119, 151, 194', run: '116, 168, 132', swim: '104, 174, 183',
      workout: '176, 139, 190', steps: '203, 176, 110', bonus: '193, 151, 174',
    }[key];
    return `rgba(${rgb}, ${value > 0 ? 0.12 : 0.06})`;
  }
}

function validGranularity(value: string | null): DynamicsGranularity | null { return value === 'daily' || value === 'weekly' || value === 'monthly' ? value : null; }
function defaultRange(): { from: string; to: string } { return quickRangeDates(DEFAULT_MONTHLY_QUICK_RANGE); }
function describeError(error: unknown): string { if (!(error instanceof HttpErrorResponse)) return 'Monthly stats could not be loaded.'; if (error.status === 0) return 'The SportOS API is unavailable.'; const body = error.error && typeof error.error === 'object' ? error.error as Record<string, unknown> : {}; return typeof body.message === 'string' ? body.message : `Monthly stats could not be loaded (HTTP ${error.status}).`; }
