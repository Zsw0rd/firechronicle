"""Regrid the pinned Fire Harmony FIRMS point archive for Assam and California."""

import argparse
import hashlib
import json
import os
import re
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import quote
from urllib.request import Request, urlopen

from shapely.geometry import mapping, shape

from pipeline.build import (MAP_ROOT, ROOT, SENSORS, add_dates, daily_values, download, geography,
                            ingest, read_json, render_history, write_json)

MISSING_URL = 'https://firms.modaps.eosdis.nasa.gov/api/missing_data/?action=fetch_data'
SATELLITES = {'terra': 'Terra', 'aqua': 'Aqua', 'snpp': 'Suomi-NPP', 'noaa20': 'NOAA-20'}
FIRMS_NAMES = {'Terra (MODIS)': 'terra', 'Aqua (MODIS)': 'aqua', 'Suomi NPP (VIIRS)': 'snpp',
               'NOAA-20 (VIIRS)': 'noaa20', 'NOAA-21 (VIIRS)': 'noaa21'}


def missing_days(raw):
    cache = raw / 'firms-missing.json'
    if not cache.exists():
        request = Request(MISSING_URL, headers={'X-Requested-With': 'XMLHttpRequest'})
        with urlopen(request, timeout=20) as response:
            write_json(cache, json.load(response))
    payload = read_json(cache)
    result = defaultdict(set)
    # FIRMS returns HTML table cells in JSON. Each row begins with the standard-product date and sensor.
    for row in re.findall(r'<tr[^>]*>(.*?)</tr>', payload.get('html', ''), re.S):
        cells = re.findall(r'<td[^>]*>\s*(.*?)\s*</td>', row, re.S)
        if len(cells) == 4 and cells[1] in FIRMS_NAMES:
            result[FIRMS_NAMES[cells[1]]].add(date.fromisoformat(cells[0]).isoformat())
    if not payload.get('success') or not result:
        raise ValueError('NASA FIRMS missing-data response contained no standard-product dates')
    return result


def archive_coverage(windows, missing):
    coverage = defaultdict(set)
    for platform, (start, end) in windows.items():
        add_dates(coverage, platform, start, end)
        coverage[platform].difference_update(missing[platform])
    return coverage


def archive_daily(connection, paths, geometry, coverage):
    connection.execute('DROP TABLE IF EXISTS regional_cells')
    connection.execute('''
        CREATE TEMP TABLE regional_cells AS
        WITH candidates AS (
            SELECT DISTINCT date, time, lat, lon, CASE satellite
                WHEN 'Terra' THEN 'terra' WHEN 'Aqua' THEN 'aqua' WHEN 'Suomi-NPP' THEN 'snpp'
                WHEN 'NOAA-20' THEN 'noaa20' END AS platform
            FROM read_parquet(?)
            WHERE quality = 'sp' AND confidence IN ('nominal', 'high')
              AND lon BETWEEN ? AND ? AND lat BETWEEN ? AND ?
              AND (satellite NOT IN ('Terra', 'Aqua') OR type IS NULL OR type = 0)
              AND ST_Contains(ST_GeomFromWKB(?), ST_Point(lon, lat))
        ), projected AS (
            SELECT date, platform, ST_Transform(ST_Point(lon, lat), 'EPSG:4326', 'EPSG:6933', true) AS p
            FROM candidates WHERE platform IS NOT NULL
        )
        SELECT date, platform, floor(ST_X(p)/1000)::INTEGER AS x, floor(ST_Y(p)/1000)::INTEGER AS y,
               count(*) AS detections
        FROM projected GROUP BY ALL
    ''', [paths, geometry.bounds[0], geometry.bounds[2], geometry.bounds[1], geometry.bounds[3], geometry.wkb])
    nonempty = [days for days in coverage.values() if days]
    first, last = min(map(min, nonempty)), max(map(max, nonempty))
    origin = date.fromisoformat(first)
    daily = {(origin + timedelta(days=i)).isoformat(): {} for i in range((date.fromisoformat(last) - origin).days + 1)}
    for sensor, platforms in SENSORS.items():
        rows = connection.execute('''
            SELECT date, count(DISTINCT (x, y)) AS active, sum(detections)::BIGINT
            FROM regional_cells WHERE platform IN (SELECT unnest(?)) GROUP BY date
        ''', [list(platforms)]).fetchall()
        counts = {day.isoformat(): {'active': active, 'detections': detections} for day, active, detections in rows}
        for day in set.intersection(*(coverage.get(p, set()) for p in platforms)):
            daily[day][sensor] = counts.get(day, {'active': 0, 'detections': 0})
    return daily, first, last


def recent_by_region(regions, raw, refresh=False):
    sources = [source for source in read_json(ROOT / 'data/archive-sources.json')['inputs'] if source['kind'] == 'recent']
    counts = defaultdict(lambda: defaultdict(dict))
    cells = defaultdict(dict)
    coverage = defaultdict(set)
    hotspots = defaultdict(list)
    evidence = []
    for source in sources:
        url = source['url']
        cache = raw / f"{hashlib.sha256(url.encode()).hexdigest()[:12]}-{url.rsplit('/', 1)[1]}"
        path = download(url, cache, refresh)
        source_count, source_cells, points, stats, dates = ingest(source, path, regions, {})
        if len(dates) < 3:
            raise ValueError(f'{cache.name} has no complete rolling-feed days')
        for platform in source['platforms']:
            coverage[platform].update(dates[1:-1])
        for metadata, _ in regions:
            key = metadata['id']
            for day, platforms in source_count[key].items():
                counts[key][day].update(platforms)
            cells[key].update(source_cells[key])
            hotspots[key].extend(points[key])
        with path.open('rb') as file:
            digest = hashlib.file_digest(file, 'sha256').hexdigest()
        evidence.append({**source, 'sha256': digest, 'counts': dict(stats), 'firstFeedDay': dates[0], 'lastFeedDay': dates[-1]})
    available = sorted(set.union(*coverage.values()))
    return {m['id']: {'recent': daily_values(available, coverage, counts[m['id']], cells[m['id']]),
                     'hotspots': sorted(hotspots[m['id']], key=lambda p: (p['day'], p['time']), reverse=True)}
            for m, _ in regions}, evidence


def retain_recent_month(series, replacement):
    latest = max(replacement, default='')[:7]
    retained = {}
    for snapshot in (series.get('recentMonth', {}), series.get('recent', {}), replacement):
        for day, platforms in snapshot.items():
            if latest and day.startswith(latest):
                retained.setdefault(day, {}).update(platforms)
    return retained


def backfill_month(month, region, key):
    latest = date.fromisoformat(max(month))
    first = latest.replace(day=1)
    bounds = ','.join(str(round(value, 6)) for value in region[0]['bounds'])
    for platform in ('noaa20', 'noaa21'):
        missing = [first + timedelta(days=i) for i in range(latest.day)
                   if platform not in month.get((first + timedelta(days=i)).isoformat(), {})]
        with TemporaryDirectory() as directory:
            path = Path(directory) / 'backfill.csv'
            while missing:
                start = missing[0]
                chunk = [day for day in missing if day < start + timedelta(days=5)]
                missing = missing[len(chunk):]
                days = (chunk[-1] - start).days + 1
                source = f'VIIRS_{platform.upper()}_NRT'
                url = f'https://firms.modaps.eosdis.nasa.gov/api/area/csv/{quote(key, safe="")}/{source}/{bounds}/{days}/{start}'
                try:
                    with urlopen(url, timeout=15) as response:
                        path.write_bytes(response.read(16 * 1024 * 1024 + 1))
                    if path.stat().st_size > 16 * 1024 * 1024:
                        raise ValueError('FIRMS response exceeded the backfill size limit')
                    counts, cells, _, _, dates = ingest({'kind': 'recent', 'platforms': [platform]}, path, [region], {})
                except (OSError, ValueError):
                    print(f'FIRMS backfill unavailable for {region[0]["id"]}, {platform}, {start}', flush=True)
                    continue
                wanted = {day.isoformat() for day in chunk}.intersection(dates)
                coverage = defaultdict(set, {platform: wanted})
                name = region[0]['id']
                for day, values in daily_values(wanted, coverage, counts[name], cells[name]).items():
                    month.setdefault(day, {}).update(values)


def refresh_recent(output, raw):
    data = read_json(output)
    regions = [(region, shape(region['geometry'])) for region in data['regions']]
    recent, evidence = recent_by_region(regions, raw, refresh=True)
    last_allowed = datetime.now(timezone.utc).date() - timedelta(days=1)
    if any(date.fromisoformat(item['lastFeedDay']) < last_allowed for item in evidence):
        raise ValueError('A FIRMS rolling feed is older than the expected snapshot window')
    for key, value in recent.items():
        series = data['series'][key]
        series['recentMonth'] = retain_recent_month(series, value['recent'])
        series.update(value)
    map_key = os.environ.get('FIRMS_MAP_KEY')
    if map_key:
        for region in regions:
            month = data['series'][region[0]['id']]['recentMonth']
            if month:
                backfill_month(month, region, map_key)
    data['recentInputs'] = evidence
    data['recentUpdatedAt'] = datetime.now(timezone.utc).isoformat()
    write_json(output, data)


def expand(args):
    import duckdb
    import h3

    config = read_json(args.config)
    archive = config['archive']
    archive_cache = args.raw / 'fire-harmony'
    geometry_path = download(MAP_ROOT + 'ne_10m_admin_1_states_provinces.geojson', args.raw / 'admin1-10m.geojson')
    boundaries = {f['properties']['iso_3166_2']: f['geometry'] for f in read_json(geometry_path)['features']}
    definitions = [{**region, 'geometry': boundaries[region['admin1']]} for region in config['regions']]
    regions, _ = geography(definitions, args.raw)
    index = read_json(download(archive['download'] + '/index.json', archive_cache / 'index.json'))['regions']
    citation = {field: archive[field] for field in ('label', 'url', 'license')}
    missing = missing_days(args.raw)
    coverage = archive_coverage(config['standardWindows'], missing)
    connection = duckdb.connect()
    connection.execute('INSTALL spatial')
    connection.execute('LOAD spatial')
    base = read_json(args.pilot)
    replaced = {region['id'] for region in definitions}
    base['regions'] = [region for region in base['regions'] if region['id'] not in replaced]
    all_regions = [(region, shape(region['geometry'])) for region in base['regions']] + regions
    recent, recent_inputs = recent_by_region(all_regions, args.raw)
    region_tiles = {}
    for region, geometry in regions:
        cell_ids = set(h3.h3shape_to_cells_experimental(h3.geo_to_h3shape(mapping(geometry)), 1, 'overlap'))
        files = sorted({index[cell]['file'] for cell in cell_ids if cell in index})
        if not files:
            raise ValueError(f"No archive tiles intersect {region['name']}")
        with ThreadPoolExecutor(max_workers=6) as pool:
            paths = list(pool.map(lambda file: str(download(f"{archive['download']}/{file}", archive_cache / Path(file).name)), files))
        region_tiles[region['id']] = []
        for file, path in zip(files, paths, strict=True):
            with Path(path).open('rb') as input:
                region_tiles[region['id']].append({'file': file, 'sha256': hashlib.file_digest(input, 'sha256').hexdigest()})
        print(f"{region['name']}: processing {len(paths)} archive tiles", flush=True)
        daily, first, last = archive_daily(connection, paths, geometry, coverage)
        months, models = render_history(daily, (first, last))
        region.update(source=citation, archiveStart=first, archiveEnd=last)
        base['regions'].append(region)
        base['series'][region['id']] = {'months': months, 'models': models, **recent[region['id']],
                                       'daily': {day: {sensor: values['active'] for sensor, values in sensors.items()}
                                                 for day, sensors in daily.items()}}
        print(f"{region['name']}: {sum(m['status'] == 'calibrated' for m in months)} calibrated months", flush=True)
    base['recentInputs'] = recent_inputs
    for key, value in recent.items():
        base['series'][key].update(value)
    base['expansion'] = {'archive': citation, 'windows': config['standardWindows'], 'missingDataUrl': MISSING_URL,
                         'missingDates': {key: sorted(days) for key, days in missing.items()}, 'tiles': region_tiles}
    base['generatedAt'] = datetime.now(timezone.utc).isoformat()
    write_json(args.output, base)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', type=Path, default=ROOT / 'data/expansion.json')
    parser.add_argument('--pilot', type=Path, default=ROOT / 'data/firechronicle.json')
    parser.add_argument('--raw', type=Path, default=ROOT / 'data/raw')
    parser.add_argument('--output', type=Path, default=ROOT / 'data/firechronicle.json')
    parser.add_argument('--refresh-recent-only', action='store_true')
    args = parser.parse_args()
    if args.refresh_recent_only:
        refresh_recent(args.output, args.raw)
    else:
        expand(args)


if __name__ == '__main__':
    main()
