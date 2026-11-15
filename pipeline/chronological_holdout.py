"""Measure how regional calibration performs on later overlap months."""

import argparse
import csv
import sys
import json
from statistics import mean

from pipeline.build import ROOT, factor, read_json, train


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--from-month', default='2023-01', help='First held-out month, YYYY-MM')
    parser.add_argument('--to-month', default='2025-06', help='Last held-out month, YYYY-MM')
    parser.add_argument('--json', action='store_true', help='Emit the dashboard validation dataset')
    args = parser.parse_args()
    dataset = read_json(ROOT / 'data/firechronicle.json')
    output = csv.writer(sys.stdout, lineterminator='\n')
    header = ['region', 'sensor', 'training_months', 'test_months', 'raw_mae', 'adjusted_mae', 'raw_bias', 'adjusted_bias']
    if not args.json:
        output.writerow(header)
    results = {}

    for region, series in dataset['series'].items():
        for sensor in ('modis', 'noaa20', 'noaa21'):
            pairs = [(row['month'], row['sensors'][sensor]['active'], row['sensors']['snpp']['active'])
                     for row in series['months'] if sensor in row['sensors'] and 'snpp' in row['sensors']]
            training = [row for row in pairs if row[0] < args.from_month]
            test = [row for row in pairs if args.from_month <= row[0] <= args.to_month]
            model = train(training)
            if not model or not test:
                continue
            raw = [source - reference for _, source, reference in test]
            adjusted = [source * factor(model, month) - reference for month, source, reference in test]
            statistics = (mean(map(abs, raw)), mean(map(abs, adjusted)), mean(raw), mean(adjusted))
            values = [region, sensor, len(training), len(test), *(round(value, 2) for value in statistics)]
            if not args.json:
                output.writerow(values)
                continue
            quarters = {}
            for quarter in range(4):
                indices = [i for i, row in enumerate(test) if (int(row[0][5:]) - 1) // 3 == quarter]
                if indices:
                    quarters[str(quarter + 1)] = {'months': len(indices), 'before': round(mean(abs(raw[i]) for i in indices), 2),
                                                  'after': round(mean(abs(adjusted[i]) for i in indices), 2)}
            results.setdefault(region, {})[sensor] = {**dict(zip(header[2:], values[2:], strict=True)), 'quarters': quarters}
    if args.json:
        print(json.dumps({'from': args.from_month, 'to': args.to_month, 'regions': results}, indent=2))


if __name__ == '__main__':
    main()
