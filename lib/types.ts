import type { Polygon, MultiPolygon } from 'geojson';

export const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const platformLabels: Record<string, string> = {
  snpp: 'VIIRS Suomi‑NPP', noaa20: 'VIIRS NOAA‑20', noaa21: 'VIIRS NOAA‑21',
  modis: 'MODIS Terra + Aqua', terra: 'MODIS Terra', aqua: 'MODIS Aqua',
};

export interface Region {
  id: string;
  name: string;
  location: string;
  bounds: [number, number, number, number];
  center: [number, number];
  geometry: Polygon | MultiPolygon;
  archiveStart?: string;
  archiveEnd?: string;
  source?: DataSource;
}

export interface DataSource { label: string; url: string; license?: string }
export type Coordinate = [number, number];

export interface SensorCount { active: number; detections: number }
export interface Month {
  month: string;
  activity: number | null;
  source: string | null;
  status: 'observed' | 'calibrated' | 'incomplete' | 'unavailable';
  factor: number | null;
  sensors: Record<string, SensorCount>;
}

export interface Comparison {
  median: number;
  percentile: number;
  change: number | null;
  years: number;
}

export interface CalendarMonth extends Month { comparison: Comparison | null }
export interface Calibration {
  pooled: number;
  byMonth: Record<string, number>;
  trainingMonths: number;
  rawMae: number;
  adjustedMae: number;
  errorP90: number;
  accepted: boolean;
  folds: { year: number; months: number; rawMae: number; adjustedMae: number }[];
  predictions: { month: string; reference: number; unadjusted: number; predicted: number }[];
}

export interface Hotspot {
  lat: number;
  lon: number;
  day: string;
  time: string;
  platform: string;
  daynight: string;
  confidence: string;
  version: string;
  frp: number | null;
}

export interface HotspotResult {
  points: Hotspot[];
  total: number;
  platforms: { platform: string; detections: number; cellDays: number | null; archiveDays: number | null }[];
}

export interface AreaTimeline {
  months: CalendarMonth[];
  models: Record<string, { rawMae: number; adjustedMae: number; trainingMonths: number; accepted: boolean }>;
  source: DataSource;
}

export interface RegionSeries {
  months: Month[];
  models: Record<string, Calibration>;
  recent: Record<string, Record<string, SensorCount>>;
  recentMonth?: RegionSeries['recent'];
  hotspots: Hotspot[];
  daily: Record<string, Record<string, number>>;
}

export interface Dataset {
  recentUpdatedAt?: string;
  schemaVersion: number;
  methodVersion: string;
  generatedAt: string;
  archiveStart: string;
  archiveEnd: string;
  source: DataSource;
  regions: Region[];
  series: Record<string, RegionSeries>;
}

export interface RecentWindow {
  first: string; last: string; activity: number; sensor: string; comparison: Comparison | null;
  daily: { date: string; cumulative: number; historicalMedian: number | null }[];
}

export interface DashboardData {
  recentUpdatedAt?: string;
  region: Region;
  source: DataSource;
  months: CalendarMonth[];
  seasons: (number | null)[];
  peakMonth: number | null;
  busiestYear: { year: number; activity: number } | null;
  baselineYears: number[];
  recent: RecentWindow | null;
  monthToDate: RecentWindow | null;
  hotspotWindow: { first: string; last: string } | null;
  models: Record<string, Calibration>;
}
