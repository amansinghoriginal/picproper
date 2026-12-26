import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type CropInput,
  eyeHeightFromBottom,
  type Frame,
  fitCrop,
  type Marks,
  type Matrix,
  mapPoint,
  outsideEyeBand,
  projectFrame,
} from "../src/core/geometry.ts";

const source = { width: 600, height: 600 };
const marks = {
  leftEye: { x: 240, y: 240 },
  rightEye: { x: 360, y: 240 },
  crown: { x: 300, y: 60 },
  chin: { x: 300, y: 420 },
};
const input: CropInput = { source, marks, age: "Adult" };
const identity = { center: { x: 300, y: 300 }, rotation: 0, scale: 1 };

function valid(photo: CropInput, frame?: Frame) {
  const result = fitCrop(photo, frame);
  assert.equal(result.ok, true);
  return result;
}

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
}

function assertCovered(inverse: Matrix, sourceSize: number) {
  for (const x of [0, 600]) {
    for (const y of [0, 600]) {
      const p = mapPoint(inverse, { x, y });
      assert.ok(p.x >= -1e-8 && p.x <= sourceSize + 1e-8);
      assert.ok(p.y >= -1e-8 && p.y <= sourceSize + 1e-8);
    }
  }
}

test("the same similarity transform levels tilted marks and their horizontal reflection", () => {
  for (const direction of [-1, 1]) {
    const point = (x: number, y: number) => ({
      x: 1200 + direction * (0.8 * x - 0.6 * y),
      y: 1200 + 0.6 * x + 0.8 * y,
    });
    const photo = {
      ...input,
      source: { width: 2400, height: 2400 },
      marks: {
        leftEye: point(-90 * direction, 0),
        rightEye: point(90 * direction, 0),
        crown: point(24, -270),
        chin: point(-12, 270),
      },
    };
    const { output, forward, inverse, measurements, findings } = valid(photo);
    near(output.leftEye.x, 240);
    near(output.rightEye.x, 360);
    near(output.leftEye.y, 240);
    near(output.rightEye.y, 240);
    near(output.crown.x, 300 + direction * 16);
    near(output.crown.y, 60);
    near(output.chin.y, 420);
    near(measurements.sourceWidth, 900);
    assert.deepEqual(findings, []);

    // An independent reference, not one of the four marks used to fit the frame.
    const reference = point(90, -45);
    const tile = mapPoint(forward, reference);
    near(tile.x, 300 + direction * 60);
    near(tile.y, 210);
    const upright = mapPoint(inverse, tile);
    near(upright.x, reference.x);
    near(upright.y, reference.y);
  }
});

test("partial leveling keeps all four rotated corners covered and all marks visible", () => {
  const photo = {
    ...input,
    source: { width: 680, height: 680 },
    marks: {
      leftEye: { x: 280, y: 260 },
      rightEye: { x: 400, y: 300 },
      crown: { x: 340, y: 100 },
      chin: { x: 340, y: 460 },
    },
  };
  const result = valid(photo);
  assert.ok(result.frame.rotation < 0 && result.measurements.rollDegrees > 3);
  assert.deepEqual(result.findings, [{ severity: "warning", code: "roll" }]);
  assertCovered(result.inverse, 680);
  for (const p of Object.values(result.output)) {
    assert.ok(p.x > 0 && p.x < 600 && p.y > 0 && p.y < 600);
  }
  assert.deepEqual(valid(photo, result.frame), result);
});

test("a source edge can force a warning without making the crop impossible", () => {
  const result = valid({
    ...input,
    marks: { ...marks, crown: { x: 300, y: 20 }, chin: { x: 300, y: 380 } },
  });
  near(result.measurements.headroom, 20);
  assert.deepEqual(result.findings, [{ severity: "warning", code: "headroom" }]);

  const impossible = fitCrop({
    ...input,
    source: { width: 600, height: 900 },
    marks: { ...marks, chin: { x: 300, y: 670 } },
  });
  assert.deepEqual(impossible, { ok: false, findings: [{ severity: "error", code: "coverage" }] });
});

test("reflected fits agree at 5% headroom and still warn at 29.99 px", () => {
  for (const direction of [-1, 1]) {
    const x = 600 + direction * 300;
    const photo = {
      ...input,
      source: { width: 1200, height: 1200 },
      marks: {
        leftEye: { x: x - 60, y: 500 - direction },
        rightEye: { x: x + 60, y: 500 + direction },
        crown: { x, y: 280 },
        chin: { x, y: 720 },
      },
    };
    const result = valid(photo);
    near(result.measurements.headroom, 30);
    near(result.measurements.horizontalOffset, direction * 30);
    assert.deepEqual(result.findings, []);
    const crown = mapPoint(result.inverse, { x: result.output.crown.x, y: 29.99 });
    const miss = valid({ ...photo, marks: { ...photo.marks, crown } }, result.frame);
    near(miss.measurements.headroom, 29.99);
    assert.deepEqual(miss.findings, [{ severity: "warning", code: "headroom" }]);
  }
});

test("automatic framing can trade some head size for sufficient source width", () => {
  const result = valid({
    ...input,
    marks: { ...marks, chin: { x: 300, y: 360 } },
  });
  near(result.measurements.headHeight, 300);
  near(result.measurements.sourceWidth, 600);
  assert.deepEqual(result.findings, []);
});

test("a narrow subdegree fit preserves resolution between coverage and head-size limits", () => {
  const photo = {
    ...input,
    source: { width: 640, height: 640 },
    marks: {
      leftEye: { x: 270, y: 252 },
      rightEye: { x: 370, y: 259 },
      crown: { x: 332, y: 106 },
      chin: { x: 307, y: 405 },
    },
  };
  const result = valid(photo);
  assert.deepEqual(result.findings, []);
  assert.ok(result.frame.scale <= 1);
  assert.ok(result.measurements.sourceWidth >= 600);
  assert.ok(result.measurements.headHeight >= 300);
  assert.ok(result.measurements.rollDegrees > 0 && result.measurements.rollDegrees < 1);
  assertCovered(result.inverse, 640);
});

test("manual adjustments never silently refit missing corners or off-crop marks", () => {
  const uncovered = fitCrop(input, { ...identity, rotation: 0.01 });
  assert.deepEqual(uncovered, { ok: false, findings: [{ severity: "error", code: "coverage" }] });
  const cropped = fitCrop(input, { ...identity, scale: 2 });
  assert.deepEqual(cropped, {
    ok: false,
    findings: [{ severity: "error", code: "off-crop", mark: "crown" }],
  });
  const invalid = fitCrop(input, { ...identity, scale: 0 });
  assert.deepEqual(invalid, {
    ok: false,
    findings: [{ severity: "error", code: "invalid-frame" }],
  });
});

test("invalid source and missing, nonfinite, off-source or inverted marks block fitting", () => {
  assert.equal(fitCrop({ ...input, source: { ...source, height: 0 } }).ok, false);
  const bad: Partial<Marks>[] = [
    { chin: undefined },
    { crown: { x: Number.NaN, y: 10 } },
    { chin: { x: 300, y: 600.01 } },
    { leftEye: marks.rightEye },
    { leftEye: marks.rightEye, rightEye: marks.leftEye },
    { chin: marks.crown, crown: marks.chin },
  ];
  for (const changes of bad) {
    const result = fitCrop({ ...input, marks: { ...marks, ...changes } });
    assert.equal(result.ok, false);
    assert.equal(result.findings[0]?.severity, "error");
  }
});

test("official head height and app headroom use inclusive, unrounded boundaries", () => {
  for (const size of [299.99, 300, 412.5, 412.51]) {
    const photo = { ...input, marks: { ...marks, chin: { x: 300, y: 60 + size } } };
    const result = valid(photo, identity);
    near(result.measurements.headHeight, size);
    assert.deepEqual(
      result.findings,
      size < 300 || size > 412.5 ? [{ severity: "warning", code: "head-size" }] : [],
    );
  }
  for (const y of [29.99, 30]) {
    const photo = { ...input, marks: { ...marks, crown: { x: 300, y } } };
    assert.deepEqual(
      valid(photo, identity).findings,
      y < 30 ? [{ severity: "warning", code: "headroom" }] : [],
    );
  }
});

test("eye band is a tip; horizontal offset and insufficient source pixels are warnings", () => {
  for (const y of [187.49, 187.5, 262.5, 262.51]) {
    for (const offset of [-30.01, -30, 30, 30.01]) {
      const photo = {
        ...input,
        marks: { ...marks, leftEye: { x: 240 + offset, y }, rightEye: { x: 360 + offset, y } },
      };
      const expected = [];
      if (Math.abs(offset) > 30) expected.push({ severity: "warning", code: "horizontal-offset" });
      if (y < 187.5 || y > 262.5) expected.push({ severity: "tip", code: "eye-height" });
      assert.deepEqual(valid(photo, identity).findings, expected);
    }
  }
  const result = valid(input, { ...identity, scale: 600 / 599.99 });
  assert.deepEqual(result.findings, [{ severity: "warning", code: "resolution" }]);
});

test("an uncovered crop still has a projected eye midpoint at both inclusive band edges", () => {
  const frame = { ...identity, center: { x: 303, y: 300 } };
  for (const [edge, direction] of [
    [187.5, -1],
    [262.5, 1],
  ] as const) {
    for (const distance of [0, 5e-10, 2e-9, 0.01]) {
      const y = edge + direction * distance;
      const tilted = {
        ...marks,
        leftEye: { x: 240, y: y - 12 },
        rightEye: { x: 360, y: y + 12 },
      };
      assert.deepEqual(fitCrop({ ...input, marks: tilted }, frame), {
        ok: false,
        findings: [{ severity: "error", code: "coverage" }],
      });
      const { output } = projectFrame(frame, tilted);
      assert.equal(outsideEyeBand(eyeHeightFromBottom(output)), distance > 1e-9);
    }
  }
});

test("only babies skip the residual roll warning; age never changes the fit", () => {
  for (const degrees of [-3.01, -3, 3, 3.01]) {
    const dy = 60 * Math.tan((degrees * Math.PI) / 180);
    const tilted = {
      ...marks,
      leftEye: { x: 240, y: 240 - dy },
      rightEye: { x: 360, y: 240 + dy },
    };
    const adult = valid({ ...input, marks: tilted });
    const baby = valid({ ...input, marks: tilted, age: "Baby" });
    const child = valid({ ...input, marks: tilted, age: "Child" });
    near(adult.measurements.rollDegrees, degrees);
    assert.deepEqual(baby.frame, adult.frame);
    assert.deepEqual(child, adult);
    assert.deepEqual(baby.findings, []);
    assert.deepEqual(
      adult.findings,
      Math.abs(degrees) > 3 ? [{ severity: "warning", code: "roll" }] : [],
    );
  }
});
