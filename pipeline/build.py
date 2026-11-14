"""Build the regional FireChronicle dataset from FIRMS CSV files."""

import argparse
import calendar
import csv
import hashlib
import itertools
import json
import math
import re
import shutil
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from statistics import mean
from urllib.request import urlopen

from pyproj import Transformer
from shapely import contains_xy, prepare
from shapely.geometry import box, mapping, shape

ROOT = Path(__file__).resolve().parents[1]
MAP_ROOT = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/'
TRANSFORMER = Transformer.from_crs(4326, 6933, always_xy=True)
PLATFORMS = {'t': 'terra', 'terra': 'terra', 'a': 'aqua', 'aqua': 'aqua',
             'n': 'snpp', 'snpp': 'snpp', 'suomi npp': 'snpp', 'npp': 'snpp',
             'n20': 'noaa20', 'noaa-20': 'noaa20', 'j1': 'noaa20',
             'n21': 'noaa21', 'noaa-21': 'noaa21', 'j2': 'noaa21'}
SENSORS = {'snpp': ('snpp',), 'modis': ('terra', 'aqua'), 'terra': ('terra',),
           'aqua': ('aqua',), 'noaa20': ('noaa20',), 'noaa21': ('noaa21',)}
REFERENCE = 'snpp'
HISTORY_PRIORITY = ('snpp', 'noaa20', 'noaa21', 'modis', 'terra', 'aqua')


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + '.tmp')
    temp.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n', encoding='utf-8')
    temp.replace(path)


def download(url, path, refresh=False):
    if path.is_file() and not refresh:
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + '.part')
    with urlopen(url, timeout=60) as response, temp.open('wb') as file:
        shutil.copyfileobj(response, file)
    temp.replace(path)
    return path


def geography(config, raw):
    urls = {scale: MAP_ROOT + f'ne_{scale}_admin_0_countries.geojson' for scale in ('50m', '110m')}
    with ThreadPoolExecutor() as pool:
        downloads = {scale: pool.submit(download, url, raw / f'world-{scale}.geojson') for scale, url in urls.items()}
        fine, world = (read_json(downloads[scale].result()) for scale in ('50m', '110m'))
    countries = {f['properties']['ADM0_A3']: f for f in fine['features']}
    regions = []
    for region in config:
        geometry = shape(region['geometry'] if 'geometry' in region else countries[region['country']]['geometry'])
        if 'clip' in region:
            geometry = geometry.intersection(box(*region['clip']))
        if geometry.is_empty or not geometry.is_valid or geometry.geom_type not in ('Polygon', 'MultiPolygon'):
            raise ValueError(f"Invalid area geometry for {region['id']}")
        prepare(geometry)
        metadata = {key: region[key] for key in ('id', 'name', 'location')}
        location = geometry.representative_point()
        metadata.update(bounds=geometry.bounds, center=(location.x, location.y), geometry=mapping(geometry))
        regions.append((metadata, geometry))
    for feature in world['features']:
        feature['properties'] = {'name': feature['properties']['ADMIN']}
    return regions, world


def add_dates(index, key, start, end):
    first, last = date.fromisoformat(start), date.fromisoformat(end)
    if first > last:
        raise ValueError(f'Invalid archive window {start} through {end}')
    index[key].update((first + timedelta(days=i)).isoformat() for i in range((last - first).days + 1))


def ingest(source, path, regions, shared_seen):
    counts = {metadata['id']: defaultdict(Counter) for metadata, _ in regions}
    cells = {metadata['id']: defaultdict(set) for metadata, _ in regions}
    points = {metadata['id']: [] for metadata, _ in regions}
    stats = Counter()
    seen = set()
    timestamps = set()
    recent = source['kind'] == 'recent'
    boundaries = [(m['id'], m['bounds'], g) for m, g in regions]

    with path.open(encoding='utf-8-sig', newline='') as file:
        rows = csv.DictReader(file)
        required = {'latitude', 'longitude', 'acq_date', 'acq_time', 'satellite', 'confidence', 'version', 'daynight'}
        if not required <= set(rows.fieldnames or []):
            raise ValueError(f'{path.name} is missing required FIRMS headers')
        for row in rows:
            stats['rows'] += 1
            day = row['acq_date']
            if not recent and not source['start'] <= day <= source['end']:
                continue
            platform = PLATFORMS.get((row['satellite'] or '').strip().lower())
            if platform not in source['platforms']:
                stats['otherPlatform'] += 1
                continue
            try:
                lat, lon = float(row['latitude']), float(row['longitude'])
                utc_time = (row['acq_time'] or '').strip().zfill(4)
                if not (-90 <= lat <= 90 and -180 <= lon <= 180 and utc_time.isdecimal()
                        and len(utc_time) == 4 and int(utc_time[:2]) < 24 and int(utc_time[2:]) < 60):
                    raise ValueError('Invalid coordinates or acquisition time')
                date.fromisoformat(day)
            except (TypeError, ValueError):
                stats['malformed'] += 1
                continue
            if recent:
                timestamps.add(day)
            candidates = [(key, geometry) for key, (west, south, east, north), geometry in boundaries
                          if west <= lon <= east and south <= lat <= north]
            if not candidates:
                continue
            if not recent and 'nrt' in row['version'].lower():
                stats['provisionalExcluded'] += 1
                continue
            confidence = row['confidence'].strip().lower()
            accepted = (confidence.isdecimal() and 30 <= int(confidence) <= 100 if platform in ('terra', 'aqua')
                        else confidence in ('n', 'h', 'nominal', 'high'))
            if not accepted:
                stats['confidenceExcluded'] += 1
                continue
            # MODIS type codes are stable. The mirrored VIIRS extracts lack type and NASA documents a C2 type bug.
            if platform in ('terra', 'aqua') and (row.get('type') or '').strip() in ('1', '2', '3'):
                stats['nonVegetationExcluded'] += 1
                continue
            matching = [key for key, geometry in candidates if contains_xy(geometry, lon, lat)]
            if not matching:
                continue
            identity = (platform, day, utc_time, lat, lon)
            external = shared_seen.get((source['kind'], platform))
            if identity in seen or (external is not None and identity in external):
                stats['duplicates'] += 1
                continue
            seen.add(identity)
            if external is not None:
                external.add(identity)
            x, y = TRANSFORMER.transform(lon, lat)
            cell = (math.floor(x / 1000), math.floor(y / 1000))
            for key in matching:
                counts[key][day][platform] += 1
                cells[key][day, platform].add(cell)
                if recent:
                    try:
                        frp = float(row.get('frp') or 'nan')
                    except ValueError:
                        frp = math.nan
                    points[key].append({'lat': lat, 'lon': lon, 'day': day, 'time': utc_time,
                                        'platform': platform, 'daynight': row['daynight'], 'confidence': confidence,
                                        'version': row['version'], 'frp': frp if math.isfinite(frp) else None})
    stats['accepted'] = len(seen)
    return counts, cells, points, stats, sorted(timestamps)


def daily_values(dates, coverage, counts, cells):
    result = {}
    for day in dates:
        result[day] = {}
        for sensor, platforms in SENSORS.items():
            if all(day in coverage[platform] for platform in platforms):
                active = set().union(*(cells.get((day, platform), ()) for platform in platforms))
                result[day][sensor] = {'active': len(active), 'detections': sum(counts.get(day, {}).get(p, 0) for p in platforms)}
    return result


def aggregate(daily):
    months = defaultdict(list)
    for day, sensors in sorted(daily.items()):
        months[day[:7]].append(sensors)
    return {month: {sensor: {field: sum(day[sensor][field] for day in days) for field in ('active', 'detections')}
                    for sensor in SENSORS if len(days) == calendar.monthrange(int(month[:4]), int(month[5:]))[1]
                    and all(sensor in day for day in days)} for month, days in months.items()}


def train(pairs):
    total = sum(x for _, x, _ in pairs)
    if len({month[:4] for month, _, _ in pairs}) < 2 or not total:
        return None
    pooled = sum(y for _, _, y in pairs) / total
    by_month = defaultdict(list)
    for month, x, y in pairs:
        by_month[month[5:]].append((x, y))
    factors = {}
    for month, values in by_month.items():
        support = sum(x for x, _ in values)
        if len(values) >= 3 and support:
            # Pool with the equivalent of one average season observation to stabilize sparse months.
            prior_count = support / len(values)
            factors[month] = (sum(y for _, y in values) + pooled * prior_count) / (support + prior_count)
    return {'pooled': pooled, 'byMonth': factors, 'trainingMonths': len(pairs)}


def factor(model, month):
    return model['byMonth'].get(month[5:], model['pooled'])


def validate(months, sensor):
    pairs = [(month, values[sensor]['active'], values[REFERENCE]['active']) for month, values in months.items()
             if sensor in values and REFERENCE in values]
    years = sorted({month[:4] for month, _, _ in pairs})
    model = train(pairs)
    if len(years) < 3 or model is None:
        return None
    folds = []
    predictions = []
    adjusted_errors = []
    for year in years:
        training = train([pair for pair in pairs if pair[0][:4] != year])
        if training is None:
            return None
        held_out = [(month, x, y) for month, x, y in pairs if month[:4] == year]
        errors = [(abs(x - y), abs(x * factor(training, month) - y)) for month, x, y in held_out]
        adjusted_errors.extend(adjusted for _, adjusted in errors)
        predictions.extend({'month': month, 'reference': y, 'unadjusted': x,
                            'predicted': round(x * factor(training, month), 2)} for month, x, y in held_out)
        folds.append({'year': int(year), 'months': len(errors), 'rawMae': mean(a for a, _ in errors),
                      'adjustedMae': mean(b for _, b in errors)})
    total = sum(fold['months'] for fold in folds)
    raw = sum(fold['rawMae'] * fold['months'] for fold in folds) / total
    adjusted = sum(fold['adjustedMae'] * fold['months'] for fold in folds) / total
    p90 = sorted(adjusted_errors)[math.ceil(total * 0.90) - 1]
    return {**model, 'rawMae': raw, 'adjustedMae': adjusted, 'errorP90': math.ceil(p90), 'accepted': adjusted < raw,
            'folds': folds, 'predictions': predictions}


def render_history(daily, archive_bounds):
    months = aggregate(daily)
    models = {sensor: model for sensor in SENSORS if sensor != REFERENCE and (model := validate(months, sensor))}
    timeline = []
    for month, values in months.items():
        source = next((sensor for sensor in HISTORY_PRIORITY if sensor in values and
                       (sensor == REFERENCE or models.get(sensor, {}).get('accepted'))), None)
        if source is None:
            timeline.append({'month': month, 'activity': None, 'source': None,
                             'status': 'incomplete' if archive_bounds[0][:7] == month or archive_bounds[1][:7] == month else 'unavailable',
                             'sensors': values, 'factor': None})
            continue
        scale = 1 if source == REFERENCE else factor(models[source], month)
        timeline.append({'month': month, 'activity': round(values[source]['active'] * scale, 2),
                         'source': source, 'status': 'observed' if source == REFERENCE else 'calibrated',
                         'sensors': values, 'factor': scale})
    return timeline, models


def make_dataset(manifest, regions, paths):
    coverage = defaultdict(lambda: defaultdict(set))
    counts = defaultdict(lambda: defaultdict(lambda: defaultdict(Counter)))
    cells = defaultdict(lambda: defaultdict(lambda: defaultdict(set)))
    hotspots = defaultdict(dict)
    evidence = []
    appearances = Counter((source['kind'], platform) for source in manifest['inputs'] for platform in source['platforms'])
    shared_seen = {key: set() for key, count in appearances.items() if count > 1}
    for source, path in zip(manifest['inputs'], paths, strict=True):
        kind = source['kind']
        source_counts, source_cells, points, stats, timestamps = ingest(source, path, regions, shared_seen)
        if kind == 'archive':
            for platform in source['platforms']:
                add_dates(coverage[kind], platform, source['start'], source['end'])
        elif timestamps:
            # Boundary days can straddle rolling-feed cutoffs. Keep their detections for the map only.
            for platform in source['platforms']:
                coverage[kind][platform].update(timestamps[1:-1])
        for metadata, _ in regions:
            key = metadata['id']
            for day, platform_counts in source_counts[key].items():
                counts[kind][key][day].update(platform_counts)
            for identity, occupied in source_cells[key].items():
                cells[kind][key][identity].update(occupied)
            for point in points[key]:
                identity = tuple(point[field] for field in ('platform', 'day', 'time', 'lat', 'lon'))
                hotspots[key][identity] = point
        with path.open('rb') as file:
            digest = hashlib.file_digest(file, 'sha256').hexdigest()
        evidence.append({**source, 'sha256': digest, 'counts': dict(stats),
                         'firstFeedDay': timestamps[0] if timestamps else None,
                         'lastFeedDay': timestamps[-1] if timestamps else None})
        print(f"{path.name}: {stats['accepted']:,} accepted detections", flush=True)

    archive_days = sorted(set().union(*coverage['archive'].values()))
    recent_days = sorted(set().union(*coverage['recent'].values()))
    if not archive_days:
        raise ValueError('The manifest requires at least one science-quality archive window')
    first, last = date.fromisoformat(archive_days[0]), date.fromisoformat(archive_days[-1])
    date_range = [(first + timedelta(days=i)).isoformat() for i in range((last - first).days + 1)]
    output = {}
    for metadata, _ in regions:
        key = metadata['id']
        archive = daily_values(date_range, coverage['archive'], counts['archive'][key], cells['archive'][key])
        recent = daily_values(recent_days, coverage['recent'], counts['recent'][key], cells['recent'][key])
        months, models = render_history(archive, (archive_days[0], archive_days[-1]))
        output[key] = {'months': months, 'models': models, 'recent': recent,
                       'hotspots': sorted(hotspots[key].values(), key=lambda p: (p['day'], p['time']), reverse=True),
                       'daily': {day: {sensor: data['active'] for sensor, data in values.items()} for day, values in archive.items()}}
    return {'schemaVersion': 1, 'methodVersion': 'grid-1km-ratio-v1',
            'generatedAt': datetime.now(timezone.utc).isoformat(), 'archiveStart': archive_days[0],
            'archiveEnd': archive_days[-1], 'source': {'label': manifest['label'], 'url': manifest['url']},
            'inputs': evidence, 'regions': [metadata for metadata, _ in regions], 'series': output}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest', type=Path, default=ROOT / 'data/archive-sources.json')
    parser.add_argument('--regions', type=Path, default=ROOT / 'data/regions.json')
    parser.add_argument('--raw', type=Path, default=ROOT / 'data/raw')
    parser.add_argument('--output', type=Path, default=ROOT / 'data/firechronicle.json')
    parser.add_argument('--refresh-recent', action='store_true')
    args = parser.parse_args()
    manifest = read_json(args.manifest)
    region_config = read_json(args.regions)
    if not region_config or len({r['id'] for r in region_config}) != len(region_config):
        parser.error('Provide at least one region with a unique ID')
    regions, world = geography(region_config, args.raw)
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = []
        for source in manifest['inputs']:
            if 'file' in source:
                futures.append(pool.submit(lambda path: path, args.manifest.parent / source['file']))
            else:
                key = hashlib.sha256(source['url'].encode()).hexdigest()[:12]
                name = re.sub(r'[^A-Za-z0-9._-]', '_', source['url'].split('/')[-1])
                path = args.raw / f'{key}-{name}'
                futures.append(pool.submit(download, source['url'], path, args.refresh_recent and source['kind'] == 'recent'))
        paths = [future.result() for future in futures]
    result = make_dataset(manifest, regions, paths)
    write_json(args.output, result)
    write_json(ROOT / 'public/world.json', world)
    print(f'Wrote {args.output}', flush=True)


if __name__ == '__main__':
    main()
