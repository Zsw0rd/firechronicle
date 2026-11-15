import type { CalendarMonth } from './types';

function monthAfter(month: string, offset: number) {
  const [year, index] = month.split('-').map(Number);
  return new Date(Date.UTC(year, index - 1 + offset, 1)).toISOString().slice(0, 7);
}

export function criticalPeriods(rows: CalendarMonth[]) {
  const observed = new Map(rows.flatMap((row) => row.status === 'observed' && row.activity !== null
    ? [[row.month, row.activity] as const] : []));
  const byStart = Array.from({ length: 12 }, () => [] as number[]);
  for (const [month, first] of observed) {
    const second = observed.get(monthAfter(month, 1));
    const third = observed.get(monthAfter(month, 2));
    if (second !== undefined && third !== undefined) byStart[Number(month.slice(5)) - 1].push(first + second + third);
  }
  const seasons = byStart.flatMap((sample, start) => {
    if (sample.length < 3) return [];
    const values = sample.toSorted((a, b) => a - b);
    const median = (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
    return [{ start, end: (start + 2) % 12, median, seasons: values.length }];
  });
  const peak = seasons.filter((season) => season.median > 0).sort((a, b) => b.median - a.median || b.seasons - a.seasons)[0];
  const unusual = rows.flatMap((row) => {
    const comparison = row.comparison;
    return comparison && comparison.percentile >= 90 && row.activity !== null && row.activity > comparison.median
      ? [{ ...row, comparison }] : [];
  }).sort((a, b) => b.comparison.percentile - a.comparison.percentile ||
    (b.comparison.change ?? -Infinity) - (a.comparison.change ?? -Infinity) || b.month.localeCompare(a.month)).slice(0, 3);

  return { peak, eligibleSeasons: seasons.length, unusual };
}
