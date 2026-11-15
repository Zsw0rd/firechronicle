'use client';

import { useState } from 'react';
import { ArrowDownToLine, ChartNoAxesCombined, MapPin } from 'lucide-react';
import type { AreaTimeline, CalendarMonth } from '@/lib/types';
import { months, platformLabels } from '@/lib/types';
import Chart from './chart';
import CriticalPeriods from './critical-periods';

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });

function csvValue(value: string | number | null | undefined) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function exportTimeline(region: string, title: string, polygon: string, timeline: AreaTimeline, rows: CalendarMonth[]) {
  const header = ['study_region', 'polygon_lon_lat', 'month_utc', 'viirs_equivalent_cell_days', 'status', 'platform', 'factor',
    'same_month_median', 'change_percent', 'percentile', 'baseline_years', 'source'];
  const records = rows.map((r) => [title, polygon, r.month, r.activity, r.status, r.source, r.factor, r.comparison?.median,
    r.comparison?.change, r.comparison?.percentile, r.comparison?.years, timeline.source.url]);
  const blob = new Blob([[header, ...records].map((row) => row.map(csvValue).join(',')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `firechronicle-${region}-drawn-area.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function DrawnAreaTimeline({ region, title, polygon, timeline, from, to, mapMonth, onMap }: {
  region: string; title: string; polygon: string; timeline: AreaTimeline; from: number; to: number; mapMonth: string;
  onMap: (month: string) => void;
}) {
  const [mode, setMode] = useState<'activity' | 'anomaly'>('activity');
  const rows = timeline.months.filter((r) => Number(r.month.slice(0, 4)) >= from && Number(r.month.slice(0, 4)) <= to);
  const comparable = rows.filter((row) => row.activity !== null);
  const selected = rows.find((row) => row.month === mapMonth) ?? comparable.at(-1) ?? rows.at(-1);
  const gapCount = rows.length - comparable.length;
  const calibratedCount = comparable.filter((row) => row.status === 'calibrated').length;
  const accepted = Object.entries(timeline.models).filter(([, model]) => model.accepted);
  const data = (status: 'observed' | 'calibrated') => rows.map((row) => row.status === status
    ? (mode === 'activity' ? row.activity : row.comparison?.change ?? null) : null);
  const axisLabel = { color: '#59696d', fontSize: 11 };

  return <><section className="panel explorer area-timeline" id="area-timeline">
    <div className="panel-heading"><div><h2><ChartNoAxesCombined /> Drawn-area timeline</h2><p>{title} · {mode === 'activity' ? 'VIIRS-equivalent active grid-cell days per month' : 'Change from the median for the same month'}</p></div>
      <div className="actions"><div className="segmented" aria-label="Drawn-area measure">
        <button type="button" aria-pressed={mode === 'activity'} onClick={() => setMode('activity')}>Activity</button>
        <button type="button" aria-pressed={mode === 'anomaly'} onClick={() => setMode('anomaly')}>Anomaly</button>
      </div><button className="icon-button" type="button" aria-label="Download drawn-area CSV" title="Download drawn-area CSV" disabled={!rows.length}
        onClick={() => exportTimeline(region, title, polygon, timeline, rows)}><ArrowDownToLine size={16} /></button></div></div>
    {rows.length ? <>
      <div className="area-counts"><span><strong>{comparable.length}</strong> comparable months</span><span><strong>{calibratedCount}</strong> calibrated</span><span><strong>{gapCount}</strong> unavailable</span></div>
      <Chart label="Observed and calibrated monthly values for the drawn area" option={{ animation: false,
        grid: { left: 65, right: 21, top: 39, bottom: 32 }, legend: { top: 6, textStyle: { color: '#516165' } },
        xAxis: { type: 'category', data: rows.map((r) => r.month), axisLabel, axisTick: { show: false } },
        yAxis: { type: 'value', min: mode === 'activity' ? 0 : undefined, axisLabel: { ...axisLabel, formatter: mode === 'anomaly' ? '{value}%' : '{value}' }, splitLine: { lineStyle: { color: '#e8eeec' } } },
        tooltip: { trigger: 'axis', valueFormatter: (value: number | null) => typeof value === 'number' ? `${number.format(value)}${mode === 'anomaly' ? '%' : ''}` : 'Unavailable' },
        series: [{ name: 'Observed', type: 'bar', stack: 'activity', data: data('observed'), itemStyle: { color: '#26786c' }, barMaxWidth: 18 },
          { name: 'Calibrated', type: 'bar', stack: 'activity', data: data('calibrated'), itemStyle: { color: '#ba633d' }, barMaxWidth: 18 }],
      }} />
      {selected && <div className="area-inspector">
        <label>Inspect month <select aria-label="Inspect drawn-area month" value={selected.month} onChange={(event) => onMap(event.target.value)}>{[...rows].reverse().map((row) =>
          <option key={row.month} value={row.month}>{months[Number(row.month.slice(5)) - 1]} {row.month.slice(0, 4)}</option>)}</select></label>
        <span>{selected.source ? `${platformLabels[selected.source]} · ${selected.status}` : 'No comparable activity'}</span>
        <span>{selected.activity === null ? '—' : `${number.format(selected.activity)} cell-days`}</span>
        {selected.comparison && <span>Median {number.format(selected.comparison.median)} · {selected.comparison.years} baseline years</span>}
        <button className="text-action" type="button" onClick={() => { onMap(selected.month); document.getElementById('hotspot-map')?.scrollIntoView(); }}><MapPin size={14} /> View on map</button>
      </div>}
      <p className="calibration-note">The timeline uses all qualifying day and night detections. Months require full archive coverage for the source satellite. {accepted.length
        ? `Local calibration reduced held-out error for ${accepted.map(([key]) => platformLabels[key]).join(', ')}.`
        : 'Calibrated estimates are unavailable where the drawn area lacks a supported local calibration.'}</p>
      {Object.keys(timeline.models).length > 0 && <details className="area-validation"><summary>Local validation results</summary>
        <div className="sensor-table"><table><thead><tr><th>Satellite</th><th>Overlap months</th><th>Mean error before</th><th>Mean error after</th></tr></thead><tbody>
          {Object.entries(timeline.models).map(([key, model]) => <tr key={key}><th scope="row">{platformLabels[key]}</th><td>{model.trainingMonths}</td><td>{number.format(model.rawMae)}</td><td>{number.format(model.adjustedMae)}</td></tr>)}
        </tbody></table></div>
      </details>}
    </> : <p className="empty">No archive months in this year range.</p>}
  </section>{rows.length > 0 && <CriticalPeriods rows={rows} name={title} area onInspect={(month) => {
    onMap(month);
    document.getElementById('area-timeline')?.scrollIntoView();
  }} />}</>;
}
