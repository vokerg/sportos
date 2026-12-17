import '@angular/compiler';
import type { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import type { ActivitiesApiService } from './features/activities/activities-api.service';
import type { DailyApiService } from './features/daily/data-access/daily-api.service';
import type { DailySummaryRow } from './features/daily/model/daily.models';
import { OverviewPageComponent } from './overview-page.component';
import type { ScoreBreakdownApiService } from './score-breakdown-api.service';
import type { DailyScoreBreakdown } from './score-breakdown.models';

const row: DailySummaryRow = {
  metric_date: '2026-09-11', steps: 5070, run_m: 0, bike_m: 27550, swim_m: 0,
  workout_points: 0, base_points: 22978, bonus_points: 2000,
  total_points: 24978, excel_all_points: null, points_delta_vs_excel: null,
  avg_10d: 1000, avg_20d: 900, avg_30d: 800, avg_60d: 700, avg_365d: 600,
  score_status: 'manual',
};
const breakdown: DailyScoreBreakdown = {
  date: row.metric_date, recomputedAt: '2026-09-11T12:00:00.000Z', scoreStatus: 'manual',
  facts: { steps: row.steps, runM: row.run_m, bikeM: row.bike_m, swimM: 0, workoutPoints: 0 },
  score: { appTotal: row.total_points, excelTotal: null, delta: null, baseTotal: row.base_points, bonusPoints: row.bonus_points, ledgerTotal: row.total_points },
  sourceRecord: null, activities: [], garminObservations: [], sourceRecords: [], ledger: [],
};

describe('OverviewPageComponent', () => {
  it('loads recent official rows and opens the selected-day sheet', () => {
    const api = { dailySummary: vi.fn().mockReturnValue(of([row])) };
    const scoreApi = { getForDate: vi.fn().mockReturnValue(of(breakdown)) };
    const component = createComponent(api, scoreApi);
    component.ngOnInit();

    component.selectDay(row);

    expect(api.dailySummary).toHaveBeenCalledWith({ ...component.range, limit: 30 });
    expect(component.state()).toBe('loaded');
    expect(scoreApi.getForDate).toHaveBeenCalledWith(row.metric_date);
    expect(component.breakdown()).toEqual(breakdown);
  });

  it('loads full sport summaries independently and keeps scores on an activity failure', () => {
    const component = createComponent({ dailySummary: vi.fn().mockReturnValue(of([row])) },
      { getForDate: vi.fn() });
    const activities = vi.fn().mockImplementation(query => query.activityType === 'swim'
      ? throwError(() => new Error('Unavailable'))
      : of({ items: [], summary: { count: 12, distanceM: 65000 } }));
    Object.assign(component, { overviewApi: { list: activities } });
    component.ngOnInit();
    expect(activities).toHaveBeenCalledTimes(4);
    expect(activities).toHaveBeenCalledWith({ ...component.week, activityType: 'bike', limit: 1, offset: 0 });
    expect(component.sportData().bike?.summary.distanceM).toBe(65000);
    expect(component.sportData().swim).toBeUndefined();
    expect(component.activityLoading()).toBe(false);
    expect(component.activityError()).toBe(true);
    expect(component.state()).toBe('loaded');
    expect(component.recent()).toHaveLength(1);
  });

  it('uses the right sport and plural when counting activities', () => {
    const component = createComponent({ dailySummary: vi.fn() }, { getForDate: vi.fn() });
    const [running, cycling, swimming] = component.sports;
    expect(component.activityCount(0, running)).toBe('0 runs');
    expect(component.activityCount(2, running)).toBe('2 runs');
    expect(component.activityCount(1, cycling)).toBe('1 ride');
    expect(component.activityCount(1, swimming)).toBe('1 swim');
    expect(component.activityCount(2, swimming)).toBe('2 swims');
  });

  it('routes the selected day to the complete edit workspace', () => {
    const router = { navigate: vi.fn().mockResolvedValue(true) };
    const component = createComponent(
      { dailySummary: vi.fn().mockReturnValue(of([row])) },
      { getForDate: vi.fn().mockReturnValue(of(breakdown)) },
      router,
    );
    component.selectDay(row);

    component.openDay(true);

    expect(router.navigate).toHaveBeenCalledWith(['/daily', row.metric_date], { queryParams: { edit: 'true' } });
  });
});

function createComponent(
  api: { dailySummary: ReturnType<typeof vi.fn> },
  scoreApi: { getForDate: ReturnType<typeof vi.fn> },
  router: { navigate: ReturnType<typeof vi.fn> } = { navigate: vi.fn().mockResolvedValue(true) },
): OverviewPageComponent {
  return new OverviewPageComponent(
    api as unknown as DailyApiService,
    scoreApi as unknown as ScoreBreakdownApiService,
    router as unknown as Router,
    { list: vi.fn().mockReturnValue(of({ items: [], summary: { count: 0, distanceM: 0 } })) } as unknown as ActivitiesApiService,
  );
}
