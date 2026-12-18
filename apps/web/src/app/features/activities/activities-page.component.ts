import { Component, OnDestroy, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { ActivityListComponent } from './activity-list.component';
import type { ActivitiesQuery, ActivitySource, ActivityType } from './activities-api.service';
import { ActivitiesStore } from './activities.store';
import {
  BIKE_SPEED_OPTIONS, DEFAULT_QUICK_RANGE, DISTANCE_OPTIONS_M, QUICK_RANGE_OPTIONS,
  RUN_PACE_OPTIONS, RUN_SUBTYPE_OPTIONS, SOURCE_OPTIONS, SWIM_PACE_OPTIONS, TYPE_OPTIONS,
  distance, duration, isQuickRange, matchQuickRange, pace, quickRangeDates, sportDistance, type QuickRange,
} from './activity.view-model';

@Component({
  selector: 'sportos-activities-page', standalone: true, imports: [ActivityListComponent], providers: [ActivitiesStore],
  template: `
    <header><h1>Activities</h1></header>
    <div class="filter-toolbar">
      <div class="sport-picker" role="group" aria-label="Filter by sport">
        @for (option of quickSports; track option.value) {
          <button type="button" [attr.aria-pressed]="activityType() === option.value" (click)="selectQuickSport(option.value)">{{ option.label }}</button>
        }
      </div>
    </div>
    <details class="filter-panel">
      <summary>Filters and view</summary>
      <form class="card filters" (submit)="apply($event)" aria-label="Activity filters">
        <div class="filter-row">
          <label>Date range <select [value]="quickRange()" (change)="setQuickRange($any($event.target).value)">@for (option of quickRangeOptions; track option.value) { <option [value]="option.value" [selected]="option.value === quickRange()">{{ option.label }}</option> }</select></label>
          <label>From <input type="date" [value]="from()" (change)="setFrom($any($event.target).value)" /></label>
          <label>To <input type="date" [value]="to()" (change)="setTo($any($event.target).value)" /></label>
          <label>Sport <select [value]="activityType()" (change)="setActivityType($any($event.target).value)">@for (option of typeOptions; track option.value) { <option [value]="option.value" [selected]="option.value === activityType()">{{ option.label }}</option> }</select></label>
          <label>Source <select [value]="source()" (change)="source.set($any($event.target).value)">@for (option of sourceOptions; track option.value) { <option [value]="option.value" [selected]="option.value === source()">{{ option.label }}</option> }</select></label>
        </div>
        @if (isDistanceSport()) {
          <fieldset class="sport-filters"><legend>{{ sportLabel() }} filters</legend>
            <label>Minimum distance <select [value]="minDistanceM()" (change)="minDistanceM.set(+$any($event.target).value)">
              <option value="0">Any distance</option>
              @for (metres of distanceOptions(); track metres) { @if (metres > 0) { <option [value]="metres">At least {{ sportDistance(metres, selectedDistanceSport()) }}</option> } }
            </select></label>
            @if (activityType() === 'run') {
              <label>Run type <select [value]="subtype()" (change)="subtype.set($any($event.target).value)">@for (option of runSubtypeOptions; track option.value) { <option [value]="option.value" [selected]="option.value === subtype()">{{ option.label }}</option> }</select></label>
              <label>Average pace <select [value]="paceUnderSPerKm()" (change)="paceUnderSPerKm.set(+$any($event.target).value)">@for (option of runPaceOptions; track option.value) { <option [value]="option.value">{{ option.label }}</option> }</select></label>
            } @else if (activityType() === 'bike') {
              <label>Average speed <select [value]="minSpeedKmh()" (change)="minSpeedKmh.set(+$any($event.target).value)">
                @for (speed of bikeSpeedOptions; track speed) { <option [value]="speed">{{ speed ? 'At least ' + speed + ' km/h' : 'Any speed' }}</option> }
              </select></label>
            } @else if (activityType() === 'swim') {
              <label>Average pace <select [value]="swimPaceUnderSPer100m()" (change)="swimPaceUnderSPer100m.set(+$any($event.target).value)">@for (option of swimPaceOptions; track option.value) { <option [value]="option.value">{{ option.label }}</option> }</select></label>
            }
          </fieldset>
        }
        <div class="actions"><button type="submit">Apply filters</button><button class="secondary" type="button" (click)="reset()">Reset</button></div>
      </form>
        <div class="view-toolbar"><div class="view-switch" role="group" aria-label="Activity list view">
          <button type="button" [class.active]="view() === 'cards'" [attr.aria-pressed]="view() === 'cards'" (click)="setView('cards')">Cards</button>
          <button type="button" [class.active]="view() === 'compact'" [attr.aria-pressed]="view() === 'compact'" (click)="setView('compact')">Compact</button>
        </div></div>
      @if (store.result(); as data) {
      <section class="summary" aria-label="Filtered activity summary"><strong>{{ data.summary.count }} {{ data.summary.count === 1 ? 'activity' : 'activities' }}</strong><span>{{ duration(data.summary.durationS) }} total time</span><span>{{ distance(data.summary.distanceM) }} total distance</span>@if (data.summary.avgDistanceM !== null) { <span>{{ distance(data.summary.avgDistanceM) }} avg distance</span> } @if (data.summary.avgPaceSPerKm !== null) { <span>{{ pace(data.summary.avgPaceSPerKm) }} avg pace</span> }</section>
      }
    </details>
    @if (store.state() === 'loading') { <section class="card" role="status">Loading activities…</section> }
    @else if (store.state() === 'error') { <section class="card" role="alert">Could not load activities. <button type="button" (click)="load()">Try again</button></section> }
    @else { @if (store.result(); as data) {
      @if (data.items.length === 0) { <section class="card">No activities match these filters.</section> }
      @else { <sportos-activity-list [activities]="data.items" [compact]="view() === 'compact'" /> }
      @if (data.offset > 0 || data.offset + data.items.length < data.summary.count) {
        <nav class="pages" aria-label="Activity pages"><button type="button" [disabled]="data.offset === 0" (click)="page(Math.max(0, data.offset - data.limit))">Previous</button><span>{{ data.offset + 1 }}–{{ data.offset + data.items.length }} of {{ data.summary.count }}</span><button type="button" [disabled]="data.offset + data.items.length >= data.summary.count" (click)="page(data.offset + data.limit)">Next</button></nav>
      }
    } }
  `,
  styles: [`
    .filter-toolbar { margin-bottom: 8px; }
    .sport-picker { display: flex; flex-wrap: wrap; gap: 6px; }
    .sport-picker button {
      min-height: 40px; padding: 6px 10px; border-radius: 999px;
      border: 1px solid var(--border); background: var(--surface); color: var(--text-secondary);
      font-size: 13px;
    }
    .sport-picker button[aria-pressed=true] { border-color: var(--border-accent); background: var(--accent-surface); color: var(--sport-run); }
    .filter-panel { margin-bottom: 16px; }
    .filter-panel summary { width: fit-content; padding: 7px 2px; color: var(--text-secondary); font-size: 13px; font-weight: 650; cursor: pointer; }
    .filter-panel[open] summary { margin-bottom: 8px; }
    .view-toolbar { display: flex; justify-content: flex-end; margin: 12px 0; }.view-switch { display: flex; gap: 3px; padding: 3px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); }
    .view-switch button { padding: 6px 12px; border-radius: 7px; background: transparent; color: var(--text-secondary); font-size: 12px; }.view-switch button.active { background: var(--accent-surface); color: var(--sport-run); }
    header { margin: 4px 0 18px; } h1 { margin: 3px 0; }
    .filters { display: grid; gap: 14px; margin-bottom: 14px; }
    .filter-row,.sport-filters { display: flex; flex-wrap: wrap; align-items: end; gap: 12px; }
    .sport-filters { border: 1px solid var(--border-accent); border-radius: 10px; padding: 10px 14px 14px; background: var(--accent-surface); }
    .sport-filters legend { color: var(--text-secondary); font-size: 13px; font-weight: 800; padding: 0 5px; }
    label { display: grid; gap: 5px; color: var(--text-secondary); font-size: 12px; font-weight: 700; }
    input,select { min-height: 36px; padding: 6px 8px; border: 1px solid var(--border); border-radius: 7px; background: var(--surface); color: var(--text); }
    .actions { display: flex; gap: 8px; }.summary,.pages { display: flex; flex-wrap: wrap; gap: 12px 24px; align-items: center; margin: 12px 0; }
    .summary span,.pages span { color: var(--text-muted); }.pages { justify-content: center; }
  `],
})
export class ActivitiesPageComponent implements OnInit, OnDestroy {
  readonly view = signal<'cards' | 'compact'>('cards');
  private lastQueryKey = '';
  readonly from = signal(''); readonly to = signal(''); readonly quickRange = signal<QuickRange>(DEFAULT_QUICK_RANGE);
  readonly activityType = signal(''); readonly source = signal('strava');
  readonly subtype = signal('');
  readonly minDistanceM = signal(0); readonly paceUnderSPerKm = signal(0);
  readonly minSpeedKmh = signal(0); readonly swimPaceUnderSPer100m = signal(0);
  readonly quickSports = [
    { value: '', label: 'All' }, { value: 'run', label: 'Run' }, { value: 'walk', label: 'Walk' },
    { value: 'bike', label: 'Ride' }, { value: 'swim', label: 'Swim' }, { value: 'workout', label: 'Workout' },
  ] as const;
  readonly typeOptions = TYPE_OPTIONS; readonly sourceOptions = SOURCE_OPTIONS;
  readonly quickRangeOptions = QUICK_RANGE_OPTIONS; readonly runPaceOptions = RUN_PACE_OPTIONS; readonly runSubtypeOptions = RUN_SUBTYPE_OPTIONS;
  readonly bikeSpeedOptions = BIKE_SPEED_OPTIONS; readonly swimPaceOptions = SWIM_PACE_OPTIONS;
  readonly distance = distance; readonly sportDistance = sportDistance; readonly duration = duration; readonly pace = pace; readonly Math = Math;
  private routeSubscription?: Subscription;
  private offset = 0;

  constructor(readonly store: ActivitiesStore, private readonly route: ActivatedRoute, private readonly router: Router) {}
  ngOnInit(): void {
    this.routeSubscription = this.route.queryParamMap.subscribe((params) => {
      this.view.set(params.get('view') === 'compact' ? 'compact' : 'cards');
      const requestedRange = params.get('range');
      if (!params.has('from') && !params.has('to') && !requestedRange) {
        const dates = quickRangeDates(DEFAULT_QUICK_RANGE);
        this.from.set(dates.from); this.to.set(dates.to); this.quickRange.set(DEFAULT_QUICK_RANGE);
      } else if (requestedRange && requestedRange !== 'custom' && isQuickRange(requestedRange)) {
        const dates = quickRangeDates(requestedRange as Exclude<QuickRange, 'custom'>);
        this.from.set(dates.from); this.to.set(dates.to); this.quickRange.set(requestedRange as QuickRange);
      } else {
        this.from.set(params.get('from') ?? ''); this.to.set(params.get('to') ?? '');
        this.quickRange.set(requestedRange === 'custom' ? 'custom' : matchQuickRange(this.from(), this.to()));
      }
      this.activityType.set(params.get('activityType') ?? '');
      this.source.set(params.get('source') ?? 'strava');
      const requestedSubtype = params.get('subtype') ?? '';
      this.subtype.set(RUN_SUBTYPE_OPTIONS.some((option) => option.value === requestedSubtype) ? requestedSubtype : '');
      this.minDistanceM.set(Number(params.get('minDistanceM') ?? 0));
      this.paceUnderSPerKm.set(Number(params.get('paceUnderSPerKm') ?? 0));
      this.minSpeedKmh.set(Number(params.get('minSpeedKmh') ?? 0));
      this.swimPaceUnderSPer100m.set(Number(params.get('swimPaceUnderSPer100m') ?? 0));
      this.offset = Number(params.get('offset') ?? 0);
      if (JSON.stringify(this.query()) !== this.lastQueryKey) this.load();
    });
  }
  ngOnDestroy(): void { this.routeSubscription?.unsubscribe(); this.store.destroy(); }
  isDistanceSport(): boolean { return ['walk', 'run', 'bike', 'swim'].includes(this.activityType()); }
  selectedDistanceSport(): ActivityType { return this.activityType() as ActivityType; }
  sportLabel(): string { return this.typeOptions.find((option) => option.value === this.activityType())?.label ?? ''; }
  distanceOptions(): readonly number[] { return DISTANCE_OPTIONS_M[this.activityType() as keyof typeof DISTANCE_OPTIONS_M] ?? []; }
  setFrom(value: string): void { this.from.set(value); this.quickRange.set('custom'); }
  setTo(value: string): void { this.to.set(value); this.quickRange.set('custom'); }
  setQuickRange(value: string): void {
    if (!isQuickRange(value)) return;
    this.quickRange.set(value as QuickRange);
    if (value === 'custom') return;
    const dates = quickRangeDates(value as Exclude<QuickRange, 'custom'>);
    this.from.set(dates.from); this.to.set(dates.to); this.navigate(0);
  }
  setActivityType(value: string): void {
    if (value === this.activityType()) return;
    this.activityType.set(value);
    this.subtype.set(''); this.minDistanceM.set(0); this.paceUnderSPerKm.set(0); this.minSpeedKmh.set(0); this.swimPaceUnderSPer100m.set(0);
  }
  selectQuickSport(value: ActivityType | ''): void {
    this.setActivityType(value);
    this.navigate(0);
  }
  apply(event: Event): void { event.preventDefault(); this.navigate(0); }
  reset(): void {
    const dates = quickRangeDates(DEFAULT_QUICK_RANGE);
    this.from.set(dates.from); this.to.set(dates.to); this.quickRange.set(DEFAULT_QUICK_RANGE);
    this.activityType.set(''); this.source.set('strava'); this.subtype.set(''); this.minDistanceM.set(0);
    this.paceUnderSPerKm.set(0); this.minSpeedKmh.set(0); this.swimPaceUnderSPer100m.set(0);
    this.navigate(0);
  }
  setView(view: 'cards' | 'compact'): void {
    this.view.set(view);
    void this.router.navigate([], { relativeTo: this.route, queryParams: { view: view === 'compact' ? view : null }, queryParamsHandling: 'merge', replaceUrl: true });
  }
  page(offset: number): void { this.navigate(offset); }
  private navigate(offset: number): void {
    void this.router.navigate(['/activities'], { queryParams: {
      view: this.view() === 'compact' ? 'compact' : null, range: this.quickRange(), from: this.from() || null, to: this.to() || null,
      activityType: this.activityType() || null, source: this.source(), offset: offset || null,
      subtype: this.activityType() === 'run' && this.subtype() || null,
      minDistanceM: this.isDistanceSport() && this.minDistanceM() || null,
      paceUnderSPerKm: this.activityType() === 'run' && this.paceUnderSPerKm() || null,
      minSpeedKmh: this.activityType() === 'bike' && this.minSpeedKmh() || null,
      swimPaceUnderSPer100m: this.activityType() === 'swim' && this.swimPaceUnderSPer100m() || null,
    } });
  }
  private query(): ActivitiesQuery {
    const query: ActivitiesQuery = { limit: 50, offset: this.offset };
    if (this.from()) query.from = this.from(); if (this.to()) query.to = this.to();
    if (this.activityType()) query.activityType = this.activityType() as ActivityType;
    if (this.source() !== 'all') query.source = this.source() as ActivitySource;
    if (this.activityType() === 'run' && this.subtype()) query.subtype = this.subtype() as ActivitiesQuery['subtype'];
    if (this.isDistanceSport() && this.minDistanceM()) query.minDistanceM = this.minDistanceM();
    if (this.activityType() === 'run' && this.paceUnderSPerKm()) query.paceUnderSPerKm = this.paceUnderSPerKm();
    if (this.activityType() === 'bike' && this.minSpeedKmh()) query.minAvgSpeedMps = this.minSpeedKmh() / 3.6;
    if (this.activityType() === 'swim' && this.swimPaceUnderSPer100m()) query.swimPaceUnderSPer100m = this.swimPaceUnderSPer100m();
    return query;
  }
  load(): void {
    const query = this.query(); this.lastQueryKey = JSON.stringify(query);
    this.store.load(query);
  }
}
