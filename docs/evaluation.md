# Evaluating suggestions and photo checks

These are synthetic measurements, not model validation. There are **no photos, human-verified photographic marks or photographic accuracy estimates** here. A drawing can expose a coordinate bug; it cannot establish suitability for passport photos.

## Reproduce the PR checks

After [local setup](../README.md#run-locally), run:

```sh
node tests/evaluation/report.ts
node --test tests/evaluation.unit.ts
npx playwright test tests/evaluation.spec.ts tests/landmarks.spec.ts tests/quality.spec.ts
```

The last command needs the production build and installed test browsers. `npm test` includes these suites. The [browser check](../tests/evaluation.spec.ts) rasterizes the SVGs offline and samples pixels to check the marks and controlled changes. The [quality check](../tests/quality.spec.ts) evaluates the [isolated candidate](#final-crop-quality-experiment) on the labeled tiles. No test inputs ship with the app.

The [report](../tests/evaluation/report.ts) submits the **same deliberately wrong answer** to every case: level eyes at (240, 240) and (360, 240), chin at (300, 432), shadow only, pattern unavailable. Cross-check these rows by hand:

| Group | Expected result |
| --- | --- |
| Calibration adult original | Chin error 12/120 = 0.1; one shadow false alarm in one control. |
| Held-out baby original | Chin error 13/146 ≈ 0.0890; one eligible suggestion, no miss. |
| Held-out baby variants | 10° absolute roll error on one tilted face; two false suggestions in two negatives. One pattern target and one pattern control, both unavailable (each error rate could be 0–1). |
| Each no-face original | One false suggestion in one negative. |

## Inputs and permission

All examples are project source under [GPL-3.0-only](../LICENSE) ([manifest](../package.json)). Use, modify and redistribute the test sources under those terms; retain the license and notices, identify modifications and provide corresponding source with redistributed builds. There is no external dataset or permission to use anyone's likeness.

- **Calibration:** [cases.ts](../tests/evaluation/cases.ts) constructs three new geometric faces with known centers and chin boundaries, different fill colors, an adult head covering, softer infant features and off-white backgrounds. It also generates both no-face cards (blank for calibration, diagonal for held-out) and all transformations. These controls test specific effects, not population diversity or official acceptance.
- **Held-out:** [Adult](../tests/evaluation/Adult.svg), [Child](../tests/evaluation/Child.svg) and [Baby](../tests/evaluation/Baby.svg) freeze the project's [original synthetic artwork](https://github.com/amansinghoriginal/picproper/blob/b385daf8599b1b980cfb94957735d504c82340c3/src/ui/Portrait.tsx) ([origin record](https://github.com/amansinghoriginal/picproper/blob/b385daf8599b1b980cfb94957735d504c82340c3/docs/dependencies.md), [license declaration](https://github.com/amansinghoriginal/picproper/blob/b385daf8599b1b980cfb94957735d504c82340c3/package.json)). Each is the rendered `svg.print` only, with standalone namespace, title and 600 × 600 dimensions instead of UI classes and presentation role. Adult and child share facial geometry. Treat the three as related drawings, not independent people.

The first annotation pass used 600 × 600 renders with a 10-pixel grid, before consulting the drawing coordinates or any predictions. To check independently, open each unmarked SVG at natural size **before reading `cases.ts`**. Measure from the top-left edge, left and right as pictured. Mark the middle of each visible eye shape (bounding box of each closed lid for Baby) and the bottom center of the chin above the neck. Compare with `references` only afterward. Review disagreements on the original; never tune annotations to a prediction. These are rounded visual estimates, not anatomical truth. No crown is inferred.

Each split has four originals and 27 variants. Each portrait stays with all its derivatives. For suggestions, score the original and a 10° clockwise tilt as positives; a half face and two copies side by side are negatives, as is the no-face card. For quality, use the generated originals and the soft off-white backdrop variants with unchanged facial detail as negative controls. Do not assume the original drawings' pale blue backdrop is acceptable. Score only the injected defect on each positive: face blur, clipped highlights, unilateral shadow, saturated background or stripes. Variants use a separate off-white base behind the face. These labels do not cover other possible defects.

## Scoring a candidate

Use [`measure(cases(), observe)`](../tests/evaluation/measure.ts). Render each SVG as in the browser check; pass **only pixels** to the candidate. For [#23](https://github.com/amansinghoriginal/picproper/issues/23) use the upright 600 × 600 source. Return `suggestion: { leftEye, rightEye, chin }` in source pixels for one face, `null` for a completed decision not to suggest, or omit it for unavailable results such as timeout. Count a missed suggestion separately from a false suggestion on an unsafe input. Invalid coordinates or coincident eyes are unavailable. For [#24](https://github.com/amansinghoriginal/picproper/issues/24) use the 600 × 600 raster as the final tile, independent of landmark success. Return `quality` with each defect `true` for flagged, `false` for checked and clear, omitted for uncertain or unavailable. Do not convert exceptions to passes.

Rows separate split, age and original versus variant. Each binary row gives all eligible trials, observed errors and unavailable results. The possible error-rate range is `errors / total` through `(errors + unavailable) / total`, not a confidence interval. Only matched positive suggestions contribute point and roll errors. Report count, mean and observed range of Euclidean error divided by **reference** eye distance for each point, and shortest absolute eye-line angle difference in degrees. Absent rows have no observations, not zero error.

## Landmark experiment

Run [the pinned local preparation and integration checks](models.md#reproduce) for these measurements. `npm test` exercises the same [fixture](../tests/landmarks/fixture.tsx) with a [graph double](../tests/landmarks/double.ts), **not** these models. It uses a row of pixels to select fixed tensors for one candidate, no candidate, a clipped box or two separate boxes. The [local suite](../tests/landmarks/journeys.ts) measures the actual worker after closing the first tab and stopping the server. Each engine rasterizes its own copies of the 26 eligible drawings. Both suites check the worker decision, point count and focused prompt against the independent labels. A missed suggestion, false suggestion or unavailable result fails this drawing regression. The local report prints decision counts and mean errors by group (one matched positive per row here). Only failure controls inject replies or suppress worker messages.

In one Apple M5 arm64 run, each engine returned three points on all 12 positive drawings (originals and tilts) and none on all 14 negative drawings (half faces, pairs and no-face controls). No unavailable results. These are **not independent photos**. Even with the expected number of suggestions, the held-out Baby drawing with closed lids had a left-eye error of 0.238–0.256 across browsers. The tilted calibration Baby had a chin error of 0.258–0.259. Both are about a quarter of the reference eye spacing. Always check and correct the points.

Each cell below is **mean (minimum–maximum)** over six positive controls, rounded. Roll is in degrees. No crown measurement.

| Engine and split | Left eye | Right eye | Chin | Roll |
| --- | --- | --- | --- | --- |
| Chromium calibration | 0.058 (0.026–0.111) | 0.065 (0.027–0.118) | 0.134 (0.044–0.259) | 2.60 (0.39–4.56) |
| Chromium held-out | 0.135 (0.051–0.238) | 0.094 (0.022–0.200) | 0.075 (0.047–0.101) | 1.66 (0.43–3.41) |
| Firefox calibration | 0.059 (0.025–0.116) | 0.059 (0.022–0.108) | 0.133 (0.046–0.259) | 2.53 (0.40–4.06) |
| Firefox held-out | 0.135 (0.051–0.243) | 0.094 (0.021–0.207) | 0.075 (0.047–0.101) | 1.72 (0.78–3.04) |
| WebKit calibration | 0.054 (0.033–0.100) | 0.063 (0.023–0.116) | 0.134 (0.049–0.258) | 2.63 (1.57–4.11) |
| WebKit held-out | 0.138 (0.058–0.256) | 0.099 (0.029–0.220) | 0.074 (0.043–0.105) | 1.45 (0.42–3.51) |

Playwright 1.66.1, one test worker. Startup measures module worker construction through ready, including both warmup inferences but not asset staging or cache reads. Per-drawing time runs from posting preview pixels to the reply, excluding import and UI, using nearest-rank median and p95 across all 26 trials. Some controls stop after the detector. No phone, thermal or peak memory measurement.

| Browser | Startup (ms) | Median / p95 (ms) |
| --- | ---: | ---: |
| Chromium 161.0.8219.4 | 226.5 | 4.8 / 11.9 |
| Firefox 162.0.1 | 242 | 4 / 15 |
| WebKit 27.2 | 156 | 3 / 13 |

The first fixture’s worker and three binary assets totaled 17,597,204 bytes (6,318,042 compressed separately with Node gzip level 9). A waiting update needs another complete cache. Tests on loopback checked missing and corrupt graphs, damaged waiting assets, offline activation, worker network denials, cancellation, stale replies and cleanup. In all three engines the downloaded individual PNG was byte-identical after correcting actual suggestions to the calibration Adult reference and after manually placing those same points and crown.

## Alpha editor

The alpha permits editable eye and chin suggestions on the open photo before broad photographic evaluation, not automated quality or extra-face warnings. [#22](https://github.com/amansinghoriginal/picproper/issues/22) remains required before stable release. Never infer an accuracy estimate, acceptance or suitability from these checks.

After [preparation and build](models.md#reproduce), `npm run test:alpha` runs the [ordinary picker](../tests/alpha/alpha.integration.ts) against `dist-alpha/`, not the drawing-only entry. With Playwright’s Chromium 161.0.8219.4, Firefox 162.0.1 and WebKit 27.2 on Mac, each engine returned three points on all 12 positive controls and none on all 14 negatives after closing the first tab and stopping the host. At 320 and 1280 CSS pixels, correcting all three points to the calibration Adult reference and adding the crown gave the same independently decoded PNG and JPEG pixels as entering the same four points manually with a missing graph. This compares each format against its own manual baseline.

The suite also checks sample isolation, open-photo-only work in a batch, manual takeover, late replies, reset and reuse, corrupt worker bytes, denial of worker fetches and script imports, and the exact static cache. It does not measure real photos, physical phones, live hosting, printing or photographic accuracy.

## Final crop quality experiment

**Nothing here should interrupt review.** Only the test fixture imports [`assessQuality(tile)`](../src/profiles/usPassportQuality.ts). Keep it off personal photos until [#22](https://github.com/amansinghoriginal/picproper/issues/22) supplies reviewed photographic evidence. It cannot approve, edit or block a photo. The [measurements](../src/core/quality.ts) take only the opaque 600 × 600 sRGB result of `renderTile`, never the original, preview, marks, model output or age. The test crops out a magenta border and compares all bytes before and after measurement.

`advisory` provides a retake suggestion and counts as flagged. `clear` means only that this particular signal was below concern. `uncertain` covers intermediate readings or conflicting sides. `unavailable` covers missing, invalid or uniform tiles, insufficient detail contrast and fully clipped lighting comparisons. The scorer counts both undecided states as unavailable, never clear. Raster validation for printing is separate and still mandatory.

These experimental cutoffs were set on generated controls before scoring the held-out artwork. They are not official rules. The central patches assume a single centered face; they do not locate one. There is no target skin brightness.

| Signal | Measurement and calibration | Advisory / clear |
| --- | --- | --- |
| Facial detail | In each inner eye region, compare the strongest four-pixel vertical luma change to the strongest dark feature relative to rows 22 pixels above and below. Require at least three levels of contrast. Sharp controls gave 1, blurred controls about 0.28–0.48. | Both ratios ≤0.5 / both ≥0.75 |
| Clipping | Fraction of the central 160 × 150 pixels with all channels ≤4 or all ≥251. Controls gave 0, injected highlights over 97%. | ≥25% / ≤5% |
| Uneven light or shadow | Compare left and right luma sums in five horizontal bands of the same patch, dividing by the brighter side. Controls were symmetric; unilateral darkening gave about 70% difference. | Same side ≥50% darker in at least four bands / within 20% in at least four |
| Background color | In each outer strip above the shoulders, take the upper median of `255 − min(R,G,B)`. Acceptable controls gave 9–17, injected color 188. | Both ≥80 / both ≤40 |
| Background variation | In each strip take the largest RGB channel range after trimming 10% at both ends. Controls gave 0, stripes 198. | Both ≥60 / both ≤20 |

### Synthetic results

Run `npx playwright test tests/quality.spec.ts --reporter=list` after building. Each browser checks 75 labeled decisions on 39 tiles, reporting every nonzero error or unavailable row. For **each age and defect**, calibration had zero misses on one positive variant, zero false alarms on one original and one soft-background variant, and zero unavailable results. Additional controls outside the counts cover four fills with faint closed lids, crushed blacks, intermediate lighting, one-sided variation, absent detail and invalid tiles.

Held-out counts below are **misses / false alarms / unavailable**. Each cell has one injected target and one off-white, softened-background control. No original in this split has a quality label. All three engines agreed.

| Drawing | Blur | Clipping | Shadow | Color | Variation |
| --- | --- | --- | --- | --- | --- |
| Adult | 0 / 0 / 1 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| Child | 1 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| Baby | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |

On the adult blur target the two sides disagreed (possible miss rate 0–1). On the child both ratios looked sharp despite injected blur. A strong unrelated edge can dominate the measurement. Defer blur warnings. Keep the other signals experimental too: small shadows, midtone exposure, localized patterns, hair or a covering in a sampled strip, unusual framing and real camera noise remain unverified. Related drawings are not independent people; these counts cannot establish reliability or fairness across ages or complexions.

One Apple M5 arm64 run with Playwright 1.66.1, three workers: median / p95 milliseconds per tile were **0.68 / 1.16** in Chromium 161.0.8219.4, **0.90 / 2.00** in Firefox 162.0.1 and **0.70 / 1.20** in WebKit 27.2. These are nearest-rank percentiles of 39 batch averages: one untimed call per tile then ten timed calls including raster validation, excluding rendering and test transport. Compare on the same device and build conditions, not against a hard time limit. No phone measurement was made.

## Final crop review controls

The [drawing fixture](../tests/landmarks/fixture.tsx) rehearses an override for pronounced clipping, uneven light, background color or variation from `assessQuality(tile)` and for separated detector responses on a **copy of that same tile**. The preview’s suggestion or lack of one is never an input. Leave blur out even here because it missed a held-out defect. An inconclusive signal, dead worker or timeout is unavailable, not evidence for or against using the photo. These experimental decisions do not ship.

For the [extra-face candidate](../src/vision/landmarks.ts), retain the existing 0.5 logit and eye/edge requirements for **both** boxes. Require intersection over union below 0.3 and centers at least the larger box width apart. On the calibration pairs the weaker side’s best logits were about 1.29 (Adult), 1.66 (Child) and 0.67 (Baby) in Chromium. One cluster often includes many strong boxes; counting those separately would give false alarms. A separate weak or clipped candidate can veto a suggestion without justifying a warning. No usable top detection or an ambiguous second cluster gives an unavailable check.

Run `npm run models:test -- --grep 'review warns|final-crop timeout|missing or corrupt startup'` after [preparing the pinned candidate](models.md#reproduce). The [journeys](../tests/landmarks/journeys.ts) use the six existing pair drawings, one per age and split. Mark the left portrait to render a 300-pixel square at `(0, 150)` enlarged to 600 pixels. The second face is outside this crop. Zoom out to 50% and shift left by 150 pixels to include both faces. Count one negative and one positive per source, not a new trial when resetting the frame. `npm test` exercises the same interactions with fixed tensors, not model measurements.

In Chromium 161.0.8219.4, Firefox 162.0.1 and WebKit 27.2, the pinned detector gave the same results per engine: **0 misses in 3 visible pairs, 0 false alarms in 3 excluded pairs, 0 unavailable in 6 crops** on calibration. The held-out counts were identical. A forced timeout instead left the face check unavailable and allowed manual use. With missing or corrupt models, the separate colored background control still produced its own warning.

Separated copies of the same drawing are an easy case. A face-like pattern might trigger the detector; small, overlapping or edge faces might be missed. Strips used for background checks could contain hair, a covering or a second person. None of these checks establishes the number of people in a photo. Keep head turns, expression, eye opening, glasses, coverings, obstructions and likeness for human review. Real-photo misses, false alarms and availability remain unknown.

## Broader evaluation before relying on results

1. For model or quality changes and major releases, first review rights, provenance and permission for each proposed sample, including age-appropriate authorization, annotation, evaluation and redistribution terms. Do not solicit customer photos. Keep personal or restricted inputs, marks and metadata out of the repository, CI, logs and public reports. If approved material is unavailable, record the gap rather than substituting drawings.
2. Aim for [50 distinct held-out photos per age group](testing.md#major-releases-and-relevant-changes), not a pass rate. Use separate calibration sources. Split by subject and capture family before creating variants. Do not count derivatives toward the target. Include different skin tones, coverings, open and closed infant eyes, soft backgrounds, lighting and camera conditions. Pair acceptable examples with controlled defects.
3. Have independent human annotators mark originals and label defects blind to predictions. Reconcile differences, record uncertainty and exclude ambiguous targets explicitly. Freeze splits, marks, check definitions, thresholds and candidate versions before evaluation. If tuning uses held-out results, retire that holdout for future claims.
4. Compare candidate and baseline on the same inputs. Record versions, device, runtime cost and aggregate rows only. Report source counts and exclusions. For sufficiently many independent sources, estimate uncertainty by resampling source families together, not individual variants. Investigate misses, false alarms and unavailable results by group. Keep weak checks advisory or unavailable. This tiny public regression suite cannot justify a warning threshold.
