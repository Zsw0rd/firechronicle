'use client';

import { useEffect, useRef, useState } from 'react';
import { Activity, ArrowDownToLine, ArrowUpRight, CalendarDays, ChevronDown, ChevronRight, CircleHelp, Crosshair, Database, Flame,
  Globe2, Layers3, LayoutDashboard, Link2, MapPin, Radio, Satellite, TrendingUp } from 'lucide-react';
import { months, platformLabels, type AreaTimeline, type CalendarMonth, type Coordinate, type DashboardData, type DataSource, type Hotspot, type HotspotResult, type Region } from '@/lib/types';
import { readPolygon } from '@/lib/polygon';
import type { SavedView } from '@/lib/view';
import DrawnAreaTimeline from './area-timeline';
import CriticalPeriods from './critical-periods';
import { GuidedCases, Watchlist, TransitionValidation } from './challenge-upgrades';
import Chart from './chart';
import StudyMap from './map';

const format = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const emptyPoints: Hotspot[] = [];
const dateLabel = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const heat = ['#f8f1e8', '#f8e2c6', '#f5cd9e', '#f0b375', '#e78f56', '#c45f38', '#943a27'];
const divergence = ['#176c67', '#57a294', '#a3d4c2', '#e9eeeb', '#f6d0aa', '#e58a61', '#9a4029'];
const axis = { axisLabel: { color: '#637177', fontSize: 11 }, axisLine: { lineStyle: { color: '#d9e4e1' } }, axisTick: { show: false } };
const chartGrid = { top: 26, right: 20, bottom: 30, left: 64 };
const vertical = { ...axis, type: 'value', splitLine: { lineStyle: { color: '#e8eeec' } }, min: 0 };
const horizontal = { ...axis, type: 'category', data: months };
const tooltip = { trigger: 'axis', backgroundColor: '#ffffff', borderColor: '#dce7e1', textStyle: { color: '#17272b' },
  valueFormatter: (value: number | null) => typeof value === 'number' ? format.format(value) : 'Unavailable' };

function dateText(day: string) { return dateLabel.format(new Date(`${day}T00:00:00Z`)); }
function monthText(month: string) { return `${months[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`; }
function signed(value: number) { const rounded = Math.round(value); return `${rounded > 0 ? '+' : ''}${format.format(rounded === 0 ? 0 : rounded)}%`; }
function percentileText(value: number) { return `Percentile ${format.format(value)}`; }

function colorIndex(row: CalendarMonth, mode: 'activity' | 'anomaly', ceiling: number) {
  if (mode === 'activity') return row.activity === null ? null : Math.min(6, Math.floor(Math.sqrt(row.activity / ceiling) * 7));
  const change = row.comparison?.change;
  if (change == null) return null;
  return Math.max(0, Math.min(6, 3 + Math.round(change / 25)));
}

function Calendar({ data, active, onSelect, onMap }: { data: DashboardData; active: CalendarMonth | undefined; onSelect: (key: string) => void; onMap?: () => void }) {
  const [mode, setMode] = useState<'activity' | 'raw' | 'anomaly'>('activity');
  const [sensor, setSensor] = useState('modis');
  const sensors = [...new Set(data.months.flatMap((row) => Object.keys(row.sensors)))];
  const rawSensor = sensors.includes(sensor) ? sensor : sensors[0];
  const valueOf = (row: CalendarMonth) => mode === 'raw' ? row.sensors[rawSensor]?.active ?? null : mode === 'anomaly' ? row.comparison?.change ?? null : row.activity;
  const years = [...new Set(data.months.map((row) => row.month.slice(0, 4)))].reverse();
  const ceiling = Math.max(1, ...data.months.map((row) => Math.max(row.activity ?? 0, ...Object.values(row.sensors).map((s) => s.active))));
  const lookup = new Map(data.months.map((row) => [row.month, row]));
  const colors = mode === 'anomaly' ? divergence : heat;
  const shadeFor = (row: CalendarMonth) => mode === 'raw' ? colorIndex({ ...row, activity: valueOf(row) }, 'activity', ceiling) : colorIndex(row, mode, ceiling);
  const measure = mode === 'raw' ? `${platformLabels[rawSensor] ?? 'Sensor'} · unadjusted active grid-cell days` : mode === 'activity' ? 'VIIRS-equivalent active grid-cell days' : 'Percent change from same-month median';

  function savePng() {
    const image = document.createElement('canvas');
    image.width = 1060;
    image.height = 250 + years.length * 48;
    const ctx = image.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, image.width, image.height);
    ctx.fillStyle = '#18282c';
    ctx.font = 'bold 29px sans-serif';
    ctx.fillText(`${data.region.name} · Burning calendar`, 32, 48);
    ctx.fillStyle = '#4f6165';
    ctx.font = '16px sans-serif';
    ctx.fillText(measure, 32, 80);
    months.forEach((month, index) => ctx.fillText(month, 102 + index * 77, 124));
    years.forEach((year, j) => {
      const y = j * 48 + 142;
      ctx.fillStyle = '#344449';
      ctx.fillText(year, 32, y + 24);
      months.forEach((_, i) => {
        const row = lookup.get(`${year}-${String(i + 1).padStart(2, '0')}`);
        const index = row ? shadeFor(row) : null;
        const x = 90 + i * 77;
        ctx.fillStyle = index === null ? '#eff1ef' : colors[index];
        ctx.fillRect(x, y, 70, 38);
        const value = row ? valueOf(row) : null;
        ctx.fillStyle = index !== null && (mode !== 'anomaly' ? index >= 5 : index === 0 || index === 6) ? '#ffffff' : '#222f32';
        ctx.font = '13px monospace';
        const mark = mode !== 'raw' && row?.status === 'calibrated' ? '*' : '';
        ctx.fillText(value == null ? '–' : `${mode === 'anomaly' ? signed(value) : format.format(value)}${mark}`, x + 8, y + 24);
      });
    });
    ctx.fillStyle = '#4f6165';
    ctx.font = '14px sans-serif';
    ctx.fillText(`${data.source.label} · * Calibrated · Dashes indicate unavailable values`, 32, image.height - 58);
    ctx.fillText(`Suomi-NPP baseline years: ${data.baselineYears[0] ?? '—'}–${data.baselineYears.at(-1) ?? '—'} · UTC calendar months`, 32, image.height - 32);
    const link = document.createElement('a');
    link.download = `firechronicle-${data.region.id}-${mode}.png`;
    link.href = image.toDataURL('image/png');
    link.click();
  }

  return <section className="panel calendar-panel" id="calendar">
    <div className="panel-heading">
      <div><h2><CalendarDays /> Burning calendar</h2><p>{measure}</p></div>
      <div className="actions">
        <div className="segmented" aria-label="Calendar mode">
          <button type="button" aria-pressed={mode === 'activity'} onClick={() => setMode('activity')}>Harmonized</button>
          <button type="button" disabled={!rawSensor} aria-pressed={mode === 'raw'} onClick={() => setMode('raw')}>Raw</button>
          <button type="button" aria-pressed={mode === 'anomaly'} onClick={() => setMode('anomaly')}>Anomaly</button>
        </div>
        {mode === 'raw' && <select aria-label="Raw calendar sensor" value={rawSensor ?? ''} onChange={(event) => setSensor(event.target.value)}>{sensors.map((id) => <option key={id} value={id}>{platformLabels[id]}</option>)}</select>}
        <button type="button" className="icon-button" onClick={savePng} title="Download calendar PNG" aria-label="Download calendar PNG"><ArrowDownToLine size={16} /></button>
      </div>
    </div>
    {years.length ? <div className="calendar-scroll"><table className="heatmap">
      <thead><tr><th scope="col">Year</th>{months.map((month) => <th key={month} scope="col">{month}</th>)}</tr></thead>
      <tbody>{years.map((year) => <tr key={year}><th scope="row">{year}</th>{months.map((month, index) => {
        const key = `${year}-${String(index + 1).padStart(2, '0')}`;
        const row = lookup.get(key);
        const shade = row ? shadeFor(row) : null;
        const value = row ? valueOf(row) : null;
        const label = value == null ? 'Unavailable' : mode === 'anomaly' ? signed(value) : format.format(value);
        const calibrated = mode !== 'raw' && row?.status === 'calibrated';
        return <td key={key}><button type="button" data-month={key} className={shade === null ? 'missing' : ''} style={shade === null ? undefined : { background: colors[shade], color: (mode !== 'anomaly' ? shade >= 5 : shade === 0 || shade === 6) ? '#fff' : '#222f32' }}
          aria-label={`${month} ${year}, ${label}${calibrated ? ', calibrated estimate' : ''}`} aria-pressed={active?.month === key} disabled={!row} onClick={() => onSelect(key)}>{value == null ? '–' : label}{value != null && calibrated && <sup>*</sup>}</button></td>;
      })}</tr>)}</tbody>
    </table></div> : <p className="empty">No archived months in this range.</p>}
    <div className="calendar-caption">
      <div className="heat-legend"><span>{mode === 'anomaly' ? 'Below median' : 'Lower'}</span><div>{colors.map((color) => <i key={color} style={{ background: color }} />)}</div><span>{mode === 'anomaly' ? 'Above median' : 'Higher'}</span></div>
      <span>{mode !== 'raw' && data.months.some((row) => row.status === 'calibrated') && <span>* Calibrated</span>} <i className="missing-key" /> Unavailable</span>
    </div>
    {mode !== 'raw' && <details className="transition-validation"><summary>Calendar source changes</summary><ul>{data.months.filter((row, index) => row.source && row.source !== data.months[index - 1]?.source).map((row) =>
      <li key={row.month}>{monthText(row.month)} · {platformLabels[row.source!]} · {row.status}</li>)}</ul></details>}
    {active && <div className="month-detail" aria-live="polite">
      <div><strong>{monthText(active.month)}</strong><span>{active.source ? platformLabels[active.source] : 'Archive unavailable'}</span></div>
      <div><strong>{active.activity === null ? '—' : format.format(active.activity)}</strong><span>{active.status === 'calibrated' ? 'Calibrated activity' : 'Active grid-cell days'}</span></div>
      <div><strong>{active.comparison ? format.format(active.comparison.median) : '—'}</strong><span>Same-month median</span></div>
      <div><strong>{active.comparison?.change == null ? '—' : signed(active.comparison.change)}</strong><span>{active.comparison ? `${percentileText(active.comparison.percentile)} · ${active.comparison.years} comparison years` : 'Comparison unavailable'}</span></div>
      {Object.keys(active.sensors).length > 0 && <div className="sensor-counts">
        {Object.keys(active.sensors).filter((id) => !['terra', 'aqua'].includes(id) || !active.sensors.modis).map((id) =>
          <span key={id}>{platformLabels[id]} · {format.format(active.sensors[id].active)} unadjusted cell-days · {format.format(active.sensors[id].detections)} detections</span>)}
      </div>}
      <p className="month-provenance">{active.source ? `Complete monthly archive · ${active.status === 'calibrated' ? `calibrated estimate, factor ×${active.factor?.toFixed(2)}` : 'observed reference'}` : 'No eligible complete month'} · <a href={data.source.url}>Archive source</a></p>
      {onMap && <button type="button" className="text-action" onClick={onMap}><Globe2 size={14} /> View this month on map <ArrowUpRight size={13} /></button>}
    </div>}
  </section>;
}

function History({ data }: { data: DashboardData }) {
  const years = [...new Set(data.months.map((row) => row.month.slice(0, 4)))];
  const [left, setLeft] = useState('');
  const [right, setRight] = useState('');
  const first = years.includes(left) ? left : years[0];
  const complete = years.filter((year) => data.months.filter((row) => row.month.startsWith(year) && row.activity !== null).length === 12);
  const second = years.includes(right) ? right : complete.at(-1) ?? years.at(-1);
  const lines = [...new Set([first, second])].filter(Boolean).map((year, index) => ({
    name: year, type: 'line', showSymbol: false, connectNulls: false,
    data: months.map((_, month) => data.months.find((row) => row.month === `${year}-${String(month + 1).padStart(2, '0')}`)?.activity ?? null),
    itemStyle: { color: ['#b95a30', '#237e72'][index] }, lineStyle: { width: 2.5 },
  }));
  return <div className="chart-grid" id="trends">
    <section className="panel chart-panel"><div className="panel-heading"><div><h2><TrendingUp /> Compare years</h2><p>Monthly activity for two years</p></div><div className="actions year-select">
      <select aria-label="First comparison year" value={first ?? ''} onChange={(e) => setLeft(e.target.value)}>{years.map((year) => <option key={year}>{year}</option>)}</select>
      <select aria-label="Second comparison year" value={second ?? ''} onChange={(e) => setRight(e.target.value)}>{years.map((year) => <option key={year}>{year}</option>)}</select>
    </div></div>
      {lines.length ? <Chart label="Monthly active grid-cell days by year" option={{ animation: false,
        grid: { ...chartGrid, top: 42 }, xAxis: horizontal, yAxis: vertical, tooltip,
        legend: { top: 4, textStyle: { color: '#516165' } }, series: lines }} /> : <p className="empty">No activity in the selected years.</p>}
    </section>
    <section className="panel chart-panel"><div className="panel-heading"><div><h2><Activity /> Seasonal pattern</h2><p>Median monthly activity · {data.baselineYears.join(', ')}</p></div></div>
      <Chart label="Historical median active grid-cell days by calendar month" option={{ animation: false,
        grid: chartGrid, xAxis: horizontal, yAxis: vertical, tooltip,
        series: [{ type: 'bar', data: data.seasons.map((value, index) => ({ value,
          itemStyle: { color: index === data.peakMonth ? '#bd613a' : '#6ca79e', borderRadius: [3, 3, 0, 0] } })), barMaxWidth: 27 }] }} />
    </section>
  </div>;
}

function Harmonization({ data }: { data: DashboardData }) {
  const [requested, setRequested] = useState('modis');
  const [adjusted, setAdjusted] = useState(false);
  const sensor = data.models[requested] ? requested : Object.keys(data.models)[0];
  const evidence = data.models[sensor];
  const same = evidence?.predictions ?? [];
  const options = [['reference', 'Suomi‑NPP observed', '#237e72'], adjusted ? ['predicted', 'Withheld-year estimate', '#bc5831'] as const : ['unadjusted', platformLabels[sensor], '#7e8897'] as const] as const;
  const max = Math.ceil(Math.max(1, ...same.flatMap((p) => [p.reference, p.unadjusted, p.predicted])));
  return <section className="panel explorer" id="harmonization"><div className="panel-heading"><div><h2><Layers3 /> Sensor harmonization</h2><p>Each year was predicted using factors trained on the other years.</p></div>
    <div className="actions"><select aria-label="Calibration sensor" value={sensor ?? ''} onChange={(e) => setRequested(e.target.value)}>
      {Object.keys(data.models).map((key) => <option key={key} value={key}>{platformLabels[key]}</option>)}
    </select>{evidence && <a className="icon-button" aria-label="Download calibration CSV" title="Download calibration CSV" href={`/api/export?region=${data.region.id}&kind=validation&platform=${sensor}`}><ArrowDownToLine size={16} /></a>}</div></div>
    {evidence ? <><div className="validation">
      <div><span>MAE before calibration</span><strong>{format.format(evidence.rawMae)}</strong></div>
      <div><span>MAE after calibration</span><strong>{format.format(evidence.adjustedMae)}</strong></div>
      <div><span>Change in error</span><strong className={evidence.accepted ? 'positive' : 'accent'}>{evidence.rawMae ? signed((evidence.adjustedMae / evidence.rawMae - 1) * 100) : '—'}</strong></div>
      <div><span>Withheld evaluation</span><strong>{evidence.folds.length} years</strong></div>
    </div>
      <div className="comparison-controls"><div className="segmented" aria-label="Comparison mode"><button type="button" aria-pressed={!adjusted} onClick={() => setAdjusted(false)}>Before calibration</button><button type="button" aria-pressed={adjusted} onClick={() => setAdjusted(true)}>After calibration</button></div></div>
      <Chart label="Observed and withheld-year estimated active grid-cell days for each month" option={{ animation: false,
        grid: { ...chartGrid, top: 54 }, xAxis: { ...axis, type: 'category', data: same.map((point) => point.month) }, yAxis: { ...vertical, max }, tooltip,
        legend: { top: 8, textStyle: { color: '#516165' } }, series: options.map(([field, label, color]) => ({
          name: label, type: 'line', showSymbol: false, itemStyle: { color }, data: same.map((point) => point[field]),
        })) }} />
      <p className="calibration-note">90% of held-out monthly estimates were within {format.format(evidence.errorP90)} active grid-cell days of Suomi‑NPP. {evidence.accepted ? 'This sensor is eligible for the harmonized series.' : 'This adjustment had higher or equal error, so its estimates are unavailable in the harmonized series.'}</p>
    </> : <p className="empty">At least three overlapping years are needed to validate a calibration.</p>}
    <TransitionValidation region={data.region.id} />
  </section>;
}

function RecentComparison({ recent, monthToDate }: { recent: NonNullable<DashboardData['recent']>; monthToDate: DashboardData['monthToDate'] }) {
  const [showMonth, setShowMonth] = useState(true);
  const window = (showMonth && monthToDate) || recent;
  return <section className="panel explorer"><div className="panel-heading"><div>
    <h2><Radio /> Recent vs. historical</h2>
    <p>{window === monthToDate ? 'Month to date' : 'Rolling window'} · {dateText(window.first)} – {dateText(window.last)} UTC</p>
  </div>{monthToDate && <div className="segmented" aria-label="Recent comparison period"><button type="button" aria-pressed={showMonth} onClick={() => setShowMonth(true)}>Month to date</button>
    <button type="button" aria-pressed={!showMonth} onClick={() => setShowMonth(false)}>Rolling window</button></div>}</div>
    {!monthToDate && <p className="recent-coverage-note">Month-to-date comparison needs complete feed coverage from the first day. The chart compares the available window with the same dates in prior years.</p>}
    <Chart label="Recent cumulative active grid-cell days and the historical median for the same dates" option={{ animation: false,
      grid: { ...chartGrid, top: 48 }, xAxis: { ...axis, type: 'category', data: window.daily.map((row) => monthText(row.date.slice(0, 7)).split(' ')[0] + ` ${Number(row.date.slice(-2))}`) },
      yAxis: vertical, tooltip, legend: { top: 5, textStyle: { color: '#516165' } }, series: [
        { name: `${platformLabels[window.sensor]} · provisional`, type: 'line', data: window.daily.map((row) => row.cumulative), itemStyle: { color: '#b95a30' } },
        ...(window.comparison ? [{ name: 'Same-date historical median', type: 'line', data: window.daily.map((row) => row.historicalMedian), itemStyle: { color: '#237e72' }, lineStyle: { type: 'dashed' } }] : []),
      ] }} />
  </section>;
}

export default function Dashboard({ regions, start, end, source, archive, initial }: {
  regions: Region[]; start: string; end: string; source: DataSource; archive: Record<string, string[]>; initial: SavedView;
}) {
  const [regionId, setRegion] = useState(initial.region);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const [pointError, setPointError] = useState('');
  const [mapResult, setMapResult] = useState<{ query: string; data: HotspotResult } | null>(null);
  const [selectedMonth, setMonth] = useState(initial.month);
  const [platform, setPlatform] = useState(initial.platform);
  const [daylight, setDaylight] = useState(initial.daynight);
  const [day, setDay] = useState('');
  const [availableDays, setAvailableDays] = useState<string[]>([]);
  const [methodOpen, setMethodOpen] = useState(false);
  const [loaded, setLoaded] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [vertices, setVertices] = useState<Coordinate[]>(initial.vertices);
  const [imagery, setImagery] = useState(true);
  const [mapMode, setMapMode] = useState<'recent' | 'archive'>(initial.month ? 'archive' : 'recent');
  const [archiveMonth, setArchiveMonth] = useState(initial.month);
  const [areaRequest, setAreaRequest] = useState('');
  const [areaAttempt, setAreaAttempt] = useState(0);
  const [areaResult, setAreaResult] = useState<{ query: string; timeline?: AreaTimeline; error?: string } | null>(null);
  const [shareFeedback, setShareFeedback] = useState('');
  const reachedInitialLink = useRef(false);
  const region = regions.find((item) => item.id === regionId)!;
  const first = region.archiveStart ?? start;
  const last = region.archiveEnd ?? end;
  const currentSource = region.source ?? source;
  const firstYear = Number(first.slice(0, 4));
  const years = Array.from({ length: Number(last.slice(0, 4)) - firstYear + 1 }, (_, index) => firstYear + index);
  const params = new URLSearchParams({ region: regionId, from: String(from), to: String(to) }).toString();
  const active = data?.months.find((row) => row.month === selectedMonth) ?? data?.months.findLast((row) => row.activity !== null);
  const archiveMonths = archive[regionId] ?? [];
  const archiveDate = mapMode === 'archive' && (archiveMonths.includes(archiveMonth) ? archiveMonth : archiveMonths.at(-1));
  const polygon = vertices.map(String).join(';');
  const validPolygon = !!readPolygon(polygon);
  const areaQuery = !drawing && validPolygon && archiveMonths.length ? new URLSearchParams({ region: regionId, polygon }).toString() : '';
  const pendingArea = areaRequest && areaRequest === areaQuery ? areaRequest : '';
  const activeArea = pendingArea && areaResult?.query === pendingArea ? areaResult : null;
  const hotspotFilters = new URLSearchParams({ region: regionId, platform, daynight: daylight, day });
  if (archiveDate) hotspotFilters.set('month', archiveDate);
  if (!drawing && validPolygon) hotspotFilters.set('polygon', polygon);
  const mapParams = hotspotFilters.toString();
  const visibleMap = mapResult?.query === mapParams ? mapResult.data : null;
  const points = visibleMap?.points ?? emptyPoints;

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/calendar?${params}`, { signal: controller.signal }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Unable to load regional activity.');
      setData(body);
      setError('');
      setLoaded(params);
    }).catch((err: Error) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => controller.abort();
  }, [params]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/hotspots?region=${encodeURIComponent(regionId)}`, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error('Hotspot dates are unavailable.');
      const { points }: { points: Hotspot[] } = await response.json();
      setAvailableDays([...new Set(points.map((point) => point.day))]);
    }).catch((err: Error) => { if (err.name !== 'AbortError') setAvailableDays([]); });
    return () => controller.abort();
  }, [regionId]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/hotspots?${mapParams}`, { signal: controller.signal }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Unable to load hotspots.');
      setMapResult({ query: mapParams, data: body });
      setPointError('');
    }).catch((err: Error) => { if (err.name !== 'AbortError') { setMapResult(null); setPointError(err.message); } });
    return () => controller.abort();
  }, [mapParams]);

  useEffect(() => {
    if (!pendingArea) return;
    const controller = new AbortController();
    fetch(`/api/area?${pendingArea}`, { signal: controller.signal }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'The area timeline is unavailable.');
      setAreaResult({ query: pendingArea, timeline: body });
    }).catch((err: Error) => { if (err.name !== 'AbortError') setAreaResult({ query: pendingArea, error: err.message }); });
    return () => controller.abort();
  }, [pendingArea, areaAttempt]);

  function viewLink() {
    const share = new URL(window.location.href);
    const view = new URLSearchParams({ region: regionId, from: String(from), to: String(to) });
    if (archiveDate) view.set('month', archiveDate);
    if (platform) view.set('platform', platform);
    if (daylight) view.set('daynight', daylight);
    if (!drawing && validPolygon) view.set('polygon', polygon);
    share.search = view.toString();
    share.hash = archiveDate || (!drawing && validPolygon) ? '#hotspot-map' : '';
    return share;
  }

  async function shareView() {
    const share = viewLink();
    window.history.replaceState(null, '', share);
    try {
      await navigator.clipboard.writeText(share.href);
      setShareFeedback('Link copied');
    } catch {
      setShareFeedback('Copy the link from your address bar');
    }
  }

  function select(id: string) {
    if (id === regionId) return;
    setRegion(id);
    const next = regions.find((item) => item.id === id)!;
    setFrom(Number((next.archiveStart ?? start).slice(0, 4)));
    setTo(Number((next.archiveEnd ?? end).slice(0, 4)));
    setDrawing(false);
    setVertices([]);
    setAreaRequest('');
    setShareFeedback('');
    setDay('');
    setMonth('');
    setPlatform('');
    setArchiveMonth('');
    setMapMode('recent');
    setAvailableDays([]);
  }

  const current = loaded === params ? data : null;
  useEffect(() => {
    if (!current || reachedInitialLink.current) return;
    reachedInitialLink.current = true;
    const anchor = window.location.hash.slice(1);
    if (anchor) document.getElementById(anchor)?.scrollIntoView();
  }, [current]);
  const recent = current?.recent;
  const change = recent?.comparison?.change;
  const latest = current?.hotspotWindow;
  const mapSatellites = archiveDate ? ['terra', 'aqua', 'snpp', 'noaa20'] : ['terra', 'aqua', 'snpp', 'noaa20', 'noaa21'];
  const rail = [['#top', 'Overview', LayoutDashboard], ['#hotspot-map', 'Hotspot explorer', Globe2], ['#calendar', 'Burning calendar', CalendarDays],
    ['#critical-periods', 'Critical periods', Activity],
    ['#trends', 'Trends & seasonality', TrendingUp], ['#harmonization', 'Sensor calibration', Layers3]] as const;
  const [navigation, setNavigation] = useState('#top');

  function changeMapMode(mode: 'recent' | 'archive', month?: string) {
    setMapMode(mode);
    setDay('');
    setPlatform('');
    if (month) setArchiveMonth(month);
  }

  return <div className="workspace" id="top">
    <aside className="sidebar">
      <a className="brand" href="#top" onClick={() => setNavigation('#top')} aria-label="FireChronicle home"><span className="brand-icon"><Flame size={21} /></span><span>FireChronicle<small>Fire activity atlas</small></span></a>
      <nav aria-label="Dashboard sections">{rail.map(([href, label, Icon]) => <a href={href} key={href} title={label} aria-current={navigation === href ? 'location' : undefined}
        onClick={() => setNavigation(href)}><Icon size={17} /><span>{label}</span></a>)}</nav>
      <div className="sidebar-footer"><button type="button" className="method-button" aria-label="Methodology" onClick={() => setMethodOpen(true)}><CircleHelp size={17} /> <span>Methodology</span></button>
        <div className="sidebar-source"><Satellite size={15} /><div>NASA FIRMS<span>MODIS + VIIRS</span></div></div></div>
    </aside>
    <div className="workspace-body">
      <header className="topbar"><div className="top-inner"><span className="breadcrumb"><Globe2 size={16} /> Study areas <ChevronRight size={13} /> <strong>{region.name}</strong></span>
        <div className="top-actions"><span className="share-feedback" role="status">{shareFeedback}</span>
          <button className="icon-button" type="button" aria-label="Copy view link" title="Copy view link" onClick={shareView}><Link2 size={17} /></button>
          <button className="icon-button mobile-method" type="button" aria-label="Methodology" onClick={() => setMethodOpen(true)}><CircleHelp size={17} /></button>
          <a className="primary-button" href={`/api/export?${params}`}><ArrowDownToLine size={16} /> Export activity</a></div>
      </div></header>
      <main className="dashboard">
      <div className="intro"><div><h1>Regional fire activity</h1><p>Explore satellite-detected fire activity, historical patterns, and sensor coverage.</p></div></div>
      <GuidedCases region={regionId} />
      <div className="filters" aria-label="Dashboard filters">
        <label className="region-filter"><span><MapPin size={14} /> Study area</span><div><select aria-label="Study area" value={regionId} onChange={(e) => select(e.target.value)}>{regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select><ChevronDown size={15} /></div></label>
        <label><span>From year</span><div><select value={from} onChange={(e) => { setFrom(Number(e.target.value)); setMonth(''); }}>{years.filter((year) => year <= to).map((year) => <option key={year}>{year}</option>)}</select><ChevronDown size={15} /></div></label>
        <label><span>To year</span><div><select value={to} onChange={(e) => { setTo(Number(e.target.value)); setMonth(''); }}>{years.filter((year) => year >= from).map((year) => <option key={year}>{year}</option>)}</select><ChevronDown size={15} /></div></label>
        <div className="coverage" title={`${dateText(first)} – ${dateText(last)}`}><Database size={15} /><span>Historical archive <strong>{monthText(first.slice(0, 7))} – {monthText(last.slice(0, 7))}</strong></span></div>
      </div>

      <div className="metric-grid" aria-label="Regional indicators">
        <div className="metric"><span><Activity size={15} /> Recent activity</span><strong>{recent ? format.format(recent.activity) : '—'}</strong><small>{recent ? 'VIIRS-equivalent grid-cell days' : 'Comparable window unavailable'}</small></div>
        <div className="metric"><span><TrendingUp size={15} /> Relative activity</span><strong className={change != null && change < 0 ? 'positive' : 'accent'}>{change == null ? '—' : signed(change)}</strong><small>vs. historical median for the same dates</small></div>
        <div className="metric"><span><CalendarDays size={15} /> Peak month</span><strong>{current?.peakMonth == null ? '—' : months[current.peakMonth]}</strong><small>Highest historical monthly median</small></div>
        <div className="metric"><span><Radio size={15} /> Busiest year</span><strong>{current?.busiestYear?.year ?? '—'}</strong><small>Among complete years in this range</small></div>
      </div>

      <Watchlist name={`${region.name} · ${archiveDate ? monthText(archiveDate) : 'Recent'}${!drawing && validPolygon ? ' · Drawn area' : ''}`} buildLink={viewLink} />
      <div className="overview-grid">
        <section className="panel map-panel" id="hotspot-map"><div className="panel-heading"><div><h2>Hotspot explorer</h2>
          <p>{archiveDate ? `${monthText(archiveDate)} · Standard processing` : latest ? `${dateText(latest.first)} – ${dateText(latest.last)} · Provisional` : 'NASA FIRMS provisional observations'}</p>
          {!archiveDate && current?.recentUpdatedAt && <p><time dateTime={current.recentUpdatedAt}>Feed refreshed {current.recentUpdatedAt.slice(0, 10)} at {current.recentUpdatedAt.slice(11, 16)} UTC</time></p>}</div>
          <div className="actions"><button className="icon-button" type="button" aria-label="Satellite imagery" aria-pressed={imagery} title="Toggle satellite imagery" onClick={() => setImagery(!imagery)}><Layers3 size={16} /></button>
            <a className="icon-button" aria-label="Download hotspot CSV" title="Download hotspot CSV" href={`/api/export?${mapParams}&kind=hotspots`}><ArrowDownToLine size={16} /></a></div></div>
          <StudyMap regions={regions} selected={region} points={points} onSelect={select} drawing={drawing} vertices={vertices} imagery={imagery}
            onVertex={(point) => setVertices((previous) => previous.length < 40 && !previous.some((vertex) => String(vertex) === String(point)) ? [...previous, point] : previous)} />
          <div className="map-filters">
            <div className="segmented" aria-label="Hotspot period"><button type="button" aria-pressed={!archiveDate} onClick={() => changeMapMode('recent')}>Recent</button><button type="button" aria-pressed={!!archiveDate} disabled={!archiveMonths.length} title={archiveMonths.length ? undefined : 'Archived hotspot points are available for Assam and California'} onClick={() => changeMapMode('archive')}>Archive</button></div>
            {archiveDate && <select aria-label="Hotspot archive month" value={archiveDate} onChange={(e) => setArchiveMonth(e.target.value)}>{[...archiveMonths].reverse().map((month) => <option key={month} value={month}>{monthText(month)}</option>)}</select>}
            <select aria-label="Hotspot satellite" value={platform} onChange={(event) => setPlatform(event.target.value)}><option value="">All satellites</option>{mapSatellites.map((id) => <option key={id} value={id}>{platformLabels[id]}</option>)}</select>
            <select aria-label="Hotspot day or night" value={daylight} onChange={(e) => setDaylight(e.target.value)}><option value="">Day &amp; night</option><option value="D">Day</option><option value="N">Night</option></select>
            {!archiveDate && <select aria-label="Hotspot date" value={day} onChange={(e) => setDay(e.target.value)}><option value="">All dates</option>{availableDays.map((item) => <option key={item} value={item}>{dateText(item)}</option>)}</select>}
          </div>
          <div className="selection-tools">
            {drawing ? <><button type="button" disabled={!validPolygon} onClick={() => setDrawing(false)}>Apply hotspot filter</button>
              <button type="button" disabled={!vertices.length} onClick={() => setVertices((previous) => previous.slice(0, -1))}>Undo point</button>
              <button type="button" onClick={() => { setDrawing(false); setVertices([]); }}>Cancel</button>
              <span role="status">{vertices.length >= 3 && !validPolygon ? 'Use a shape with no crossing edges.' : `Click the map to add at least 3 points · ${vertices.length}/40`}</span></>
              : validPolygon ? <><button type="button" onClick={() => { setVertices([]); setAreaRequest(''); }}>Clear selection</button>
                {areaQuery ? <button type="button" className="area-action" disabled={!!pendingArea && !activeArea} onClick={() => {
                  if (activeArea?.timeline) { document.getElementById('area-timeline')?.scrollIntoView(); return; }
                  setAreaResult(null);
                  setAreaRequest(areaQuery);
                  setAreaAttempt((attempt) => attempt + 1);
                }}>{activeArea?.timeline ? 'View area timeline' : 'Analyze area history'}</button> : <span>Drawn-area filter active</span>}</>
                : <button type="button" onClick={() => setDrawing(true)}><Crosshair size={14} /> Draw hotspot area</button>}
            <span className="point-status" role="status">{pointError || (visibleMap ? (visibleMap.total > points.length ? `${format.format(points.length)} of ${format.format(visibleMap.total)} plotted` : `${format.format(visibleMap.total)} detections`) : 'Loading detections…')}</span>
          </div>
        </section>

        <section className="panel snapshot"><div className="panel-heading"><div><h2>{archiveDate || (!drawing && validPolygon) ? 'Detection summary' : 'Regional snapshot'}</h2><p>{region.name} · {archiveDate ? monthText(archiveDate) : region.location}</p></div></div>
          {archiveDate || (!drawing && validPolygon) ? <div className="snapshot-body">
            <div className="snapshot-main"><span>{validPolygon && !drawing ? 'Inside drawn area' : 'Study area'}</span><strong>{visibleMap ? format.format(visibleMap.total) : '—'}</strong><span>Qualifying detections</span></div>
            {visibleMap && visibleMap.platforms.length > 0 && <div className="sensor-table"><table><thead><tr><th>Satellite</th><th>Points</th>{archiveDate && <><th>Cell-days</th><th>Archive days</th></>}</tr></thead><tbody>
              {visibleMap.platforms.map((row) => <tr key={row.platform}><th scope="row">{platformLabels[row.platform]}</th><td>{format.format(row.detections)}</td>{archiveDate && <><td>{row.cellDays == null ? '—' : format.format(row.cellDays)}</td><td>{row.archiveDays ?? '—'}</td></>}</tr>)}
            </tbody></table></div>}
            <p className="snapshot-context">{archiveDate ? visibleMap && !visibleMap.platforms.length ? 'The selected satellite has no standard archive coverage this month.' : 'Detected 1 km cells are counted once per day for each satellite. Archive days show available source dates.' : 'Provisional detections within the study area and drawn boundary.'}</p>
          </div> :
          <div className="snapshot-body">
            <div className="snapshot-main"><span>Same-date historical median</span><strong>{recent?.comparison ? format.format(recent.comparison.median) : '—'}</strong><span>VIIRS-equivalent active grid-cell days</span>
            {recent && <small>{dateText(recent.first)} – {dateText(recent.last)}</small>}</div>
            <div className="snapshot-pair"><div><span>Historical percentile</span><strong>{recent?.comparison ? format.format(recent.comparison.percentile) : '—'}</strong></div><div><span>Baseline years used</span><strong>{recent?.comparison?.years ?? '—'}</strong></div></div>
            {recent && <div className="snapshot-secondary"><span>Recent sensor</span><strong>{platformLabels[recent.sensor]}</strong></div>}
            <p className="snapshot-context">{recent?.comparison && recent.comparison.years >= 10 && recent.comparison.percentile >= 90
              ? 'Recent activity is unusually high for this time of year.' : 'The comparison uses the same dates from prior years. Recent detections are provisional.'}</p>
          </div>}
        </section>
      </div>

      {pendingArea && !activeArea && <p className="panel empty" role="status">Calculating monthly activity for the drawn area…</p>}
      {activeArea?.error && <p className="panel empty" role="alert">{activeArea.error}</p>}
      {activeArea?.timeline && <DrawnAreaTimeline region={regionId} title={region.name} polygon={polygon} timeline={activeArea.timeline}
        from={from} to={to} mapMonth={archiveDate || ''} onMap={(month) => {
          changeMapMode('archive', month);
        }} />}

      {error && <p className="panel empty" role="alert">{error}</p>}
      {current ? <><Calendar data={current} active={active} onSelect={setMonth} onMap={active && archiveMonths.includes(active.month) ? () => {
        changeMapMode('archive', active.month); setNavigation('#hotspot-map'); document.getElementById('hotspot-map')?.scrollIntoView();
      } : undefined} /><CriticalPeriods rows={current.months} name={region.name} onInspect={(month) => {
        setMonth(month);
        setNavigation('#calendar');
        requestAnimationFrame(() => {
          const cell = document.querySelector<HTMLButtonElement>(`[data-month="${month}"]`);
          cell?.focus({ preventScroll: true });
          cell?.scrollIntoView({ block: 'center', inline: 'nearest' });
        });
      }} /><History data={current} />{recent && <RecentComparison recent={recent} monthToDate={current.monthToDate} />}<Harmonization data={current} /></>
        : !error && <p className="panel empty" role="status">Loading historical activity…</p>}
      <footer><span><Flame size={15} /> FireChronicle</span><a href={currentSource.url} target="_blank" rel="noreferrer">{currentSource.label} <ArrowUpRight size={13} /></a></footer>
    </main>
    </div>
    {methodOpen && <Methodology onClose={() => setMethodOpen(false)} source={currentSource} data={current} />}
  </div>;
}

function Methodology({ onClose, source, data }: { onClose: () => void; source: DataSource; data: DashboardData | null }) {
  return <dialog className="method-dialog" ref={(node) => { if (node && !node.open) node.showModal(); }} onClose={onClose}>
    <form method="dialog"><button className="icon-button" aria-label="Close methodology">×</button></form>
    <h2>Methodology</h2>
    <p>Each 1 km² equal-area cell contributes once per UTC day when the selected sensor detects a qualifying thermal anomaly. This metric describes observed activity. Cloud cover and overpass timing affect what a sensor sees.</p>
    <p>Suomi‑NPP is the historical reference. FireChronicle only applies other platforms’ region-specific factors when calibration reduces the average error across withheld years. Calibration uncertainty is represented by the held-out errors in the sensor panel.</p>
    <p>Archive dates describe the source window. Satellite observation coverage is unverified. The same-month comparison uses available Suomi‑NPP months and excludes the selected year. {data?.baselineYears.length ? `Reference years span ${data.baselineYears[0]}–${data.baselineYears.at(-1)}. ` : ''}The recent comparison aligns the same dates, and the hotspot layer displays provisional detections.</p>
    <p>In Archive mode, the map may show a sample of up to 2,000 points. The detection summary and CSV use all matching records. Drawn areas report counts and detected grid-cell days by satellite for the selected month.</p>
    {source.license && <p>The point archive is licensed under {source.license}. FireChronicle derives its own equal-area activity and calibration from the points.</p>}
    <p><a href={source.url} target="_blank" rel="noreferrer">{source.label} <ArrowUpRight size={15} /></a></p>
  </dialog>;
}
