import type { Point } from "../../src/core/geometry.ts";
import { defects, type Landmarks, type Quality, type Sample } from "./cases.ts";

export type Observation = { suggestion?: Landmarks | null; quality?: Quality };

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function valid({ leftEye, rightEye, chin }: Landmarks) {
  return (
    [leftEye, rightEye, chin].every((p) => p && p.x >= 0 && p.x <= 600 && p.y >= 0 && p.y <= 600) &&
    distance(leftEye, rightEye) > 0
  );
}

function roll({ leftEye, rightEye }: Landmarks) {
  return Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x);
}

export async function measure(
  samples: Iterable<Sample>,
  observe: (svg: string) => Promise<Observation>,
) {
  const decisions: Record<string, { total: number; errors: number; unavailable: number }> = {};
  const errors: Record<string, { n: number; mean: number; min: number; max: number }> = {};

  function decision(key: string, target: boolean, observed?: boolean) {
    const name = `${key} ${target ? "miss" : "false alarm"}`;
    decisions[name] ??= { total: 0, errors: 0, unavailable: 0 };
    const row = decisions[name];
    row.total++;
    if (observed === undefined) row.unavailable++;
    else if (observed !== target) row.errors++;
  }

  function error(key: string, value: number) {
    errors[key] ??= { n: 0, mean: 0, min: value, max: value };
    const row = errors[key];
    row.n++;
    row.mean += (value - row.mean) / row.n;
    row.min = Math.min(row.min, value);
    row.max = Math.max(row.max, value);
  }

  for (const sample of samples) {
    const kind = sample.variant === "original" ? "original" : "variant";
    const group = `${sample.split} ${sample.age} ${kind}`;
    const result = await observe(sample.svg);
    for (const defect of defects) {
      const target = sample.quality?.[defect];
      if (target !== undefined) decision(`${group} ${defect}`, target, result.quality?.[defect]);
    }
    const expected = sample.suggestion;
    if (expected === undefined) continue;
    if (expected && !valid(expected)) throw new Error("Invalid reference");
    const actual = result.suggestion;
    const detected = actual === null ? false : actual && valid(actual) ? true : undefined;
    decision(`${group} detection`, expected !== null, detected);
    if (!expected || !actual || !detected) continue;
    const spacing = distance(expected.leftEye, expected.rightEye);
    for (const name of ["leftEye", "rightEye", "chin"] as const) {
      error(`${group} ${name}`, distance(expected[name], actual[name]) / spacing);
    }
    const angle = Math.abs(roll(actual) - roll(expected));
    error(`${group} rollDegrees`, (Math.min(angle, 2 * Math.PI - angle) * 180) / Math.PI);
  }

  // Sensitivity to missing results, not a confidence interval or an imputed score.
  const counts = Object.fromEntries(
    Object.entries(decisions).map(([key, row]) => [
      key,
      {
        ...row,
        minRate: row.errors / row.total,
        maxRate: (row.errors + row.unavailable) / row.total,
      },
    ]),
  );
  return { counts, errors };
}
