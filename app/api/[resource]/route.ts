import { NextRequest, NextResponse } from 'next/server';
import { csv, loadDataset, summarize } from '@/lib/data';
import { containsPoint, intersectsRegion, readPolygon } from '@/lib/polygon';
import { filterArchive, loadHotspotIndex, loadHotspotMonth, summarizeHotspots } from '@/lib/hotspot-archive';
import { buildAreaTimeline } from '@/lib/area-timeline';

export const dynamic = 'force-dynamic';

const resources = new Set(['regions', 'activity', 'calendar', 'anomalies', 'seasonality', 'hotspots', 'export', 'area']);

function download(name: string, body: string) {
  return new Response(body, { headers: { 'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${name}.csv"` } });
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ resource: string }> }) {
  const { resource } = await params;
  if (!resources.has(resource)) return NextResponse.json({ error: 'Unknown resource' }, { status: 404 });

  let dataset;
  try {
    dataset = await loadDataset();
  } catch (error) {
    console.error('Unable to read the regional dataset', error);
    return NextResponse.json({ error: 'Regional dataset is unavailable. Run the Python data build.' }, { status: 503 });
  }

  const { searchParams } = request.nextUrl;
  if (resource === 'regions') {
    return NextResponse.json({ regions: dataset.regions, archiveStart: dataset.archiveStart,
      archiveEnd: dataset.archiveEnd, source: dataset.source, method: dataset.methodVersion });
  }

  const region = dataset.regions.find((item) => item.id === searchParams.get('region'));
  if (!region) return NextResponse.json({ error: 'No data available for this area. Choose a study region.' }, { status: 404 });
  const fromText = searchParams.get('from') ?? (region.archiveStart ?? dataset.archiveStart).slice(0, 4);
  const toText = searchParams.get('to') ?? (region.archiveEnd ?? dataset.archiveEnd).slice(0, 4);
  if (!/^\d{4}$/.test(fromText) || !/^\d{4}$/.test(toText) || fromText > toText) {
    return NextResponse.json({ error: 'Choose a valid year range.' }, { status: 400 });
  }

  const series = dataset.series[region.id];
  if (resource === 'area') {
    const polygon = readPolygon(searchParams.get('polygon') ?? '');
    if (!polygon) return NextResponse.json({ error: 'Draw a simple polygon to analyze an area.' }, { status: 400 });
    if (!intersectsRegion(polygon, region.geometry)) {
      return NextResponse.json({ error: 'The drawn area falls outside this study region.' }, { status: 422 });
    }
    try {
      const timeline = await buildAreaTimeline(region.id, polygon, region.source ?? dataset.source, request.signal);
      if (!timeline) return NextResponse.json({ error: 'Drawn-area timelines are available for Assam and California.' }, { status: 404 });
      return NextResponse.json(timeline);
    } catch (error) {
      if (request.signal.aborted) return new Response(null, { status: 408 });
      console.error('Unable to compute drawn-area timeline', error);
      return NextResponse.json({ error: 'The area timeline could not be calculated. Try again.' }, { status: 503 });
    }
  }
  const exportKind = searchParams.get('kind') ?? 'activity';
  if (resource === 'export' && !['activity', 'hotspots', 'validation'].includes(exportKind)) {
    return NextResponse.json({ error: 'Unknown export.' }, { status: 400 });
  }
  if (resource === 'export' && exportKind === 'validation') {
    const platform = searchParams.get('platform') ?? 'modis';
    if (!Object.hasOwn(series.models, platform)) return NextResponse.json({ error: 'Calibration evidence is unavailable.' }, { status: 404 });
    const source = region.source ?? dataset.source;
    return download(`firechronicle-${region.id}-${platform}-validation`, csv([
      ['region', 'platform', 'month_utc', 'suomi_npp_observed_grid_cell_days', 'unadjusted_grid_cell_days', 'estimated_grid_cell_days', 'source_url'],
      ...series.models[platform].predictions.map((row) => [region.name, platform, row.month, row.reference, row.unadjusted, row.predicted, source.url]),
    ]));
  }
  if (resource === 'hotspots' || (resource === 'export' && exportKind === 'hotspots')) {
    const platform = searchParams.get('platform');
    const daylight = searchParams.get('daynight');
    const day = searchParams.get('day');
    const polygonText = searchParams.get('polygon');
    const polygon = polygonText === null ? null : readPolygon(polygonText);
    if (polygonText !== null && !polygon) return NextResponse.json({ error: 'Provide a simple polygon with 3 to 40 distinct points.' }, { status: 400 });
    const month = searchParams.get('month');
    const header = ['region', 'acq_date_utc', 'acq_time_utc', 'latitude', 'longitude', 'satellite', 'daynight', 'confidence', 'frp_mw', 'version', 'data_source', 'source_url'];
    const name = `firechronicle-${region.id}-hotspots${month ? `-${month}` : ''}${polygon ? '-selection' : ''}`;
    if (month !== null) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || (day && !/^\d{4}-\d{2}-\d{2}$/.test(day))) {
        return NextResponse.json({ error: 'Choose a valid archive month and date.' }, { status: 400 });
      }
      const index = await loadHotspotIndex();
      const metadata = index[region.id]?.[month];
      if (!metadata) return NextResponse.json({ error: 'Standard hotspot records are unavailable for this region and month.' }, { status: 404 });
      const buffer = await loadHotspotMonth(region.id, month, metadata);
      const records = filterArchive(buffer, month, platform, daylight, day, polygon);
      if (resource === 'hotspots') return NextResponse.json(summarizeHotspots(records,
        Object.fromEntries(Object.entries(metadata.coverageDays).filter(([p]) => !platform || p === platform))));

      const source = region.source ?? dataset.source;
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(controller) { controller.enqueue(encoder.encode(csv([header]))); },
        pull(controller) {
          const lines = [];
          while (lines.length < 1024) {
            const value = records.next();
            if (value.done) break;
            const p = value.value.point;
            lines.push([region.name, p.day, p.time, p.lat.toFixed(6), p.lon.toFixed(6), p.platform, p.daynight, p.confidence,
              p.frp?.toFixed(2), p.version, source.label, source.url]);
          }
          if (lines.length) controller.enqueue(encoder.encode(csv(lines)));
          else controller.close();
        },
      });
      return new Response(body, { headers: { 'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${name}.csv"` } });
    }

    const points = series.hotspots.filter((p) => (!platform || p.platform === platform) && (!daylight || p.daynight === daylight) &&
      (!day || p.day === day) && (!polygon || containsPoint(polygon, p.lon, p.lat)));
    if (resource === 'hotspots') return NextResponse.json(summarizeHotspots(points.map((point) => ({ point }))));
    return download(name, csv([header,
      ...points.map((p) => [region.name, p.day, p.time, p.lat, p.lon, p.platform, p.daynight, p.confidence, p.frp, p.version, 'NASA FIRMS NRT', 'https://firms.modaps.eosdis.nasa.gov/content/active_fire/']),
    ]));
  }

  const result = summarize(dataset, region, Number(fromText), Number(toText));
  if (resource === 'calendar') return NextResponse.json({ ...result, method: dataset.methodVersion });
  if (resource === 'activity') return NextResponse.json({ region: region.id, months: result.months });
  if (resource === 'anomalies') return NextResponse.json({ region: region.id, baselineYears: result.baselineYears,
    months: result.months.map(({ month, comparison }) => ({ month, comparison })) });
  if (resource === 'seasonality') return NextResponse.json({ region: region.id, baselineYears: result.baselineYears, medians: result.seasons });
  return download(`firechronicle-${region.id}-${fromText}-${toText}`, csv([
    ['region', 'month_utc', 'viirs_equivalent_active_cell_days', 'status', 'platform', 'calibration_factor', 'calibration_holdout_abs_error_p90', 'same_month_median', 'change_percent', 'percentile', 'baseline_sample_size', 'method', 'data_source', 'source_url', 'source_archive_days', 'source_unadjusted_cell_days', 'source_detections'],
    ...result.months.map((row) => [region.name, row.month, row.activity, row.status, row.source, row.factor,
      row.status === 'calibrated' && row.source ? result.models[row.source]?.errorP90 : null,
      row.comparison?.median, row.comparison?.change, row.comparison?.percentile, row.comparison?.years,
      dataset.methodVersion, result.source.label, result.source.url,
      row.source ? new Date(Date.UTC(Number(row.month.slice(0, 4)), Number(row.month.slice(5)), 0)).getUTCDate() : null,
      row.source ? row.sensors[row.source]?.active : null, row.source ? row.sensors[row.source]?.detections : null]),
  ]));
}
