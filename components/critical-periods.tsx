'use client';

import { CalendarRange } from 'lucide-react';
import { criticalPeriods } from '@/lib/critical-periods';
import { months, type CalendarMonth } from '@/lib/types';

const count = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
const monthLabel = (key: string) => `${months[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`;

export default function CriticalPeriods({ rows, name, onInspect, area = false }: {
  rows: CalendarMonth[]; name: string; onInspect: (month: string) => void; area?: boolean;
}) {
  const { peak, eligibleSeasons, unusual } = criticalPeriods(rows);
  return <section className="panel explorer critical-periods" id={area ? 'area-critical-periods' : 'critical-periods'}>
    <div className="panel-heading"><div><h2><CalendarRange /> {area ? 'Drawn-area critical periods' : 'Critical periods'}</h2>
      <p>{name} · {rows.length ? `${monthLabel(rows[0].month)}–${monthLabel(rows.at(-1)!.month)}` : 'Selected years'}</p></div></div>
    <div className="critical-grid">
      <div className="critical-season"><h3>Busiest recurring season</h3>
        {peak ? <><strong>{months[peak.start]}–{months[peak.end]}</strong>
          <p>{count.format(peak.median)} median active grid-cell days across {peak.seasons} observed seasons.</p>
          <small>Highest median among {eligibleSeasons} supported three-month windows. Each window needs at least three complete Suomi-NPP seasons in the selected range.</small></>
          : <p>No recurring season meets the coverage and activity criteria in the selected range.</p>}
      </div>
      <div className="critical-months"><h3>Unusually active months</h3>
        {unusual.length ? <div className="sensor-table"><table><thead><tr><th>Month</th><th>vs. median</th><th>Percentile</th><th>Baseline years</th></tr></thead><tbody>
          {unusual.map(({ month, status, comparison }) => <tr key={month}><th scope="row"><button className="text-action" type="button" onClick={() => onInspect(month)}>{monthLabel(month)}</button>
            {status === 'calibrated' && <small>Calibrated</small>}</th><td>{comparison.change === null ? 'Zero median' : `+${count.format(comparison.change)}%`}</td>
            <td>{count.format(comparison.percentile)}</td><td>{comparison.years}</td></tr>)}
        </tbody></table></div> : <p>No comparable month clears the 90th percentile and exceeds its same-month median.</p>}
        <small>Compared with other observed years for the same month. Percentiles describe the archive sample.</small>
      </div>
    </div>
  </section>;
}
