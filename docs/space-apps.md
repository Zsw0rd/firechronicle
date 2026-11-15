# FireChronicle · NASA Space Apps 2026

FireChronicle addresses [Harmonization of MODIS and VIIRS Hot Spots](https://www.spaceappschallenge.org/2026/challenges/modis-and-viirs-hot-spots/). It turns detections from instruments with different resolutions and sensitivity into a monthly view that responders, land managers and researchers can use to inspect seasons, anomalies and years for an area of interest. The [detailed brief reproduced by HackAthlone](https://hackathlone.com/challenges/modis-and-viirs-hot-spots) covers geography and date filters, downloads, and same-month comparisons.

## Coverage against the brief

| Challenge objective | Working behavior | Evidence or remaining limit |
| --- | --- | --- |
| Harmonize the MODIS and VIIRS record | The app counts active 1 km cells per UTC day and maps eligible platforms to a Suomi-NPP reference. | The calibration panel and CSV show which years were withheld. Regional MODIS mean absolute error fell from 593 to 137 cell-days per month in Assam and 1,271 to 414 in California across 157 overlap months per region. Transfer to early years and into future platform conditions still requires validation. |
| Explore a selected area and time range | Select a study region or draw a boundary. Filter the calendar by year and jump from a month to archived points in Assam and California. | The built-in long record spans November 2000 to June 2026 in both regions. The provisional rolling feed is a separate product. Thailand and Laos have a shorter monthly archive. |
| Identify critical periods and unusual months | **Critical periods** identifies recurring three-month windows and flags months at or above the 90th empirical percentile that exceed their own calendar-month median. Works for regional and drawn-area timelines. | Seasons use a median of three-month totals, with at least three complete observed Suomi-NPP seasons per window. December-to-January windows are eligible. The anomaly baseline excludes the selected month and uses all comparable observed years available for that calendar month. |
| Compare current activity with historical conditions | The app compares the latest complete feed days with the same dates in prior years. A month-to-date option requires uninterrupted data from day one for one eligible platform. | The November 2026 feed included in this release starts after November 1, so the rolling comparison is available and the month-to-date comparison is withheld. The refresh job accumulates new provisional daily values within their UTC month. |
| Download analytics and visualizations | Download the regional calendar PNG, monthly activity, raw archive detections, validation results, and drawn-area history CSVs. | Raw archived points are available for Assam and California. The map may sample dense observations. CSV uses all matching points. |

## Priorities

1. **Submission handoff.** Confirm the project's local event deadline, record the demo, and open every intended judging link in a signed-out window. The hosted dashboard is public. The source repository is private. Decide which source or supporting materials to make available and verify their links before submitting. NASA lists November 15, 2026 at 11:59 p.m. local time for online project submission. [2026 event and submission schedule](https://www.spaceappschallenge.org/2026/)
2. **Verify the satellite transition.** The chronological check below exposes one unstable NOAA-20 adjustment. Repeat at several cutoffs, report error and bias by season, and validate NOAA-21 against standard-processing overlap before approving an operational fallback. NASA FIRMS lists the end of the Suomi-NPP archive as November 2, 2026. [FIRMS archive](https://firms.modaps.eosdis.nasa.gov/download/)
3. **Close the monitoring gap.** Add an authenticated FIRMS backfill for missing near real-time dates, record per-platform coverage, and test an entire UTC month including day one and month rollover. Connect repository refreshes to the hosted deployment and verify the live date advances. Within the point record, archive completeness describes input availability. Cloud and overpass masks are a separate research task. [FIRMS area API](https://firms.modaps.eosdis.nasa.gov/api/area/)
4. **Expand after validation.** Add standard-quality historical points for the Thailand and Laos coverage windows. Reproduce the archived month counts, calibration and polygon exports before enabling the controls there. Evaluate spatial storage only if wider coverage or query latency requires it.

## Chronological validation

`python -m pipeline.chronological_holdout` trains on overlap before January 2023 and tests on matched months from January 2023 through June 2025. Unavailable sensor months are excluded. Mean absolute error is in active cell-days per month.

| Area | MODIS test months | MODIS MAE before → after | NOAA-20 test months | NOAA-20 MAE before → after |
| --- | ---: | ---: | ---: | ---: |
| Assam | 25 | 686.48 → 171.01 | 22 | 70.27 → 58.55 |
| California | 25 | 940.88 → 306.06 | 22 | 70.55 → 40.58 |
| Thailand | 30 | 7,571.73 → 956.45 | 30 | 533.17 → 373.31 |
| Laos study area | 30 | 7,137.30 → 2,247.23 | 30 | 333.77 → 437.01 |

MODIS improved in all four areas. The Laos NOAA-20 result worsened in the later period, despite the small improvement in the existing leave-one-year-out check. Treat that adjustment as unproven for continuity after Suomi-NPP. This check evaluates transfer over observed overlap, and early pre-VIIRS months have no reference measurements for direct validation.

The dashboard now shows the later-year check by calendar quarter. Later-year regressions exclude the corresponding adjustment from recent regional comparisons. To regenerate the panel data after a historical rebuild, run `python -m pipeline.chronological_holdout --json` and save its stdout as `data/transition-validation.json`.

The calendar's Raw mode shows one sensor's unadjusted cell-days using the same activity color scale as Harmonized mode. The calibration chart holds its axis fixed while switching between raw values and withheld-year estimates. Start from either guided case and use Saved views to retain a region or drawn boundary in the current browser.

Scheduled Vercel publishing uses GitHub Actions secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID`. The optional `FIRMS_MAP_KEY` lets the refresh request missing NOAA-20 and NOAA-21 near real-time days from the start of the current UTC month. The backfill leaves days with no returned observations unavailable. Standard NOAA-21 overlap still needs to be ingested before evaluating a transfer to Suomi-NPP. [FIRMS area API](https://firms.modaps.eosdis.nasa.gov/api/area/)

## Demo outline

In the full regional selection, the busiest recurring window is February–April in Assam (median 7,799 active cell-days over 13 seasons) and August–October in California (median 9,660.5 active cell-days over 12 seasons).

- **0–7 seconds.** Open [California, 2000–2026](https://nasa-tan-nine.vercel.app/?region=california&from=2000&to=2026#calendar). Show the long calendar and identify an early calibrated month.
- **7–15 seconds.** Open **Critical periods**. Click an unusually active month to inspect its comparison values and baseline sample in the calendar.
- **15–23 seconds.** Open **Sensor calibration** and show the withheld MODIS results against Suomi-NPP observations.
- **23–30 seconds.** Return to **Hotspot explorer**, open the corresponding archive month, and show a CSV download or the drawn-area timeline.

Suggested project description

> FireChronicle makes two decades of NASA FIRMS MODIS and VIIRS detections more comparable. It counts active 1 km grid cells by UTC day, calibrates platforms during periods of overlap, and marks months when the archive cannot support a comparable value. A calendar and map show seasonal peaks and unusual months within a selected area. Users can inspect the original detections, review withheld-year validation results, and download their analysis.
