import { formatDate, formatDateTime } from '../../../date-time';
import { Component, OnChanges, SimpleChanges, inject, input, output, effect } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { GarminDayStore } from '../state/garmin-day.store';
import { GARMIN_CATEGORY_LABELS, type GarminDayCategoryState, type GarminDayEvidence, type GarminDayCategoryEvidence } from '../model/garmin-day.models';
@Component({
  selector: 'sportos-garmin-day-card', standalone: true, imports: [DecimalPipe, RouterLink], providers: [GarminDayStore],
  template: `
    <section class="garmin-day" aria-label="Garmin Connect" [attr.aria-busy]="store.loading() || store.fetching()">
      <h2>Garmin Connect</h2>
      @if (store.jobMessage()) { <p role="status">{{store.jobMessage()}}</p> }
      @if (store.job(); as job) {
        @if (job.status === 'queued' || job.status === 'running') { <button type="button" (click)="store.checkJob()" [disabled]="store.fetching()">Check Garmin status</button><button type="button" (click)="store.cancelJob()">Cancel Garmin request</button> }
        @if (job.status === 'failed' || job.status === 'cancelled') { <button type="button" (click)="store.retryJob()" [disabled]="store.fetching() || !store.data()?.fetchEnabled">Retry Garmin request</button> }
      }
      @if (store.loading()) { <p role="status">Loading Garmin data…</p> }
      @if (store.data(); as day) {
        <p role="status">{{ day.state === 'missing' ? 'Not fetched' : day.completeness === 'in_progress' ? 'Today’s data is still updating' : day.completeness === 'refresh_required' ? 'Needs a refresh' : day.state === 'partial' ? 'Some data is missing' : 'Saved' }}

          @if (store.fetching()) { · Syncing… }
          @else if (day.result === 'fetched' && day.state === 'current' && day.completeness === 'complete') { · Use Recalculate to update your score. }
          @else if (day.result === 'fetched' && day.completeness !== 'complete') { · Still incomplete. Showing your last saved data. }
          @else if (day.result === 'fetched') { · Some data is still missing. }
</p>
        @if (day.completeness === 'in_progress') {
          <p role="status">For final totals, sync your watch after the day ends, then refresh here and recalculate.</p>
        } @else if (day.completeness === 'refresh_required') {
          <p role="status">Sync your watch, then refresh here and recalculate.</p>
        }
        <div class="actions">
          <button type="button" (click)="store.fetch(true)" [disabled]="store.loading() || !store.data()?.fetchEnabled || store.fetching()">
        {{ store.fetching() ? 'Updating Garmin day…' : day.state !== 'missing' ? 'Refresh from Garmin' : 'Fetch Garmin day' }}
      </button>
          <button type="button" class="secondary" (click)="store.view()" [disabled]="day.state === 'missing'">{{ store.expanded() ? 'Hide metrics' : 'Show metrics' }}</button>
        </div>
        @if (!day.fetchEnabled) { <p class="muted">{{day.fetchAvailability === 'worker_offline' ? 'Garmin sync is temporarily unavailable.' : 'Connect Garmin to sync.'}} Your saved data is still here.</p> }
        @if (store.expanded()) {
          <div class="categories">
            @for (item of visibleCategories(day.categories); track item.category) {
              <article>
                <h3>{{ labels[item.category] }}</h3>
                @if (inspection() || !item.evidence) { <p>{{ status(item.state) }}</p> }
                @if (inspection()) {
                @if (item.retainedAt) { <p class="muted">Retained {{ formatDateTime(item.retainedAt) }} · {{ formatDate(day.date) }}</p> }
                @if (item.attemptedAt && item.state !== 'available') { <p class="muted">Last attempt {{ formatDateTime(item.attemptedAt) }}</p> }
                @if (item.retainedAt && ['failed', 'authentication_required', 'rate_limited'].includes(item.state)) { <p>Showing the previous retained version.</p> }
                }
                @if (item.evidence; as evidence) {
                  @if (item.category === 'weight') {
                    @for (measurement of evidence.measurements ?? []; track $index) {
                      <div class="measurement">
                        <strong>Measurement {{ $index + 1 }}</strong>
                        <span>{{ measurement.recordedAt ? formatDateTime(measurement.recordedAt) : 'Source timestamp not recorded' }}</span>
                        <dl>
                          <dt>Weight</dt><dd>{{ measurement.weightKg === null ? 'Not recorded' : (measurement.weightKg | number:'1.1-3') + ' kg' }}</dd>
                          <dt>BMI</dt><dd>{{ measurement.bmi ?? 'Not recorded' }}</dd>
                          <dt>Body fat</dt><dd>{{ measurement.bodyFatPct === null ? 'Not recorded' : measurement.bodyFatPct + ' %' }}</dd>
                          <dt>Skeletal muscle mass</dt><dd>{{ measurement.muscleMassKg === null ? 'Not recorded' : measurement.muscleMassKg + ' kg' }}</dd>
                          <dt>Bone mass</dt><dd>{{ measurement.boneMassKg === null ? 'Not recorded' : measurement.boneMassKg + ' kg' }}</dd>
                          <dt>Body water</dt><dd>{{ measurement.bodyWaterPct === null ? 'Not recorded' : measurement.bodyWaterPct + ' %' }}</dd>
                        </dl>
                      </div>
                    }
                  } @else if (item.category === 'activities') {
                    @if (evidence.uncoveredStravaActivities) {
                      <p role="status">Some Strava activities don’t have a Garmin match.</p>
                    }
                    <p>{{ evidence.count ?? 0 }} Garmin activities @if (!evidence.complete) { · Incomplete } </p>
                    @if (inspection()) {
                    <ul>@for (activity of evidence.activities ?? []; track activity.ordinal) {
                      <li>
                        @if (inspection()) { Activity {{ activity.ordinal }} · {{ activity.reconciliation }} · {{ activity.resourceState }} }
                        @else if (!activity.activityId) { Activity {{ activity.ordinal }} · Not linked }
                        @if (activity.activityId) { <a [routerLink]="['/activity', activity.activityId]">Activity {{ activity.ordinal }}</a> }
                      </li>
                    }</ul>
                    } @else { <p class="muted">{{ linkedCount(evidence) }} linked · {{ (evidence.count ?? 0) - linkedCount(evidence) }} not linked. Details in Sources.</p> }
                  } @else {
                    <dl>@for (metric of metricRows(evidence); track metric.key) { <dt>{{ metric.label }}</dt><dd>{{ metric.value }}</dd> }</dl>
                  }
                }
                @if (inspection() && item.resourceAvailable) { <button type="button" class="resource" (click)="store.resource(item.category)" [disabled]="store.resourceLoading() || store.fetching()">View source JSON</button> }
              </article>
            }
          </div>
          @if (inspection() && store.resourceLoading()) { <p role="status">Reading retained resource…</p> }
          @if (inspection() && store.resourceError()) { <p role="alert">{{ store.resourceError() }}</p> }
          @if (inspection() && store.resourceJson(); as raw) { <details open><summary>Advanced Garmin resource — source evidence</summary><pre>{{ raw }}</pre></details> }
        }
      }
      @if (store.error()) { <p class="error" role="alert">{{ store.error() }}</p>
        @if (!store.data()) { <button type="button" (click)="store.load(date())">Retry loading</button> }
      }
    </section>
  `,
  styles: [`
    .garmin-day { border: 1px solid var(--border-accent); border-radius: 12px; padding: 16px; margin-bottom: 12px; background: var(--accent-surface); }
    h2 { font-size: 16px; margin: 0 0 8px; } h3 { font-size: 14px; margin: 0; }
    p { font-size: 13px; margin: 6px 0; } .actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0; }
    .categories { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(230px, 100%), 1fr)); gap: 12px; margin-top: 12px; }
    article { background: var(--surface); padding: 12px; border-radius: 8px; border: 1px solid var(--border); min-width: 0; }
    dl { display: grid; grid-template-columns: 1fr auto; gap: 4px 12px; font-size: 13px; } dd { margin: 0; } .muted { color: var(--text-muted); font-size: 11px; }
    .measurement { border-top: 1px solid var(--border); margin-top: 8px; padding-top: 8px; } .measurement span { display: block; font-size: 12px; }
    .error { color: var(--danger); } pre { max-height: 360px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 11px; }
    .resource { font-size: 12px; } ul { padding-left: 16px; font-size: 13px; } a { margin-left: 6px; }
  `],
})
export class GarminDayCardComponent implements OnChanges {
  readonly formatDate = formatDate;
  readonly formatDateTime = formatDateTime;
  readonly inspection = input(false);
  readonly coverageRevision = input(0);
  readonly linkedActivities = output<string[]>();
  constructor() {
    effect(() => {
      const activities = this.store.data()?.categories.find(item => item.category === 'activities')?.evidence?.activities ?? [];
      this.linkedActivities.emit(activities.flatMap(activity => activity.activityId ? [activity.activityId] : []));
    });
  }
  linkedCount(evidence: GarminDayEvidence): number {
    return evidence.activities?.filter(activity => activity.activityId).length ?? 0;
  }
  visibleCategories(categories: GarminDayCategoryEvidence[]) {
    return this.inspection() ? categories : categories.filter(item => item.evidence && (this.metricRows(item.evidence).length > 0 || (item.evidence.measurements?.length ?? 0) > 0 || item.category === 'activities'));
  }
  readonly date = input.required<string>();
  readonly store = inject(GarminDayStore); readonly labels = GARMIN_CATEGORY_LABELS;
  ngOnChanges(changes?: SimpleChanges) {
    if ((!changes || changes['date'] || (changes['coverageRevision'] && !this.store.fetching())) && this.date()) this.store.load(this.date());
  }
  status(state: GarminDayCategoryState): string {
    return { missing: 'Not fetched', available: 'Available', not_recorded: 'Not recorded for this date', unsupported: 'Unsupported by this endpoint/device', private: 'Private in Garmin', failed: 'Failed — retry available', authentication_required: 'Authentication required — reconnect Garmin', rate_limited: 'Rate limited — retry later' }[state];
  }
  metricRows(evidence: GarminDayEvidence) {
    return Object.entries(evidence).filter(([,value]) => typeof value === 'number' || (this.inspection() && value === null)).map(([key,value]) => {
      const entry = METRICS[key]; return { key, label: entry?.[0] ?? key, value: value === null ? 'Not recorded' : formatMetric(key, value as number, entry?.[1] ?? '') };
    });
  }
}
const METRICS: Record<string, [string,string]> = {
  steps: ['Steps',''], distanceM: ['Distance',' m'], totalCalories: ['Total calories',' kcal'], activeCalories: ['Active calories',' kcal'], restingCalories: ['Resting calories',' kcal'], floorsClimbed: ['Floors climbed',''], floorsDescended: ['Floors descended',''], moderateIntensityMinutes: ['Moderate intensity',' min'], vigorousIntensityMinutes: ['Vigorous intensity',' min'],
  sleepSeconds: ['Sleep',' s'], deepSleepSeconds: ['Deep sleep',' s'], lightSleepSeconds: ['Light sleep',' s'], remSleepSeconds: ['REM sleep',' s'], awakeSeconds: ['Awake',' s'], napSeconds: ['Naps',' s'], restingBpm: ['Resting',' bpm'], minBpm: ['Lowest',' bpm'], maxBpm: ['Highest',' bpm'], lastNightAvgMs: ['Last night HRV average',' ms'], lastNightHighMs: ['Last night HRV high',' ms'], weeklyAvgMs: ['Weekly HRV average',' ms'], averageLevel: ['Average stress',''], maxLevel: ['Maximum stress',''], charged: ['Body Battery charged',''], drained: ['Body Battery drained',''],
};

function formatMetric(key: string, value: number, unit: string): string {
  if (key.endsWith('Seconds')) {
    const minutes = Math.round(value / 60);
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  }
  if (key === 'distanceM') return `${(value / 1000).toLocaleString('en-US', {maximumFractionDigits: 2})} km`;
  return `${value.toLocaleString('en-US', {maximumFractionDigits: 1})}${unit}`;
}
