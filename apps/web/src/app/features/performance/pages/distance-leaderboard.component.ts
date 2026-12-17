import { NgTemplateOutlet } from '@angular/common';
import { formatDate } from '../../../date-time';
import { Component, OnInit, inject, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DistanceLeaderboardStore } from '../state/distance-leaderboard.store';
@Component({
  selector:'sportos-distance-leaderboard',standalone:true,imports:[RouterLink,NgTemplateOutlet],providers:[DistanceLeaderboardStore],
  template:`
    <section class="card" aria-labelledby="distance-leaderboard-title">
      <h2 id="distance-leaderboard-title">Distance leaderboard</h2>
      <form class="leaderboard-filters" (submit)="refresh(); $event.preventDefault()">
        <div class="main-filter">
          <label>Distance <select [value]="store.distanceM()" (change)="store.distanceM.set(+$any($event.target).value)">
            @for (target of targets(); track target) {<option [value]="target">{{label(target)}}</option>}
          </select></label>
          <button type="submit" class="secondary" [disabled]="store.loading()">Apply</button>
        </div>
        <details class="filter-options"><summary>More filters</summary>
          <div class="main-filter">
            <label>From <input type="date" [value]="store.from()" (input)="store.from.set($any($event.target).value)" /></label>
            <label>To <input type="date" [value]="store.to()" (input)="store.to.set($any($event.target).value)" /></label>
            <label>Per page <select [value]="store.pageSize()" (change)="pageSize(+$any($event.target).value)">
              <option [value]="50">50</option><option [value]="100">100</option><option [value]="200">200</option>
            </select></label>
          </div>
        </details>
      </form>
      @if(store.loading()) {<p role="status">Loading best times…</p>}
      @if(store.error()) {<p role="alert">{{store.error()}}</p><button (click)="store.retry()">Retry</button>}
      @if(store.result(); as result) {
        <details class="coverage"><summary>Coverage: {{result.coverage.measuredCurrent}} of {{result.coverage.eligibleRuns}} runs measured</summary>
          <p>Excel: {{result.coverage.legacyLinked}} linked, {{result.coverage.legacyUnmatched}} unlinked ({{result.coverage.legacyAmbiguous}} ambiguous).
            Estimated only: {{result.coverage.estimatedOnly}}; known missing streams: {{result.coverage.missingRichDetail}};
            unprocessed: {{result.coverage.unprocessed}}; stale/failed: {{result.coverage.staleOrFailed}}; unavailable: {{result.coverage.unavailable}}.</p>
          <p>Unmeasured runs may include faster times. Excel times are shown as recorded. Strava and Garmin times exclude pauses. These aren’t official race records.</p>
        </details>
        @if(!result.rows.length) {<p role="status">No timed efforts for this distance and date range.</p>}
        @else {
          <ng-template #sourceDetails let-row>
            <details class="source-details">
              <summary>{{ source(row.source) }} details</summary>
              <p>{{ row.pausePolicy === 'historical_excel' ? 'Original recorded time' : row.pausePolicy === 'moving_flags' ? 'Moving time' : 'Timer time' }}
                @if (row.reason) { · {{ reason(row.reason) }} }
              </p>
              @if (row.eventId) { <button type="button" class="secondary" (click)="inspect.emit(row.eventId)">View Excel record</button> }
              @if (row.alternatives.length) {
                <p>Other recorded times ({{ row.alternativeCount }})</p>
                @if (row.alternativeCount > row.alternatives.length) { <p>Showing {{ row.alternatives.length }} of {{ row.alternativeCount }}.</p> }
                @for (other of row.alternatives; track $index) {
                  <p>{{ source(other.source) }} · {{ duration(other.durationS) }} @if(other.reason){ · {{ reason(other.reason) }} }
                    @if (other.eventId) { <button type="button" class="secondary" (click)="inspect.emit(other.eventId)">View Excel record</button> }
                  </p>
                }
              }
            </details>
          </ng-template>
          <ol class="phone-rows" aria-label="Best times" [attr.start]="result.rows[0].rank">
            @for (row of result.rows; track row.id) {
              <li [attr.value]="row.rank">
                <div class="phone-result">
                  <strong class="result-time">{{ duration(row.durationS) }}</strong>
                  <time [attr.datetime]="row.date">{{ formatDate(row.date) }}</time>
                  @if (row.activityId) { <a [routerLink]="['/activity',row.activityId]">Open run</a> }
                </div>
                <ng-container [ngTemplateOutlet]="sourceDetails" [ngTemplateOutletContext]="{ $implicit: row }" />
              </li>
            }
          </ol>
          <div class="table-scroll" role="region" aria-labelledby="distance-leaderboard-title" tabindex="0">
            <table><thead><tr><th>Rank</th><th>Time</th><th>Date</th><th>Source</th><th>Run</th></tr></thead><tbody>
              @for (row of result.rows; track row.id) {
                <tr><td>{{row.rank}}</td><td class="result-time">{{duration(row.durationS)}}</td>
                  <td><time [attr.datetime]="row.date">{{ formatDate(row.date) }}</time></td>
                  <td><ng-container [ngTemplateOutlet]="sourceDetails" [ngTemplateOutletContext]="{ $implicit: row }" /></td>
                  <td>@if(row.activityId){<a [routerLink]="['/activity',row.activityId]">Open run</a>}</td>
                </tr>
              }
            </tbody></table>
          </div>
        }
        <nav class="pagination" aria-label="Leaderboard pages">
          <span role="status">{{result.rows.length ? result.offset + 1 : 0}}–{{result.offset + result.rows.length}} of {{result.total}} records</span>
          <button class="secondary jump" type="button" (click)="page(0)" [disabled]="store.loading() || result.offset === 0">First</button>
          <button class="secondary" type="button" (click)="page(result.offset - result.limit)" [disabled]="store.loading() || result.offset === 0">Previous</button>
          <button class="secondary" type="button" (click)="page(result.offset + result.limit)" [disabled]="store.loading() || result.offset + result.limit >= result.total">Next</button>
          <button class="secondary jump" type="button" (click)="page(lastOffset(result.total, result.limit))" [disabled]="store.loading() || result.offset + result.limit >= result.total">Last</button>
        </nav>
      }
    </section>`,
  styles:[`
    :host { display:block; margin-bottom:16px; }
    p { color:var(--text-muted); font-size:13px; }
    .main-filter { display:flex; flex-wrap:wrap; gap:8px; align-items:end; }
    .main-filter label { display:grid; gap:4px; min-width:0; color:var(--text-muted); font-size:13px; }
    .main-filter :is(input, select, button), .source-details button { min-height:44px; }
    .filter-options, .coverage { margin:8px 0; color:var(--text-muted); font-size:13px; }
    summary { cursor:pointer; padding:8px 0; }
    .source-details { color:var(--text-secondary); font-size:13px; }
    table { width:100%; border-collapse:collapse; }
    th,td { padding:10px; text-align:left; border-bottom:1px solid var(--border); }
    .table-scroll { overflow-x:auto; }
    .table-scroll:focus-visible { outline:3px solid var(--focus); outline-offset:2px; }
    .result-time, time { white-space:nowrap; font-variant-numeric:tabular-nums; }
    .result-time { font-weight:750; }
    .phone-rows { display:none; }
    .pagination { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:14px; }
    .pagination span { margin-right:auto; }
    @media (max-width:760px) {
      .table-scroll, .pagination .jump { display:none; }
      .phone-rows { display:block; padding:0 0 0 2.25em; margin:4px 0; font-size:14px; }
      .phone-rows li { padding:5px 0; border-top:1px solid var(--border); }
      .phone-rows li::marker { color:var(--text-muted); font-variant-numeric:tabular-nums; }
      .phone-result { display:flex; align-items:center; flex-wrap:wrap; gap:4px 10px; min-height:44px; }
      .phone-result time { color:var(--text-muted); }
      .phone-result a { margin-left:auto; min-height:44px; display:inline-flex; align-items:center; }
      .source-details summary { padding:4px 0 7px; }
      .pagination span { flex-basis:100%; }
      .pagination button { min-height:44px; }
    }
  `],
})
export class DistanceLeaderboardComponent implements OnInit {
  readonly formatDate = formatDate;

  readonly store=inject(DistanceLeaderboardStore);
  readonly inspect=output<string>();
  readonly viewChange=output<void>();
  refresh(){this.viewChange.emit();this.store.load();}
  page(offset:number){this.viewChange.emit();this.store.goTo(offset);}
  pageSize(size:number){this.viewChange.emit();this.store.setPageSize(size);}
  lastOffset(total:number,limit:number){return Math.max(0,Math.floor((total-1)/limit)*limit);}
  readonly targets=this.store.targets;
  ngOnInit(){this.store.load();}
  label(target:number){return target===21097.5?'Half marathon':target===42195?'Marathon':`${target/1000} km`;}
  source(source:string){return source==='excel'?'Excel':source==='strava'?'Strava':'Garmin';}
  reason(reason:string){return reason.replaceAll('_',' ');}
  duration(seconds:number){const s=Math.round(seconds);return s>=3600?`${Math.floor(s/3600)}:${String(Math.floor(s/60)%60).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`:`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;}
}
