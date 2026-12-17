import { formatDate } from '../../../date-time';
import { localCalendarDate } from '../../../shared/util/analytics-query-state';
import type { EChartsCoreOption } from 'echarts/core';
import type { DynamicsMetric, RollingDynamicsMeasure, RollingDynamicsResponse, RollingWindow, ScoreContributionCategory } from './dynamics.models';

export const ROLLING_AGGREGATE_METRICS = ['run', 'swim', 'bike', 'steps', 'score', 'bonus', 'workout'] as const satisfies readonly DynamicsMetric[];
export type RollingAggregateMetric = typeof ROLLING_AGGREGATE_METRICS[number];

export interface RollingAggregateRow {
  date: string;
  values: Partial<Record<RollingAggregateMetric, number | null>>;
  complete: boolean;
}

export function buildRollingAggregateRows(
  responses: Partial<Record<RollingAggregateMetric, RollingDynamicsResponse>>,
  window: RollingWindow,
): RollingAggregateRow[] {
  const source = responses[ROLLING_AGGREGATE_METRICS[0]];
  if (!source) return [];
  const byMetric = Object.fromEntries(ROLLING_AGGREGATE_METRICS.map((metric) => [metric,
    new Map(responses[metric]?.points.map((point) => [point.date, point]))]));
  return source.points.map((point) => {
    const values = Object.fromEntries(ROLLING_AGGREGATE_METRICS.map((metric) => [
      metric,
      byMetric[metric]?.get(point.date)?.windows[window]?.calendarDayAverage ?? null,
    ])) as Partial<Record<RollingAggregateMetric, number | null>>;
    const complete = ROLLING_AGGREGATE_METRICS.every((metric) =>
      byMetric[metric]?.get(point.date)?.windows[window]?.complete ?? false,
    );
    return { date: point.date, values, complete };
  });
}

const WINDOW_COLORS: Record<RollingWindow, string> = {
  7: '#f59e0b', 20: '#db2777', 30: '#2854d9', 60: '#7c3aed', 365: '#059669',
};

export const SCORE_CONTRIBUTION_LABELS: Record<ScoreContributionCategory, string> = {
  steps: 'Steps', run: 'Run', bike: 'Bike', swim: 'Swim', workout: 'Workout', rowing: 'Rowing', sup: 'SUP', hiit: 'HIIT', bonus: 'Bonus', unattributed: 'Unattributed',
};

const SCORE_CONTRIBUTION_COLORS: Record<ScoreContributionCategory, string> = {
  steps: '#60a5fa', run: '#2563eb', bike: '#1e3a8a', swim: '#7dd3fc', workout: '#8b5cf6', rowing: '#14b8a6', sup: '#22c55e', hiit: '#f97316', bonus: '#ec4899', unattributed: '#94a3b8',
};

export function rollingDynamicsChartOptions(
  response: RollingDynamicsResponse | null,
  measure: RollingDynamicsMeasure,
  range?: { from: string; to: string },
): EChartsCoreOption {
  if (!response) return {};
  const today = localCalendarDate();
  const points = response.points.filter((point) => point.date <= today);
  const activeDays = measure === 'activeDays';
  const unit = activeDays ? 'days' : displayUnit(response.unit);
  const grid = { left: 44, right: 24, top: 28, bottom: 100, containLabel: true };
  return {
    animation: false,
    dataZoom: zoomOptions(range, points.map((point) => point.date)),
    color: response.windows.map((window) => WINDOW_COLORS[window]),
    tooltip: {
      trigger: 'axis',
      confine: true,
      valueFormatter: (value: unknown) => activeDays ? formatDays(value) : formatDisplayedValue(value, response.unit),
    },
    legend: { bottom: 0 },
    grid,
    media: [{
      query: { maxWidth: 500 },
      option: { grid: { left: 4, right: 8, bottom: 100 } },
    }, { option: { grid } }],
    xAxis: {
      type: 'category',
      data: points.map((point) => point.date === today ? `${formatDate(point.date)} (Incomplete)` : formatDate(point.date)),
      axisLabel: {
        hideOverlap: true, showMaxLabel: true, alignMaxLabel: 'right',
        formatter: (value: string) => value.replace(' (Incomplete)', '\nIncomplete'),
      },
    },
    yAxis: { type: 'value', name: unit },
    series: response.windows.map((window) => ({
      name: `${window}d ${measure === 'total' ? 'total' : measure === 'activeDays' ? 'active days' : 'avg/day'}`,
      type: 'line',
      showSymbol: points.length <= 60,
      connectNulls: false,
      data: points.map((point) => activeDays
        ? point.windows[window]?.activeDays ?? null
        : displayValue(point.windows[window]?.[rollingMeasure(measure)] ?? null, response.unit)),
    })),
  };
}

export function scoreContributionChartOptions(response: RollingDynamicsResponse | null, window: RollingWindow = response?.windows[0] ?? 30, range?: { from: string; to: string }): EChartsCoreOption {
  if (!response) return {};
  const contribution = response.scoreContributions[window];
  if (!contribution) return {};
  const today = localCalendarDate();
  const points = contribution.points.filter((point) => point.date <= today);
  const grid = { left: 48, right: 24, top: 28, bottom: 110, containLabel: true };
  return {
    animation: false,
    dataZoom: zoomOptions(range, points.map((point) => point.date)),
    color: contribution.categories.map((category) => SCORE_CONTRIBUTION_COLORS[category]),
    tooltip: {
      trigger: 'axis',
      confine: true,
      valueFormatter: (value: unknown) => {
        const numericValue = Number(value);
        return Number.isFinite(numericValue) ? `${numericValue.toLocaleString(undefined, { maximumFractionDigits: 0 })} pts/day` : '—';
      },
    },
    legend: { type: 'scroll', bottom: 0, data: contribution.categories.map((category) => SCORE_CONTRIBUTION_LABELS[category]) },
    grid,
    media: [{
      query: { maxWidth: 500 },
      option: { grid: { left: 4, right: 8, bottom: 110 } },
    }, { option: { grid } }],
    xAxis: {
      type: 'category', boundaryGap: false,
      data: points.map((point) => point.date === today ? `${formatDate(point.date)} (Incomplete)` : formatDate(point.date)),
      axisLabel: {
        hideOverlap: true, showMaxLabel: true, alignMaxLabel: 'right',
        formatter: (value: string) => value.replace(' (Incomplete)', '\nIncomplete'),
      },
    },
    yAxis: { type: 'value', name: 'pts/day', min: 0, splitLine: { lineStyle: { type: 'dashed' } } },
    series: contribution.categories.map((category) => ({
      name: SCORE_CONTRIBUTION_LABELS[category],
      type: 'line',
      stack: 'score-contribution',
      smooth: false,
      showSymbol: false,
      lineStyle: { width: 1 },
      areaStyle: { opacity: 0.9 },
      emphasis: { focus: 'series' },
      data: points.map((point) => point.contributions[category] ?? 0),
    })),
  };
}

export function formatRollingValue(value: number | null | undefined, unit: RollingDynamicsResponse['unit']): string {
  if (value === null || value === undefined) return '—';
  const displayed = displayValue(value, unit)!;
  return formatDisplayedValue(displayed, unit);
}

export function formatRollingMeasureValue(
  value: number | null | undefined,
  measure: RollingDynamicsMeasure,
  unit: RollingDynamicsResponse['unit'],
): string {
  return measure === 'activeDays' ? formatDays(value) : formatRollingValue(value, unit);
}

function formatDisplayedValue(value: unknown, unit: RollingDynamicsResponse['unit']): string {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return '—';
  const formatted = new Intl.NumberFormat(undefined, { maximumFractionDigits: unit === 'metres' ? 2 : 1 }).format(numericValue);
  return unit === 'metres' ? `${formatted} km` : formatted;
}

export function rollingMeasure(measure: RollingDynamicsMeasure): 'total' | 'calendarDayAverage' | 'activeDays' {
  return measure === 'total' ? 'total' : measure === 'activeDays' ? 'activeDays' : 'calendarDayAverage';
}

function formatDays(value: unknown): string {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? `${numericValue.toLocaleString()} days` : '—';
}

function displayValue(value: number | null, unit: RollingDynamicsResponse['unit']): number | null {
  return value === null ? null : unit === 'metres' ? value / 1_000 : value;
}

function displayUnit(unit: RollingDynamicsResponse['unit']): string {
  return unit === 'metres' ? 'km' : unit;
}


function zoomOptions(range: { from: string; to: string } | undefined, dates: string[]) {
  const start = range ? dates.findIndex((date) => date >= range.from) : 0;
  let end = dates.length - 1;
  if (range) while (end > 0 && dates[end]! > range.to) end--;
  const values = range ? { startValue: Math.max(0, start), endValue: Math.max(0, end) } : { start: 0, end: 100 };
  return [{ type: 'inside', ...values, filterMode: 'none', throttle: 50 },
    { type: 'slider', ...values, filterMode: 'none', bottom: 30, height: 24, showDataShadow: false }];
}
