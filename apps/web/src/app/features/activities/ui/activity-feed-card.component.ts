import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ActivityTypeIconComponent } from '../../../shared/ui/activity-type-icon.component';
import type { Activity } from '../activities-api.service';
import { activityFeedMetrics, activityFeedSource, activityFeedTime, activityFeedTitle, displayedSubtype, title } from '../activity.view-model';

@Component({
  selector: 'sportos-activity-feed-card',
  standalone: true,
  imports: [RouterLink, ActivityTypeIconComponent],
  template: `
    @let item = activity();
    <a class="activity" [attr.data-sport]="item.activity_type" [routerLink]="['/activity', item.id]">
      <div class="heading">
        <span class="sport-mark"><sportos-activity-type-icon [activityType]="item.activity_type" /></span>
        <div class="identity">
          <strong>{{ name() }}</strong>
          <div class="meta">{{ title(item) }} @if (subtype()) { · {{ subtype() }} } @if (source()) { · {{ source() }} } @if (item.distanceCorrection) { · Distance corrected }</div>
        </div>
        @if (time()) { <time [attr.datetime]="item.start_time">{{ time() }}</time> }
      </div>
      @if (metrics().length) {
        <dl class="metrics">
          @for (metric of metrics(); track metric.label) {
            <div><dt>{{ metric.label }}</dt><dd>{{ metric.value }}</dd></div>
          }
        </dl>
      }
    </a>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .activity {
      --sport-mark: var(--sport-run);
      display: block; padding: 12px; border: 1px solid var(--border); border-radius: 14px;
      background: var(--surface); color: var(--text); text-decoration: none;
    }
    .activity:hover { border-color: var(--border-accent); }
    .activity[data-sport=walk], .activity[data-sport=steps] { --sport-mark: var(--sport-bike); }
    .activity[data-sport=bike] { --sport-mark: light-dark(#a14b18, #ffb78d); }
    .activity[data-sport=swim], .activity[data-sport=rowing], .activity[data-sport=sup] { --sport-mark: var(--sport-swim); }
    .activity[data-sport=workout], .activity[data-sport=hiit] { --sport-mark: light-dark(#7746a1, #d5adf3); }
    .heading { display: flex; align-items: start; gap: 8px; }
    .sport-mark {
      --activity-icon-size: 21px; --activity-icon-color: var(--sport-mark);
      display: grid; place-items: center; flex: 0 0 34px; height: 34px; border-radius: 8px;
      background: var(--accent-surface);
      background: color-mix(in srgb, var(--sport-mark) 11%, var(--surface));
    }
    .identity { flex: 1; min-width: 0; }
    .identity strong { display: block; font-size: 16px; line-height: 1.26; overflow-wrap: anywhere; }
    .meta, time, dt { color: var(--text-muted); font-size: 11px; }
    .meta { margin-top: 3px; overflow-wrap: anywhere; }
    time { white-space: nowrap; padding-top: 2px; font-variant-numeric: tabular-nums; }
    .metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin: 10px 0 0; }
    .metrics div { display: grid; gap: 2px; align-content: start; min-width: 0; }
    dt { grid-row: 2; overflow-wrap: anywhere; }
    dd { grid-row: 1; margin: 0; font-size: clamp(14px, 4vw, 17px); font-weight: 720; font-variant-numeric: tabular-nums; }
  `],
})
export class ActivityFeedCardComponent {
  readonly activity = input.required<Activity>();
  readonly name = computed(() => activityFeedTitle(this.activity()));
  readonly source = computed(() => activityFeedSource(this.activity()));
  readonly time = computed(() => activityFeedTime(this.activity().start_time));
  readonly metrics = computed(() => activityFeedMetrics(this.activity()));
  readonly subtype = computed(() => displayedSubtype(this.activity()));
  readonly title = title;
}
