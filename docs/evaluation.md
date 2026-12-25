# Evaluating suggestions and photo checks

This is a test of the measurements, not of a model. There are **no photos, human-verified marks, trained detectors or accuracy estimates** here. A drawing can expose a coordinate bug; it cannot establish suitability for passport photos.

## Reproduce the PR checks

After [local setup](../README.md#run-locally), run:

```sh
node tests/evaluation/report.ts
node --test tests/evaluation.unit.ts
npx playwright test tests/evaluation.spec.ts
```

The last command needs the production build and installed test browsers. `npm test` includes both test suites. The [browser check](../tests/evaluation.spec.ts) rasterizes the SVGs offline and samples pixels to check the marks and controlled changes. No test inputs ship with the app.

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

## Broader evaluation before relying on results

1. For model or quality changes and major releases, first review rights, provenance and permission for each proposed sample, including age-appropriate authorization, annotation, evaluation and redistribution terms. Do not solicit customer photos. Keep personal or restricted inputs, marks and metadata out of the repository, CI, logs and public reports. If approved material is unavailable, record the gap rather than substituting drawings.
2. Aim for [50 distinct held-out photos per age group](testing.md#major-releases-and-relevant-changes), not a pass rate. Use separate calibration sources. Split by subject and capture family before creating variants. Do not count derivatives toward the target. Include different skin tones, coverings, open and closed infant eyes, soft backgrounds, lighting and camera conditions. Pair acceptable examples with controlled defects.
3. Have independent human annotators mark originals and label defects blind to predictions. Reconcile differences, record uncertainty and exclude ambiguous targets explicitly. Freeze splits, marks, check definitions, thresholds and candidate versions before evaluation. If tuning uses held-out results, retire that holdout for future claims.
4. Compare candidate and baseline on the same inputs. Record versions, device, runtime cost and aggregate rows only. Report source counts and exclusions. For sufficiently many independent sources, estimate uncertainty by resampling source families together, not individual variants. Investigate misses, false alarms and unavailable results by group. Keep weak checks advisory or unavailable. This tiny public regression suite cannot justify a warning threshold.
