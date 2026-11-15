'use client';

import { useEffect, useState } from 'react';
import validation from '@/data/transition-validation.json';
import { platformLabels } from '@/lib/types';

const examples = [
  { region: 'assam', title: 'Assam · February–April', month: '2024-03', description: 'Find the recurring season, then inspect the March 2024 detections.' },
  { region: 'california', title: 'California · September 2020', month: '2020-09', description: 'Compare a high-activity month across sensors, then explore the archived detections.' },
];

export function GuidedCases({ region }: { region: string }) {
  return <section className="guided-cases" aria-label="Guided case studies">
    {examples.map((example) => {
      const link = `/?region=${example.region}&month=${example.month}`;
      return <article className="panel" key={example.region}><strong>{example.title}</strong><p>{example.description}</p>
        <div className="actions"><a href={`${link}#${example.region === 'assam' ? 'critical-periods' : 'calendar'}`}>Open case study</a>
          {region === example.region && <><a href={`${link}#hotspot-map`}>Map</a><a href={`${link}#harmonization`}>Calibration</a>
            <a href={`/api/export?region=${region}&kind=validation&platform=modis`}>Evidence CSV</a></>}</div>
      </article>;
    })}
  </section>;
}

const storageKey = 'firechronicle-watchlist';
type Entry = { name: string; url: string };

export function Watchlist({ name, buildLink }: { name: string; buildLink: () => URL }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [message, setMessage] = useState('');
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      if (Array.isArray(saved)) setEntries(saved.filter((item) => typeof item?.name === 'string' &&
        typeof item?.url === 'string' && item.url.startsWith('/?') && !item.url.includes('\\')));
    } catch { /* The watchlist remains available for this page session. */ }
  }, []);

  function save(next: Entry[], feedback: string) {
    setEntries(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); setMessage(feedback); }
    catch { setMessage('Browser storage unavailable. Changes last for this page session.'); }
  }

  return <details className="panel watchlist"><summary>Saved views {entries.length ? `(${entries.length})` : ''}</summary>
    <button className="text-action" type="button" onClick={() => {
      const link = buildLink();
      const url = `${link.pathname}${link.search}${link.hash}`;
      save([{ name, url }, ...entries.filter((entry) => entry.url !== url)].slice(0, 20), 'View saved');
    }}>Save current view</button>
    {entries.length > 0 && <ul>{entries.map((entry) => <li key={entry.url}><a href={entry.url}>{entry.name}</a>
      <button type="button" onClick={() => save(entries.filter((item) => item.url !== entry.url), 'View removed')} aria-label={`Remove ${entry.name}`}>Remove</button></li>)}</ul>}
    <small role="status">{message || 'Saved in this browser.'}</small>
  </details>;
}

type Result = { training_months: number; test_months: number; raw_mae: number; adjusted_mae: number; raw_bias: number; adjusted_bias: number;
  quarters: Record<string, { months: number; before: number; after: number }> };

export function TransitionValidation({ region }: { region: string }) {
  const models: Record<string, Result> = (validation.regions as Record<string, Record<string, Result>>)[region] ?? {};
  return <details className="transition-validation"><summary>Later-year transition check</summary>
    <p>Training ends before {validation.from}. Test months run through {validation.to}. Error and signed bias are in active grid-cell days per month.</p>
    {Object.entries(models).map(([sensor, model]) => <details key={sensor} className="transition-sensor"><summary>{platformLabels[sensor]} · {model.raw_mae} → {model.adjusted_mae} mean absolute error</summary>
      <p>{model.training_months} training months · {model.test_months} test months · bias {model.raw_bias} → {model.adjusted_bias}</p>
      {model.adjusted_mae >= model.raw_mae && <p>This adjustment is excluded from recent comparisons for this region.</p>}
      <div className="sensor-table"><table><thead><tr><th>Test months</th><th>Sample</th><th>Before</th><th>After</th></tr></thead><tbody>
        {Object.entries(model.quarters).map(([quarter, stats]) => <tr key={quarter}><th scope="row">{['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec'][Number(quarter) - 1]}</th><td>{stats.months}</td><td>{stats.before}</td><td>{stats.after}</td></tr>)}
      </tbody></table></div>
    </details>)}
    {!models.noaa21 && <p>NOAA‑21 validation awaits standard-processing overlap with Suomi‑NPP.</p>}
  </details>;
}
