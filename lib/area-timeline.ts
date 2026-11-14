import { compare } from './data';
import { filterArchive, loadHotspotIndex, loadHotspotMonth } from './hotspot-archive';
import type { AreaTimeline, Coordinate, DataSource, Month, SensorCount } from './types';

const reference = 'snpp';
const priority = [reference, 'noaa20', 'modis', 'terra', 'aqua'];
const minimumMonths = 36;
type Pair = { month: string; source: number; target: number };
type MonthlyCounts = { month: string; sensors: Record<string, SensorCount> };

function train(pairs: Pair[]) {
  const size = pairs.reduce((sum, row) => sum + row.source, 0);
  const target = pairs.reduce((sum, row) => sum + row.target, 0);
  if (!size || !target || new Set(pairs.map(({ month }) => month.slice(0, 4))).size < 2) return null;
  const pooled = target / size;
  const seasonal = Object.groupBy(pairs, ({ month }) => month.slice(5));
  return (month: string) => {
    const sample = seasonal[month.slice(5)] ?? [];
    const source = sample.reduce((sum, row) => sum + row.source, 0);
    if (sample.length < 3 || !source) return pooled;
    const prior = source / sample.length;
    return (sample.reduce((sum, row) => sum + row.target, 0) + pooled * prior) / (source + prior);
  };
}

function validate(rows: MonthlyCounts[], sensor: string) {
  const pairs = rows.flatMap(({ month, sensors }) => sensors[sensor] && sensors[reference]
    ? [{ month, source: sensors[sensor].active, target: sensors[reference].active }] : []);
  if (pairs.length < minimumMonths) return null;
  if (new Set(pairs.filter(({ source, target }) => source > 0 && target > 0).map(({ month }) => month.slice(0, 4))).size < 3) return null;
  const adjustment = train(pairs);
  const folds = Object.entries(Object.groupBy(pairs, ({ month }) => month.slice(0, 4)));
  if (!adjustment || folds.length < 3) return null;

  let raw = 0;
  let adjusted = 0;
  for (const [year, withheld] of folds) {
    const predict = train(pairs.filter(({ month }) => !month.startsWith(year)));
    if (!predict) return null;
    for (const row of withheld ?? []) {
      raw += Math.abs(row.source - row.target);
      adjusted += Math.abs(row.source * predict(row.month) - row.target);
    }
  }
  return { adjustment, accepted: adjusted < raw, rawMae: raw / pairs.length, adjustedMae: adjusted / pairs.length,
    trainingMonths: pairs.length };
}

export function calibrateArea(rows: MonthlyCounts[], source: DataSource): AreaTimeline {
  const fitted = Object.fromEntries(priority.slice(1).flatMap((platform) => {
    const model = validate(rows, platform);
    return model ? [[platform, model] as const] : [];
  }));
  const observed = Object.groupBy(rows.filter(({ sensors }) => sensors[reference]), ({ month }) => month.slice(5));
  const months = rows.map(({ month, sensors }) => {
    const platform = priority.find((p) => sensors[p] && (p === reference || fitted[p]?.accepted));
    const factor = platform ? platform === reference ? 1 : fitted[platform].adjustment(month) : null;
    const activity = platform && factor !== null ? Math.round(sensors[platform].active * factor * 100) / 100 : null;
    const status: Month['status'] = platform === reference ? 'observed' : platform ? 'calibrated' : 'unavailable';
    const baseline = (observed[month.slice(5)] ?? []).filter((row) => row.month !== month).map((row) => row.sensors[reference].active);
    return { month, sensors, activity, source: platform ?? null, status, factor, comparison: compare(activity, baseline) };
  });
  const models = Object.fromEntries(Object.entries(fitted).map(([p, { rawMae, adjustedMae, trainingMonths, accepted }]) =>
    [p, { rawMae, adjustedMae, trainingMonths, accepted }]));
  return { months, models, source };
}

export async function buildAreaTimeline(region: string, polygon: Coordinate[], source: DataSource, signal: AbortSignal) {
  const index = await loadHotspotIndex();
  const available = Object.entries(index[region] ?? {}).sort(([a], [b]) => a.localeCompare(b));
  if (!available.length) return null;

  const counts: MonthlyCounts[] = [];
  for (let offset = 0; offset < available.length; offset += 8) {
    signal.throwIfAborted();
    const batch = await Promise.all(available.slice(offset, offset + 8).map(async ([month, metadata]) => {
      const [year, number] = month.split('-').map(Number);
      const days = new Date(Date.UTC(year, number, 0)).getUTCDate();
      const covered = Object.keys(metadata.coverageDays).filter((platform) => metadata.coverageDays[platform] === days);
      const occupied = Object.fromEntries(covered.map((platform) => [platform, new Set<string>()]));
      const detections = Object.fromEntries(covered.map((platform) => [platform, 0]));
      if (covered.length) {
        const payload = await loadHotspotMonth(region, month, metadata);
        for (const { point, cell } of filterArchive(payload, month, null, null, null, polygon)) {
          const set = occupied[point.platform];
          if (!set) continue;
          set.add(cell);
          detections[point.platform]++;
        }
      }
      const sensors = Object.fromEntries(covered.map((platform) => [platform, { active: occupied[platform].size, detections: detections[platform] }]));
      if (occupied.terra && occupied.aqua) {
        sensors.modis = { active: new Set([...occupied.terra, ...occupied.aqua]).size, detections: detections.terra + detections.aqua };
      }
      return { month, sensors };
    }));
    counts.push(...batch);
  }
  return calibrateArea(counts, source);
}
