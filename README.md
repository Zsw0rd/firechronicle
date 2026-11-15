# FireChronicle

FireChronicle compares NASA FIRMS active-fire detections across satellites and time. The dashboard combines a recent hotspot map, monthly burning calendar, seasonal patterns, year comparisons and held-out calibration results.

The [Space Apps roadmap](docs/space-apps.md) maps the official brief to the current build, submission materials, and remaining validation work.

## Run locally

Requires Node.js 22+ and npm. A generated regional dataset and basemap are included.

```powershell
npm ci
npm run dev
```

Open [the local dashboard](http://localhost:3000). For a production build, run `npm run build` followed by `npm start`.

## Pilot coverage

- **Study areas.** Thailand and a Laos study area clipped at 21.8°N, the northern edge of the available archive window. Natural Earth's 1:50m country boundaries define the clips. The map uses Natural Earth 1:110m context boundaries.
- **Historical archive.** January 2020 through June 2025, scoped to the standard-product portion of the [UNICEF Air for Tomorrow mirror of NASA FIRMS](https://github.com/UNICEF/airfortomorrow/tree/bf887c7269e1b2747b55ee33f948c3a886b7b3c5/data/raw/firms/historical). Each region has 66 overlapping months of MODIS Terra/Aqua, VIIRS Suomi-NPP and VIIRS NOAA-20 detections. Archive-window dates indicate extract availability. Per-cell overpasses, valid fire-mask pixels and cloud coverage remain unverified.
- **Recent snapshot.** The dashboard gives the UTC dates for the latest bundled FIRMS feed. The map includes detections on feed boundary dates. Historical comparisons use complete feed days and align them with the same dates in prior years. A month-to-date comparison appears once a single eligible satellite has continuous data from the first day of the month through the latest complete feed date.

## Rebuild or extend the dataset

### Assam and California

Both study areas span **November 2000 through June 2026**, with 161 observed, 143 calibrated and four unavailable months each. FireChronicle recomputes 1 km active grid-cell days and calibration from individual standard-quality NASA FIRMS detections in [Fire Harmony v1.0 by Warren Saw](https://huggingface.co/datasets/warrensaw530/fire-harmony), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The source normalizes confidence categories and coordinates. Natural Earth 1:10m administrative boundaries define the regions. The [NASA FIRMS missing-data table](https://firms.modaps.eosdis.nasa.gov/api/missing_data/) supplies dates excluded from standard-product availability. Historical NOAA-21 records in the source are provisional.

| Study area | MODIS overlap months | MAE before calibration | MAE after calibration |
| --- | ---: | ---: | ---: |
| Assam | 157 | 593 | 137 |
| California | 157 | 1,271 | 414 |

The sensor panel and its CSV show withheld predictions. Earliest months use Terra-only factors where eligible. Validation measures error during overlap. Transfer to earlier years remains uncertain.

```powershell
python -m pip install -r requirements-expansion.txt
python -m pipeline.expand
```

The expansion downloads approximately 120 MB of intersecting Parquet tiles. DuckDB reprojects and deduplicates the detections before the existing harmonization code runs. Use `--pilot` to select the base snapshot and `--output` to write to a separate file. After a fresh `pipeline/build.py`, run the expansion again to restore all four regions.

Run `python -m pipeline.pack_hotspots` after rebuilding the expansion to regenerate the compressed archive used by the map. It verifies the source tile hashes and packages approximately 24 MB of derived files. The bundled archive supplies individual standard-processing detections for Assam and California. Use the **Archive** toggle or **View this month on map** in the calendar to explore them. The map uses a maximum of 2,000 plotted points, while detection totals and streaming CSVs use every matching point. A drawn polygon returns per-satellite detections and uncalibrated 1 km cell-days for the selected month. A cell counts once per day per satellite. Archive days excluded by NASA's missing-data table do not contribute. Monthly summaries can include partial coverage for a satellite.

**Analyze area history** rebuilds a monthly timeline from standard-processing points in the intersection of a drawn polygon and Assam or California. It unions Terra and Aqua cell-days, preserves source gaps, and trains local factors with 36 or more complete overlap months and jointly active observations in at least three years. The adjustment is used only if withholding each year in turn shows lower mean absolute error than unadjusted cell-days. The timeline reports observed and calibrated values separately, gives same-month anomalies against observed Suomi-NPP, and exports the selected year range. **Copy view link** captures the study region, year range, selected archive month, satellite filter, day/night filter and polygon.

To update the rolling feed without rebuilding the historical series, run `python -m pipeline.expand --refresh-recent-only`. The GitHub **Refresh FIRMS snapshot** workflow runs daily and supports manual runs. It refreshes the repository data. The hosted app needs a new deployment to serve each snapshot unless Git-based deployment is connected.

### Thailand and Laos

Requires Python 3.11+.

```powershell
python -m pip install -r requirements.txt
python pipeline/build.py
python pipeline/build.py --refresh-recent
python -m unittest pipeline.test_build
```

The first rebuild downloads about 780 MB of archive and rolling-feed inputs into `data/raw`. Later runs reuse those files. `--refresh-recent` fetches fresh rolling feeds. The build records input URLs, archive windows, SHA-256 hashes and cleaning counts in `data/firechronicle.json`. Raw archive files stay local. For a clean source-only deployment, the bundled JSON and basemap are sufficient.

To add another pilot study area, use a region configuration with a Natural Earth ISO3 country identifier or a WGS84 GeoJSON Polygon/MultiPolygon under `geometry`. Retrieve matching standard-quality inputs through the [NASA FIRMS archive](https://firms.modaps.eosdis.nasa.gov/download/) or use an existing regional archive, then supply a manifest with `kind`, `platforms`, `start`, `end` and `file` (relative to the manifest) or `url` for each archive CSV. Bounds and dates must reflect the acquired extract. Use at least three matched years per reference/sensor pair for the holdout evaluation.

```powershell
python pipeline/build.py --manifest data/my-sources.json --regions data/my-regions.json
```

## Method and validation

1. Ingest FIRMS detections with UTC date/time, platform identity, confidence, product version and coordinates. Apply MODIS confidence ≥30 and VIIRS nominal/high filters. Filter known non-vegetation MODIS type codes when supplied. The historical mirror lacks type; the data may include persistent thermal sources. Recent hotspot exports also include FRP and day/night flags.
2. Assign detections to 1,000 m × 1,000 m EPSG:6933 cells. Aggregate the union of occupied cells by UTC day. Terra and Aqua together count overlapping cell-days once. Distinct VIIRS platforms each get their own series. A count of zero represents zero qualifying detections within an available extract window. Without a declared window, the day remains unknown. Complete archive months require all their dates in the platform's window.
3. Use Suomi-NPP as the reference. Estimate a pooled region/platform ratio of Suomi-NPP to target active grid-cell days, with a month-specific ratio when at least three overlaps exist for that calendar month. Shrink each seasonal ratio toward the pooled estimate using one average month of target activity as its weight.
4. Hold out each overlap year and fit using the remaining years. Approve a factor only if it lowers the pooled monthly mean absolute error. The explorer shows each prediction, aggregated error and the 90th percentile of absolute residuals. The residual percentile describes historical error across evaluated months. It does not quantify the uncertainty of an individual prediction or support transfer to a new region.
5. Prefer the observed standard Suomi-NPP series. When it is unavailable, use an eligible calibrated platform with a complete window. The Thailand and Laos pilot months have observed Suomi-NPP reference data. Assam and California also have calibrated early months and explicit gaps. The provisional recent window uses an eligible sensor with data. NOAA-21 appears as individual detections, and its standard-quality overlap has yet to be validated.

| Study area | MODIS MAE before | MODIS MAE after | NOAA-20 MAE before | NOAA-20 MAE after |
| --- | ---: | ---: | ---: | ---: |
| Thailand | 6,748 | 695 | 464 | 382 |
| Laos study area | 5,868 | 1,767 | 315 | 309 |

Error is measured in active grid-cell days per month over six withheld-year folds. The last fold contains six months. The difference for NOAA-20 in Laos is small and its behavior under a longer operational transition remains untested.

Historical comparisons use available complete Suomi-NPP calendar months and exclude the selected year from its own baseline. A sample below three years suppresses anomaly statistics. A zero historical median suppresses percentage change. Percentiles use the empirical midrank. Short samples are descriptive. Hotspot activity measures satellite detections over grid cells and days. Fire occurrence, incident totals and burned area require other evidence.

## API and roadmap

`/api/regions` returns study boundaries and archive dates. `/api/calendar`, `/api/activity`, `/api/anomalies` and `/api/seasonality` take `region`, optional `from` and `to` years. `/api/hotspots` supports `platform`, `daynight`, `day` and a `polygon` of semicolon-separated `longitude,latitude` vertices. Add `month=YYYY-MM` to query the historical point archive for Assam or California. The response includes map points, total detections and per-satellite summaries. `/api/export` returns filtered activity CSV, full hotspot CSV with `kind=hotspots`, or held-out predictions with `kind=validation` and `platform`. The calendar also exports PNG. The satellite basemap comes from [NASA GIBS Blue Marble](https://nasa-gibs.github.io/gibs-api-docs/map-library-usage/).

`/api/area` accepts `region` and `polygon` and returns the full locally calibrated timeline and held-out error summaries. The API reads a versioned JSON snapshot and a compressed monthly point archive. Historical point coverage for Thailand and Laos, cloud/overpass masks, and PostGIS storage remain open. For Vercel, use the Next.js preset with the repository root. No API token is required for the included snapshot.

Sources include [NASA FIRMS archive](https://firms.modaps.eosdis.nasa.gov/download/), [NASA FIRMS active fire feeds](https://firms.modaps.eosdis.nasa.gov/content/active_fire/), [UNICEF Air for Tomorrow](https://github.com/UNICEF/airfortomorrow), and [Natural Earth](https://www.naturalearthdata.com/).
