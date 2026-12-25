import assert from "node:assert/strict";
import { test } from "node:test";
import { cases, type Sample } from "./evaluation/cases.ts";
import { measure, type Observation } from "./evaluation/measure.ts";

const suggestion = {
  leftEye: { x: 240, y: 240 },
  rightEye: { x: 360, y: 240 },
  chin: { x: 300, y: 420 },
};

test("use reference spacing, clockwise roll and only the eligible group", async () => {
  const { errors, counts } = await measure(cases(), async () => ({
    suggestion: { ...suggestion, rightEye: { x: 360, y: 330 }, chin: { x: 306, y: 428 } },
  }));
  const adult = "calibration Adult original";
  assert.equal(errors[`${adult} leftEye`]?.mean, 0);
  assert.equal(errors[`${adult} rightEye`]?.mean, 90 / 120);
  assert.equal(errors[`${adult} chin`]?.mean, 10 / 120);
  assert.equal(errors[`${adult} rollDegrees`]?.mean.toFixed(4), "36.8699");
  assert.equal(errors["calibration Adult variant rollDegrees"]?.mean.toFixed(4), "26.8699");
  assert.equal(errors["held-out Baby original chin"]?.mean, Math.hypot(6, 17) / 146);
  assert.equal(counts["held-out Child variant detection false alarm"]?.errors, 2);
  assert.equal(counts["calibration none original detection false alarm"]?.errors, 1);
});

test("missed, malformed and unavailable results never turn into successful checks or zero errors", async () => {
  const original: Sample = {
    age: "Child",
    split: "held-out",
    variant: "original",
    svg: "",
    suggestion,
    quality: { blur: true, color: false },
  };
  const observations: Observation[] = [
    { suggestion: null, quality: { blur: false, color: true } },
    { suggestion: { ...suggestion, rightEye: suggestion.leftEye }, quality: { blur: true } },
    {},
    { suggestion, quality: { color: false } },
  ];
  const { counts, errors } = await measure(
    observations.map(() => original),
    async () => observations.shift() ?? {},
  );
  const key = "held-out Child original";
  const bounds = { total: 4, errors: 1, unavailable: 2, minRate: 0.25, maxRate: 0.75 };
  assert.deepEqual(counts[`${key} detection miss`], bounds);
  assert.deepEqual(counts[`${key} blur miss`], bounds);
  assert.deepEqual(counts[`${key} color false alarm`], bounds);
  assert.equal(errors[`${key} chin`]?.n, 1);
  assert.equal(counts[`${key} pattern miss`], undefined);
  await assert.rejects(
    measure(
      [{ ...original, suggestion: { ...suggestion, chin: { x: 0, y: NaN } } }],
      async () => ({}),
    ),
    /Invalid reference/,
  );
});
