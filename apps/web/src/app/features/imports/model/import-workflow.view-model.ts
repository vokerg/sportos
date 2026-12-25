import type { ImportBatchHistoryItem, ImportDiagnostic, ImportJob } from './imports.models';

export function importSourceLabel(sourceKind: ImportBatchHistoryItem['sourceKind']): string {
  return { xlsx: 'Excel', google_sheets: 'Google Sheets', strava: 'Strava', garmin: 'Garmin', fit: 'FIT', manual: 'Manual entry' }[sourceKind];
}

export type ImportRequestState = 'idle' | 'loading' | 'loaded' | 'error';

export function importDiagnosticLocation(diagnostic: ImportDiagnostic): string {
  if (diagnostic.sheetName && diagnostic.rowIndex) return `${diagnostic.sheetName} row ${diagnostic.rowIndex}`;
  if (diagnostic.sheetName) return diagnostic.sheetName;
  return 'Import diagnostic';
}

export function importDiagnosticKey(diagnostic: ImportDiagnostic): string {
  return [
    diagnostic.severity,
    diagnostic.code,
    diagnostic.message,
    diagnostic.sheetName ?? '',
    diagnostic.rowIndex ?? '',
    diagnostic.recordedAt ?? '',
  ].join('|');
}

export function importJobSuccessMessage(job: ImportJob): string {
  const result = job.result && typeof job.result === 'object'
    ? job.result as Record<string, unknown>
    : {};
  const dailyRows = safeCount(result.dailyRows);
  const activities = safeCount(result.activities);
  const performanceEvents = safeCount(result.performanceEvents);
  const warnings = Array.isArray(result.warnings) ? result.warnings.length : 0;
  const garminObservations = safeCount(result.garminObservations);
  if (job.workbookKind === 'garmin_csv') {
    const inserted = safeCount(result.garminInserted);
    const unchanged = safeCount(result.garminUnchanged);
    const updated = safeCount(result.garminUpdated);
    const counts = [`${garminObservations} ${garminObservations === 1 ? 'record' : 'records'}`];
    if (inserted) counts.push(`${inserted} new`);
    if (updated) counts.push(`${updated} updated`);
    if (unchanged) counts.push(`${unchanged} unchanged`);
    if (warnings) counts.push(`${warnings} ${warnings === 1 ? 'warning' : 'warnings'}`);
    return `Garmin import complete. ${counts.join(' · ')}. Scores unchanged.`;
  }
  const counts: string[] = [];
  if (dailyRows) counts.push(`${dailyRows} ${dailyRows === 1 ? 'day' : 'days'}`);
  if (activities) counts.push(`${activities} ${activities === 1 ? 'activity' : 'activities'}`);
  if (performanceEvents) counts.push(`${performanceEvents} ${performanceEvents === 1 ? 'result' : 'results'}`);
  if (warnings) counts.push(`${warnings} ${warnings === 1 ? 'warning' : 'warnings'}`);
  return counts.length ? `Import complete. ${counts.join(' · ')}.` : 'Import complete.';
}

export function isActiveImportJob(job: ImportJob | null): boolean {
  return job?.status === 'queued' || job?.status === 'running';
}

export function isTerminalImportJob(job: ImportJob): boolean {
  return job.status === 'succeeded' || job.status === 'failed' || job.status === 'cancelled';
}

function safeCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
