'use client';

import { useEffect, useState } from 'react';
import { Activity, ArrowDownToLine, ArrowUpRight, CalendarDays, ChevronDown, CircleHelp, Database, Flame,
  Layers3, MapPin, Radio, Satellite, TrendingUp } from 'lucide-react';
import { months, platformLabels, type CalendarMonth, type Coordinate, type DashboardData, type DataSource, type Hotspot, type Region } from '@/lib/types';
import { readPolygon } from '@/lib/polygon';
import Chart from './chart';
import StudyMap from './map';

const format = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const dateLabel = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const heat = ['#33283b', '#51334a', '#764053', '#a35356', '#d16d58', '#ed9363', '#ffbf86'];
const divergence = ['#17566f', '#247892', '#3993a1', '#333646', '#975454', '#c66a55', '#ffaf72'];
const axis = { axisLabel: { color: '#a7a9b3', fontSize: 11 }, axisLine: { lineStyle: { color: '#353745' } }, axisTick: { show: false } };
const chartGrid = { top: 26, right: 20, bottom: 30, left: 64 };
const vertical = { ...axis, type: 'value', splitLine: { lineStyle: { color: '#2b2c39' } }, min: 0 };
const horizontal = { ...axis, type: 'category', data: months };
const tooltip = { trigger: 'axis', backgroundColor: '#20212f', borderColor: '#393b4d', textStyle: { color: '#f0edf2' },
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

function Calendar({ data, active, onSelect }: { data: DashboardData; active: CalendarMonth | undefined; onSelect: (key: string) => void }) {
  const [mode, setMode] = useState<'activity' | 'anomaly'>('activity');
  const years = [...new Set(data.months.map((row) => row.month.slice(0, 4)))].reverse();
  const ceiling = Math.max(1, ...data.months.map((row) => row.activity ?? 0));
  const lookup = new Map(data.months.map((row) => [row.month, row]));
  const colors = mode === 'activity' ? heat : divergence;

  function savePng() {
    const image = document.createElement('canvas');
    image.width = 1060;
    image.height = 250 + years.length * 48;
    const ctx = image.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#171822';
    ctx.fillRect(0, 0, image.width, image.height);
    ctx.fillStyle = '#f4eff4';
    ctx.font = 'bold 29px sans-serif';
    ctx.fillText(`${data.region.name} · Burning calendar`, 32, 48);
    ctx.fillStyle = '#b8b6c3';
    ctx.font = '16px sans-serif';
    ctx.fillText(mode === 'activity' ? 'VIIRS-equivalent active grid-cell days' : 'Percent change from same-month median', 32, 80);
    months.forEach((month, index) => ctx.fillText(month, 102 + index * 77, 124));
    years.forEach((year, j) => {
      const y = j * 48 + 142;
      ctx.fillStyle = '#ddd9e3';
      ctx.fillText(year, 32, y + 24);
      months.forEach((_, i) => {
        const row = lookup.get(`${year}-${String(i + 1).padStart(2, '0')}`);
        const index = row ? colorIndex(row, mode, ceiling) : null;
        const x = 90 + i * 77;
        ctx.fillStyle = index === null ? '#262736' : colors[index];
        ctx.fillRect(x, y, 70, 38);
        const value = mode === 'activity' ? row?.activity : row?.comparison?.change;
        ctx.fillStyle = index !== null && index >= 5 ? '#171822' : '#fff5ef';
        ctx.font = '13px monospace';
        ctx.fillText(value == null ? '–' : mode === 'activity' ? format.format(value) : signed(value), x + 8, y + 24);
      });
    });
    ctx.fillStyle = '#bebbc7';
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
      <div><h2><CalendarDays /> Burning calendar</h2><p>{mode === 'activity' ? 'Monthly activity in VIIRS-equivalent active grid-cell days' : 'Monthly change from the historical median for the same month'}</p></div>
      <div className="actions">
        <div className="segmented" aria-label="Calendar mode">
          <button type="button" aria-pressed={mode === 'activity'} onClick={() => setMode('activity')}>Activity</button>
          <button type="button" aria-pressed={mode === 'anomaly'} onClick={() => setMode('anomaly')}>Anomaly</button>
        </div>
        <button type="button" className="icon-button" onClick={savePng} title="Download calendar PNG" aria-label="Download calendar PNG"><ArrowDownToLine size={16} /></button>
      </div>
    </div>
    {years.length ? <div className="calendar-scroll"><table className="heatmap">
      <thead><tr><th scope="col">Year</th>{months.map((month) => <th key={month} scope="col">{month}</th>)}</tr></thead>
      <tbody>{years.map((year) => <tr key={year}><th scope="row">{year}</th>{months.map((month, index) => {
        const key = `${year}-${String(index + 1).padStart(2, '0')}`;
        const row = lookup.get(key);
        const shade = row ? colorIndex(row, mode, ceiling) : null;
        const value = mode === 'activity' ? row?.activity : row?.comparison?.change;
        const label = value == null ? 'Unavailable' : mode === 'activity' ? format.format(value) : signed(value);
        return <td key={key}><button type="button" className={shade === null ? 'missing' : ''} style={shade === null ? undefined : { background: colors[shade], color: shade >= 5 ? '#221522' : '#fff5ee' }}
          aria-label={`${month} ${year}, ${label}${row?.status === 'calibrated' ? ', calibrated estimate' : ''}`} aria-pressed={active?.month === key} disabled={!row} onClick={() => onSelect(key)}>{value == null ? '–' : label}{value != null && row?.status === 'calibrated' && <sup>*</sup>}</button></td>;
      })}</tr>)}</tbody>
    </table></div> : <p className="empty">No archived months in this range.</p>}
    <div className="calendar-caption">
      <div className="heat-legend"><span>{mode === 'activity' ? 'Lower' : 'Below median'}</span><div>{colors.map((color) => <i key={color} style={{ background: color }} />)}</div><span>{mode === 'activity' ? 'Higher' : 'Above median'}</span></div>
      <span>{data.months.some((row) => row.status === 'calibrated') && <span>* Calibrated</span>} <i className="missing-key" /> Unavailable</span>
    </div>
    {active && <div className="month-detail" aria-live="polite">
      <div><strong>{monthText(active.month)}</strong><span>{active.source ? platformLabels[active.source] : 'Archive unavailable'}</span></div>
      <div><strong>{active.activity === null ? '—' : format.format(active.activity)}</strong><span>{active.status === 'calibrated' ? 'Calibrated activity' : 'Active grid-cell days'}</span></div>
      <div><strong>{active.comparison ? format.format(active.comparison.median) : '—'}</strong><span>Same-month median</span></div>
      <div><strong>{active.comparison?.change == null ? '—' : signed(active.comparison.change)}</strong><span>{active.comparison ? `${percentileText(active.comparison.percentile)} · ${active.comparison.years} comparison years` : 'Comparison unavailable'}</span></div>
      {Object.keys(active.sensors).length > 0 && <div className="sensor-counts">
        {Object.keys(active.sensors).filter((id) => !['terra', 'aqua'].includes(id) || !active.sensors.modis).map((id) =>
          <span key={id}>{platformLabels[id]} · {format.format(active.sensors[id].detections)} detections</span>)}
      </div>}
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
    itemStyle: { color: ['#ffab77', '#81cbc8'][index] }, lineStyle: { width: 2.5 },
  }));
  return <div className="chart-grid" id="trends">
    <section className="panel chart-panel"><div className="panel-heading"><div><h2><TrendingUp /> Compare years</h2><p>Monthly activity for two years</p></div><div className="actions year-select">
      <select aria-label="First comparison year" value={first ?? ''} onChange={(e) => setLeft(e.target.value)}>{years.map((year) => <option key={year}>{year}</option>)}</select>
      <select aria-label="Second comparison year" value={second ?? ''} onChange={(e) => setRight(e.target.value)}>{years.map((year) => <option key={year}>{year}</option>)}</select>
    </div></div>
      {lines.length ? <Chart label="Monthly active grid-cell days by year" option={{ animation: false,
        grid: { ...chartGrid, top: 42 }, xAxis: horizontal, yAxis: vertical, tooltip,
        legend: { top: 4, textStyle: { color: '#c2bec9' } }, series: lines }} /> : <p className="empty">No activity in the selected years.</p>}
    </section>
    <section className="panel chart-panel"><div className="panel-heading"><div><h2><Activity /> Seasonal pattern</h2><p>Median monthly activity · {data.baselineYears.join(', ')}</p></div></div>
      <Chart label="Historical median active grid-cell days by calendar month" option={{ animation: false,
        grid: chartGrid, xAxis: horizontal, yAxis: vertical, tooltip,
        series: [{ type: 'bar', data: data.seasons.map((value, index) => ({ value,
          itemStyle: { color: index === data.peakMonth ? '#ffaf77' : '#a07582', borderRadius: [3, 3, 0, 0] } })), barMaxWidth: 27 }] }} />
    </section>
  </div>;
}

function Harmonization({ data }: { data: DashboardData }) {
  const [requested, setRequested] = useState('modis');
  const sensor = data.models[requested] ? requested : Object.keys(data.models)[0];
  const evidence = data.models[sensor];
  const same = evidence?.predictions ?? [];
  const options = [['reference', 'Suomi‑NPP observed', '#81cbc8'], ['unadjusted', 'Before calibration', '#a598ad'], ['predicted', 'Withheld-year estimate', '#ffac7a']] as const;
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
      <Chart label="Observed and withheld-year estimated active grid-cell days for each month" option={{ animation: false,
        grid: { ...chartGrid, top: 54 }, xAxis: { ...axis, type: 'category', data: same.map((point) => point.month) }, yAxis: vertical, tooltip,
        legend: { top: 8, textStyle: { color: '#c2bec9' } }, series: options.map(([field, label, color]) => ({
          name: label, type: 'line', showSymbol: false, itemStyle: { color }, data: same.map((point) => point[field]),
        })) }} />
      <p className="calibration-note">90% of held-out monthly estimates were within {format.format(evidence.errorP90)} active grid-cell days of Suomi‑NPP. {evidence.accepted ? 'This sensor is eligible for the harmonized series.' : 'This adjustment had higher or equal error, so its estimates are unavailable in the harmonized series.'}</p>
    </> : <p className="empty">At least three overlapping years are needed to validate a calibration.</p>}
  </section>;
}

function RecentComparison({ recent }: { recent: NonNullable<DashboardData['recent']> }) {
  return <section className="panel explorer"><div className="panel-heading"><div>
    <h2><Radio /> Recent vs. historical</h2>
    <p>Cumulative VIIRS-equivalent activity · {dateText(recent.first)} – {dateText(recent.last)}</p>
  </div></div>
    <Chart label="Recent cumulative active grid-cell days and the historical median for the same dates" option={{ animation: false,
      grid: { ...chartGrid, top: 48 }, xAxis: { ...axis, type: 'category', data: recent.daily.map((row) => monthText(row.date.slice(0, 7)).split(' ')[0] + ` ${Number(row.date.slice(-2))}`) },
      yAxis: vertical, tooltip, legend: { top: 5, textStyle: { color: '#c2bec9' } }, series: [
        { name: `${platformLabels[recent.sensor]} · provisional`, type: 'line', data: recent.daily.map((row) => row.cumulative), itemStyle: { color: '#ffab77' } },
        ...(recent.comparison ? [{ name: 'Same-date historical median', type: 'line', data: recent.daily.map((row) => row.historicalMedian), itemStyle: { color: '#81cbc8' }, lineStyle: { type: 'dashed' } }] : []),
      ] }} />
  </section>;
}

export default function Dashboard({ regions, start, end, source }: { regions: Region[]; start: string; end: string; source: DataSource }) {
  const [regionId, setRegion] = useState(regions[0].id);
  const [from, setFrom] = useState(Number((regions[0].archiveStart ?? start).slice(0, 4)));
  const [to, setTo] = useState(Number((regions[0].archiveEnd ?? end).slice(0, 4)));
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const [pointError, setPointError] = useState('');
  const [points, setPoints] = useState<Hotspot[]>([]);
  const [selectedMonth, setMonth] = useState('');
  const [platform, setPlatform] = useState('');
  const [daylight, setDaylight] = useState('');
  const [day, setDay] = useState('');
  const [availableDays, setAvailableDays] = useState<string[]>([]);
  const [methodOpen, setMethodOpen] = useState(false);
  const [loaded, setLoaded] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [vertices, setVertices] = useState<Coordinate[]>([]);
  const region = regions.find((item) => item.id === regionId)!;
  const first = region.archiveStart ?? start;
  const last = region.archiveEnd ?? end;
  const currentSource = region.source ?? source;
  const firstYear = Number(first.slice(0, 4));
  const years = Array.from({ length: Number(last.slice(0, 4)) - firstYear + 1 }, (_, index) => firstYear + index);
  const params = new URLSearchParams({ region: regionId, from: String(from), to: String(to) }).toString();
  const active = data?.months.find((row) => row.month === selectedMonth) ?? data?.months.findLast((row) => row.activity !== null);
  const polygon = vertices.map(String).join(';');
  const validPolygon = !!readPolygon(polygon);
  const hotspotFilters = new URLSearchParams({ region: regionId, platform, daynight: daylight, day });
  if (!drawing && validPolygon) hotspotFilters.set('polygon', polygon);
  const mapParams = hotspotFilters.toString();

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
      if (!response.ok) throw new Error('Unable to load recent hotspots.');
      setPoints((await response.json()).points);
      setPointError('');
    }).catch((err: Error) => { if (err.name !== 'AbortError') { setPoints([]); setPointError(err.message); } });
    return () => controller.abort();
  }, [mapParams]);

  function select(id: string) {
    if (id === regionId) return;
    setRegion(id);
    const next = regions.find((item) => item.id === id)!;
    setFrom(Number((next.archiveStart ?? start).slice(0, 4)));
    setTo(Number((next.archiveEnd ?? end).slice(0, 4)));
    setDrawing(false);
    setVertices([]);
    setDay('');
    setMonth('');
    setPoints([]);
    setAvailableDays([]);
  }

  const current = loaded === params ? data : null;
  const recent = current?.recent;
  const change = recent?.comparison?.change;

  return <>
    <header className="topbar"><div className="top-inner">
      <a className="brand" href="#top" aria-label="FireChronicle home"><span className="brand-icon"><Flame size={20} /></span><span>Fire<span>Chronicle</span></span></a>
      <nav aria-label="Dashboard sections"><a aria-current="page" href="#top">Overview</a><a href="#calendar">Calendar</a><a href="#harmonization">Harmonization</a></nav>
      <button type="button" className="method-button" aria-label="Methodology" onClick={() => setMethodOpen(true)}><CircleHelp size={17} /> <span>Methodology</span></button>
    </div></header>
    <main className="dashboard" id="top">
      <div className="intro"><div><div className="eyebrow"><Satellite size={15} /> NASA FIRMS · REGIONAL ANALYSIS</div>
        <h1>Regional fire activity</h1><p>Explore how satellite-detected burning changes across seasons, years, and sensors.</p></div>
        <a className="primary-button" href={`/api/export?${params}`}><ArrowDownToLine size={17} /> Export activity</a>
      </div>
      <div className="filters" aria-label="Dashboard filters">
        <label className="region-filter"><span><MapPin size={14} /> Study area</span><div><select aria-label="Study area" value={regionId} onChange={(e) => select(e.target.value)}>{regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select><ChevronDown size={15} /></div></label>
        <label><span>From year</span><div><select value={from} onChange={(e) => { setFrom(Number(e.target.value)); setMonth(''); }}>{years.filter((year) => year <= to).map((year) => <option key={year}>{year}</option>)}</select><ChevronDown size={15} /></div></label>
        <label><span>To year</span><div><select value={to} onChange={(e) => { setTo(Number(e.target.value)); setMonth(''); }}>{years.filter((year) => year >= from).map((year) => <option key={year}>{year}</option>)}</select><ChevronDown size={15} /></div></label>
        <div className="coverage" title={`${dateText(first)} – ${dateText(last)}`}><Database size={15} /><span>Historical archive <strong>{monthText(first.slice(0, 7))} – {monthText(last.slice(0, 7))}</strong></span></div>
      </div>

      <div className="overview-grid">
        <section className="panel map-panel"><div className="panel-heading"><div><h2><MapPin /> Recent hotspots</h2>
          <p>{current?.hotspotWindow ? `${dateText(current.hotspotWindow.first)} – ${dateText(current.hotspotWindow.last)} · Provisional` : 'NASA FIRMS provisional observations'}</p></div>
          <a className="icon-button" aria-label="Download hotspot CSV" title="Download hotspot CSV" href={`/api/export?${mapParams}&kind=hotspots`}><ArrowDownToLine size={16} /></a></div>
          <StudyMap regions={regions} selected={region} points={points} onSelect={select} drawing={drawing} vertices={vertices}
            onVertex={(point) => setVertices((previous) => previous.length < 40 && !previous.some((vertex) => String(vertex) === String(point)) ? [...previous, point] : previous)} />
          <div className="map-filters">
            <select aria-label="Hotspot satellite" value={platform} onChange={(event) => setPlatform(event.target.value)}><option value="">All satellites</option>{['terra', 'aqua', 'snpp', 'noaa20', 'noaa21'].map((id) => <option key={id} value={id}>{platformLabels[id]}</option>)}</select>
            <select aria-label="Hotspot day or night" value={daylight} onChange={(e) => setDaylight(e.target.value)}><option value="">Day &amp; night</option><option value="D">Day</option><option value="N">Night</option></select>
            <select aria-label="Hotspot date" value={day} onChange={(e) => setDay(e.target.value)}><option value="">All dates</option>{availableDays.map((item) => <option key={item} value={item}>{dateText(item)}</option>)}</select>
            <span>{pointError || `${format.format(points.length)} detections`}</span>
          </div>
          <div className="selection-tools">
            {drawing ? <><button type="button" disabled={!validPolygon} onClick={() => setDrawing(false)}>Apply hotspot filter</button>
              <button type="button" disabled={!vertices.length} onClick={() => setVertices((previous) => previous.slice(0, -1))}>Undo point</button>
              <button type="button" onClick={() => { setDrawing(false); setVertices([]); }}>Cancel</button>
              <span role="status">{vertices.length >= 3 && !validPolygon ? 'Use a shape with no crossing edges.' : `Click the map to add at least 3 points · ${vertices.length}/40`}</span></>
              : validPolygon ? <><button type="button" onClick={() => setVertices([])}>Clear selection</button><span>Polygon filters recent hotspots and their CSV.</span></>
                : <button type="button" onClick={() => setDrawing(true)}>Draw hotspot area</button>}
          </div>
        </section>

        <section className="panel snapshot"><div className="panel-heading"><div><h2><Radio /> Regional snapshot</h2><p>{region.name} · {region.location}</p></div></div>
          <div className="snapshot-body">
            <div className="snapshot-main"><span>Latest comparable window</span><strong>{recent ? format.format(recent.activity) : '—'}</strong><span>VIIRS-equivalent active grid-cell days</span>
            {recent && <small>{dateText(recent.first)} – {dateText(recent.last)} · {platformLabels[recent.sensor]} (provisional)</small>}</div>
            <div className="snapshot-pair"><div><span>Historical median</span><strong>{recent?.comparison ? format.format(recent.comparison.median) : '—'}</strong></div><div><span>Relative activity</span><strong className={change != null && change < 0 ? 'positive' : 'accent'}>{change == null ? '—' : signed(change)}</strong></div></div>
            {recent?.comparison && <p className="snapshot-context">{percentileText(recent.comparison.percentile)} for the same dates across {recent.comparison.years} archived years. {recent.comparison.years >= 10 && recent.comparison.percentile >= 90 && 'Activity is unusually high for this window.'}</p>}
            <div className="snapshot-secondary"><span>Typical peak month</span><strong>{current?.peakMonth == null ? '—' : months[current.peakMonth]}</strong></div>
            <div className="snapshot-secondary"><span>Busiest complete year</span><strong>{current?.busiestYear?.year ?? '—'}</strong></div>
          </div>
        </section>
      </div>

      {error && <p className="panel empty" role="alert">{error}</p>}
      {current ? <><Calendar data={current} active={active} onSelect={setMonth} /><History data={current} />{recent && <RecentComparison recent={recent} />}<Harmonization data={current} /></>
        : !error && <p className="panel empty" role="status">Loading historical activity…</p>}
      <footer><span><Flame size={16} /> FireChronicle</span><a href={currentSource.url} target="_blank" rel="noreferrer">{currentSource.label} <ArrowUpRight size={13} /></a></footer>
    </main>
    {methodOpen && <Methodology onClose={() => setMethodOpen(false)} source={currentSource} data={current} />}
  </>;
}

function Methodology({ onClose, source, data }: { onClose: () => void; source: DataSource; data: DashboardData | null }) {
  return <dialog className="method-dialog" ref={(node) => { if (node && !node.open) node.showModal(); }} onClose={onClose}>
    <form method="dialog"><button className="icon-button" aria-label="Close methodology">×</button></form>
    <h2>Methodology</h2>
    <p>Each 1 km² equal-area cell contributes once per UTC day when the selected sensor detects a qualifying thermal anomaly. This metric describes observed activity. Cloud cover and overpass timing affect what a sensor sees.</p>
    <p>Suomi‑NPP is the historical reference. FireChronicle only applies other platforms’ region-specific factors when calibration reduces the average error across withheld years. Calibration uncertainty is represented by the held-out errors in the sensor panel.</p>
    <p>Archive dates describe the source window. Satellite observation coverage is unverified. The same-month comparison uses available Suomi‑NPP months and excludes the selected year. {data?.baselineYears.length ? `Reference years span ${data.baselineYears[0]}–${data.baselineYears.at(-1)}. ` : ''}The recent comparison aligns the same dates, and the hotspot layer displays provisional detections.</p>
    {source.license && <p>The point archive is licensed under {source.license}. FireChronicle derives its own equal-area activity and calibration from the points.</p>}
    <p><a href={source.url} target="_blank" rel="noreferrer">{source.label} <ArrowUpRight size={15} /></a></p>
  </dialog>;
}
