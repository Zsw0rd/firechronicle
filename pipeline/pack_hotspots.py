"""Package standard FIRMS detections into compressed region-month records for the map API."""

import argparse
import gzip
import hashlib
import struct
from collections import defaultdict
from pathlib import Path

import duckdb
from shapely.geometry import shape

from pipeline.build import ROOT, download, read_json, write_json
from pipeline.expand import archive_coverage, SATELLITES

RECORD = struct.Struct('<ffhhBHBBf')
PLATFORMS = list(SATELLITES)
CONFIDENCE = {'nominal': 0, 'high': 1}


def package_region(connection, region, paths, coverage, output):
    geometry = shape(region['geometry'])
    west, south, east, north = geometry.bounds
    rows = connection.execute('''
        WITH candidates AS (
            SELECT date, time, lat, lon, satellite, max(daynight) AS daynight, max(confidence) AS confidence,
                   max(frp) AS frp
            FROM read_parquet(?)
            WHERE quality = 'sp' AND confidence IN ('nominal', 'high') AND satellite IN (SELECT unnest(?))
              AND lon BETWEEN ? AND ? AND lat BETWEEN ? AND ?
              AND (satellite NOT IN ('Terra', 'Aqua') OR type IS NULL OR type = 0)
              AND ST_Contains(ST_GeomFromWKB(?), ST_Point(lon, lat))
            GROUP BY date, time, lat, lon, satellite
        ), projected AS (
            SELECT *, ST_Transform(ST_Point(lon, lat), 'EPSG:4326', 'EPSG:6933', true) AS point FROM candidates
        )
        SELECT date::VARCHAR, time, lat, lon, satellite, daynight, confidence, frp,
            floor(ST_X(point)/1000)::SMALLINT, floor(ST_Y(point)/1000)::SMALLINT
        FROM projected ORDER BY date, time, lat, lon, satellite
    ''', [paths, list(SATELLITES.values()), west, east, south, north, geometry.wkb])
    sat_ids = {label: platform for platform, label in SATELLITES.items()}
    folder = output / region['id']
    folder.mkdir(parents=True, exist_ok=True)
    available = defaultdict(lambda: defaultdict(int))
    for platform, dates in coverage.items():
        for day in dates:
            available[day[:7]][platform] += 1
    metadata = {}
    current = None
    payload = bytearray()
    total = 0

    def write_month(month):
        target = folder / f'{month}.bin.gz'
        temp = target.with_suffix('.tmp')
        temp.write_bytes(gzip.compress(payload, compresslevel=6, mtime=0))
        temp.replace(target)
        metadata[month]['points'] = len(payload) // RECORD.size

    for month, days in sorted(available.items()):
        metadata[month] = {'coverageDays': dict(sorted(days.items())), 'points': 0}

    while batch := rows.fetchmany(32768):
        for day, time, lat, lon, satellite, light, confidence, frp, x, y in batch:
            platform = sat_ids[satellite]
            if day not in coverage[platform]:
                continue
            month = day[:7]
            if current is not None and current != month:
                write_month(current)
                payload.clear()
            current = month
            payload.extend(RECORD.pack(lat, lon, x, y, int(day[-2:]), time, PLATFORMS.index(platform),
                                       CONFIDENCE[confidence] * 2 + (light == 'D'), frp if frp is not None else -1))
            total += 1
    if current is not None:
        write_month(current)
    print(f"{region['name']}: {total:,} points over {len(metadata)} months", flush=True)
    return metadata


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--raw', type=Path, default=ROOT / 'data/raw/fire-harmony')
    parser.add_argument('--output', type=Path, default=ROOT / 'data/hotspot-archive')
    args = parser.parse_args()
    dataset = read_json(ROOT / 'data/firechronicle.json')
    expansion = dataset['expansion']
    config = read_json(ROOT / 'data/expansion.json')
    coverage = archive_coverage(expansion['windows'], defaultdict(set, {key: set(days) for key, days in expansion['missingDates'].items()}))
    connection = duckdb.connect()
    connection.execute('INSTALL spatial')
    connection.execute('LOAD spatial')
    output = {}
    for region in dataset['regions']:
        if region['id'] not in expansion['tiles']:
            continue
        paths = []
        for tile in expansion['tiles'][region['id']]:
            path = download(config['archive']['download'] + '/' + tile['file'], args.raw / Path(tile['file']).name)
            with path.open('rb') as source:
                if hashlib.file_digest(source, 'sha256').hexdigest() != tile['sha256']:
                    raise ValueError(f'Archive checksum mismatch for {path.name}')
            paths.append(str(path))
        output[region['id']] = package_region(connection, region, paths, coverage, args.output)
    write_json(args.output / 'index.json', {'version': 1, 'regions': output})


if __name__ == '__main__':
    main()
