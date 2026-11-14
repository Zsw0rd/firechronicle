import { intersectsRegion, readPolygon } from './polygon';
import { platformLabels, type Coordinate, type Region } from './types';

export interface SavedView {
  region: string;
  from: number;
  to: number;
  month: string;
  platform: string;
  daynight: string;
  vertices: Coordinate[];
}

export function readView(query: Record<string, string | string[] | undefined>, regions: Region[], start: string, end: string, archive: Record<string, string[]>): SavedView {
  const region = regions.find((item) => item.id === query.region) ?? regions[0];
  const first = Number((region.archiveStart ?? start).slice(0, 4));
  const last = Number((region.archiveEnd ?? end).slice(0, 4));
  const year = (value: string | string[] | undefined, fallback: number) => {
    const number = typeof value === 'string' && /^\d{4}$/.test(value) ? Number(value) : fallback;
    return number >= first && number <= last ? number : fallback;
  };
  const to = year(query.to, last);
  const from = year(query.from, first);
  const month = typeof query.month === 'string' && archive[region.id]?.includes(query.month) ? query.month : '';
  const allowed = ['terra', 'aqua', 'snpp', 'noaa20', ...(month ? [] : ['noaa21'])];
  const platform = typeof query.platform === 'string' && Object.hasOwn(platformLabels, query.platform) && allowed.includes(query.platform) ? query.platform : '';
  const vertices = typeof query.polygon === 'string' ? readPolygon(query.polygon) : null;
  return { region: region.id, from: Math.min(from, to), to, month, platform,
    daynight: query.daynight === 'D' || query.daynight === 'N' ? query.daynight : '',
    vertices: vertices && intersectsRegion(vertices, region.geometry) ? vertices : [] };
}
