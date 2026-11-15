import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import validation from '@/data/transition-validation.json';
import type { Comparison, DashboardData, Dataset, RecentWindow, Region, RegionSeries } from './types';

export async function loadDataset(): Promise<Dataset> {
  const body = await readFile(join(process.cwd(), 'data', 'firechronicle.json'), 'utf8');
  return JSON.parse(body);
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

export function compare(value: number | null, history: number[]): Comparison | null {
  const typical = median(history);
  if (value === null || typical === null || history.length < 3) return null;
  const rank = history.reduce((total, item) => total + (item < value ? 1 : item === value ? 0.5 : 0), 0);
  return { median: typical, percentile: rank / history.length * 100,
    change: typical > 0 ? (value - typical) / typical * 100 : null, years: history.length };
}

function recentComparison(series: RegionSeries, baselineYears: number[], ineligible: Set<string>, monthToDate = false): RecentWindow | null {
  const available = Object.keys(series.recent).sort();
  const last = available.at(-1);
  if (!last) return null;

  const daily = monthToDate ? series.recentMonth ?? series.recent : series.recent;
  const window = monthToDate ? Array.from({ length: Number(last.slice(-2)) }, (_, index) =>
    `${last.slice(0, 7)}-${String(index + 1).padStart(2, '0')}`) : [];
  const platform = ['snpp', 'noaa20', 'noaa21', 'modis', 'aqua', 'terra'].find(
    (sensor) => !ineligible.has(sensor) && daily[last]?.[sensor] && (sensor === 'snpp' || series.models[sensor]?.accepted) &&
      window.every((day) => daily[day]?.[sensor]),
  );
  if (!platform) return null;

  const model = series.models[platform];
  const cursor = new Date(`${last}T00:00:00Z`);
  while (!monthToDate && window.length < 7) {
    const date = cursor.toISOString().slice(0, 10);
    if (!daily[date]?.[platform]) break;
    window.unshift(date);
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  let activity = 0;
  const cumulative = window.map((day) => {
    const factor = platform === 'snpp' ? 1 : model.byMonth[day.slice(5, 7)] ?? model.pooled;
    activity += daily[day][platform].active * factor;
    return activity;
  });

  const history = baselineYears.flatMap((year) => {
    const lastYear = Number(last.slice(0, 4));
    if (year >= lastYear) return [];
    const days = window.map((day) => {
      const alignedYear = year + Number(day.slice(0, 4)) - lastYear;
      return series.daily[`${alignedYear}${day.slice(4)}`]?.snpp;
    });
    return days.every((count) => count !== undefined) ? [days] : [];
  });
  const totals = history.map((days) => days.reduce((total, count) => total + count, 0));
  return { first: window[0], last, activity, sensor: platform, comparison: compare(activity, totals),
    daily: window.map((date, index) => ({ date, cumulative: cumulative[index],
      historicalMedian: history.length < 3 ? null : median(history.map((days) => days.slice(0, index + 1).reduce((sum, count) => sum + count, 0))) })) };
}

export function summarize(dataset: Dataset, region: Region, from: number, to: number): DashboardData {
  const series = dataset.series[region.id];
  const transition = (validation.regions as Record<string, Record<string, { raw_mae: number; adjusted_mae: number }>>)[region.id] ?? {};
  const ineligible = new Set(Object.entries(transition).filter(([, score]) => score.adjusted_mae >= score.raw_mae).map(([sensor]) => sensor));
  const completeYears = Object.entries(Object.groupBy(series.months, (row) => row.month.slice(0, 4)))
    .filter(([, rows]) => rows?.length === 12 && rows.every((row) => row.activity !== null));
  const baselineYears = [...new Set(series.months.filter((row) => row.status === 'observed')
    .map((row) => Number(row.month.slice(0, 4))))];
  const seasonal = Array.from({ length: 12 }, () => new Map<number, number>());
  for (const row of series.months) {
    const year = Number(row.month.slice(0, 4));
    if (row.status === 'observed' && row.activity !== null) {
      seasonal[Number(row.month.slice(5)) - 1].set(year, row.activity);
    }
  }
  const selected = series.months.filter((row) => Number(row.month.slice(0, 4)) >= from && Number(row.month.slice(0, 4)) <= to);
  const months = selected.map((row) => {
    const year = Number(row.month.slice(0, 4));
    const history = [...seasonal[Number(row.month.slice(5)) - 1]].filter(([y]) => y !== year).map(([, value]) => value);
    return { ...row, comparison: compare(row.activity, history) };
  });
  const seasons = seasonal.map((history) => median([...history.values()]));
  const peak = seasons.indexOf(Math.max(...seasons.map((value) => value ?? -1)));
  const busiest = completeYears.filter(([year]) => Number(year) >= from && Number(year) <= to)
    .map(([year, rows]) => ({ year: Number(year), activity: rows!.reduce((sum, row) => sum + (row.activity ?? 0), 0) }))
    .sort((a, b) => b.activity - a.activity)[0];
  const hotspotWindow = series.hotspots.length ? { first: series.hotspots.at(-1)!.day, last: series.hotspots[0].day } : null;
  return { region, recentUpdatedAt: dataset.recentUpdatedAt, source: region.source ?? dataset.source, months, seasons, peakMonth: peak < 0 ? null : peak, busiestYear: busiest ?? null,
    baselineYears, recent: recentComparison(series, baselineYears, ineligible), monthToDate: recentComparison(series, baselineYears, ineligible, true),
    hotspotWindow, models: series.models };
}

export function csv(rows: (string | number | null | undefined)[][]) {
  return rows.map((row) => row.map((value) => {
    const text = String(value ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }).join(',')).join('\r\n') + '\r\n';
}
