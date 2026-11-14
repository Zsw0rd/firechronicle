import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { containsPoint } from './polygon';
import type { Coordinate, Hotspot } from './types';

const directory = join(process.cwd(), 'data', 'hotspot-archive');
const unzip = promisify(gunzip);
const platforms = ['terra', 'aqua', 'snpp', 'noaa20'];
const stride = 21;
export const mapPointLimit = 2000;

interface ArchiveMonth { coverageDays: Record<string, number>; points: number }
type ArchiveIndex = Record<string, Record<string, ArchiveMonth>>;

let index: Promise<ArchiveIndex> | undefined;
export function loadHotspotIndex() {
  index ??= readFile(join(directory, 'index.json'), 'utf8').then((body) => JSON.parse(body).regions as ArchiveIndex)
    .catch((error: NodeJS.ErrnoException) => {
      index = undefined;
      if (error.code === 'ENOENT') return {};
      throw error;
    });
  return index;
}

export async function loadHotspotMonth(region: string, month: string, metadata: ArchiveMonth) {
  if (!metadata.points) return Buffer.alloc(0);
  const data = await unzip(await readFile(join(directory, region, `${month}.bin.gz`)));
  if (data.length !== metadata.points * stride) throw new Error('Unexpected hotspot archive record count');
  return data;
}

export function* filterArchive(data: Buffer, month: string, platform: string | null, daynight: string | null, day: string | null, polygon: Coordinate[] | null) {
  const platformIndex = platform ? platforms.indexOf(platform) : null;
  if (platformIndex === -1) return;
  const date = day ? Number(day.slice(-2)) : null;
  if (day && !day.startsWith(`${month}-`)) return;
  const bounds = polygon && [Math.min(...polygon.map(([x]) => x)), Math.min(...polygon.map(([, y]) => y)),
    Math.max(...polygon.map(([x]) => x)), Math.max(...polygon.map(([, y]) => y))];
  for (let offset = 0; offset < data.length; offset += stride) {
    const flags = data.readUInt8(offset + 16);
    const sensor = data.readUInt8(offset + 15);
    const dayOfMonth = data.readUInt8(offset + 12);
    const light = flags & 1 ? 'D' : 'N';
    if ((platformIndex !== null && platformIndex !== sensor) || (daynight && daynight !== light) || (date !== null && date !== dayOfMonth)) continue;
    const lat = data.readFloatLE(offset);
    const lon = data.readFloatLE(offset + 4);
    if (polygon && bounds && (lon < bounds[0] || lat < bounds[1] || lon > bounds[2] || lat > bounds[3] || !containsPoint(polygon, lon, lat))) continue;
    const frp = data.readFloatLE(offset + 17);
    const point: Hotspot = { lat, lon, day: `${month}-${String(dayOfMonth).padStart(2, '0')}`,
      time: String(data.readUInt16LE(offset + 13)).padStart(4, '0'), platform: platforms[sensor], daynight: light,
      confidence: flags & 2 ? 'high' : 'nominal', version: 'Standard processing', frp: frp >= 0 ? frp : null };
    yield { point, cell: `${dayOfMonth}/${data.readInt16LE(offset + 8)}/${data.readInt16LE(offset + 10)}` };
  }
}

export function summarizeHotspots(records: Iterable<{ point: Hotspot; cell?: string }>, coverageDays?: Record<string, number>) {
  const points: Hotspot[] = [];
  const counts: Record<string, { detections: number; cells: Set<string> }> = Object.fromEntries(Object.keys(coverageDays ?? {}).map((p) => [p, { detections: 0, cells: new Set() }]));
  let total = 0;
  let seed = 0x912f32c1;
  for (const { point, cell } of records) {
    const entry = counts[point.platform] ??= { detections: 0, cells: new Set() };
    entry.detections++;
    if (cell) entry.cells.add(cell);
    total++;
    if (points.length < mapPointLimit) points.push(point);
    else {
      // Seeded reservoir sampling keeps repeated requests for the same filtered view stable.
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const slot = Math.floor((seed / 2 ** 32) * total);
      if (slot < mapPointLimit) points[slot] = point;
    }
  }
  return { points, total, platforms: Object.entries(counts).map(([platform, entry]) => ({ platform,
    detections: entry.detections, cellDays: coverageDays ? entry.cells.size : null, archiveDays: coverageDays?.[platform] ?? null })) };
}
