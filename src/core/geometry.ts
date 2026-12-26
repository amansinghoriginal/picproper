import { type Age, printTile, usPassportPrint } from "../profiles/usPassportPrint.ts";
import { edgeTolerance, fitFrame } from "./fit.ts";

const { marks: names, preferences, requirements } = usPassportPrint;
const { width, height } = printTile;

export type Size = { width: number; height: number };
export type Point = { x: number; y: number };
export type Mark = (typeof names)[number];
export type Marks = Record<Mark, Point>;
export type CropInput = { source: Size; marks: Partial<Marks>; age: Age };

/** Source center mapped to tile center, clockwise degrees, tile pixels per source pixel. */
export type Frame = { center: Point; rotation: number; scale: number };
export type Matrix = { a: number; b: number; c: number; d: number; e: number; f: number };

export type Measurements = {
  headHeight: number;
  headroom: number;
  horizontalOffset: number;
  eyeHeightFromBottom: number;
  rollDegrees: number;
  sourceWidth: number;
};

type ErrorFinding =
  | { severity: "error"; code: "missing-mark" | "invalid-mark" | "off-crop"; mark: Mark }
  | { severity: "error"; code: "invalid-source" | "invalid-order" | "invalid-frame" | "coverage" };
type Advice =
  | { severity: "tip"; code: "eye-height" }
  | {
      severity: "warning";
      code: "head-size" | "headroom" | "horizontal-offset" | "roll" | "resolution";
    };
export type Finding = ErrorFinding | Advice;
export type CropResult =
  | { ok: false; findings: ErrorFinding[] }
  | {
      ok: true;
      frame: Frame;
      forward: Matrix;
      inverse: Matrix;
      output: Marks;
      measurements: Measurements;
      findings: Advice[];
    };

export function mapPoint(m: Matrix, p: Point): Point {
  return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
}

/** Project an edit for display. Only fitCrop can establish a usable crop. */
export function projectFrame({ center, rotation, scale }: Frame, marks: Marks) {
  const angle = (rotation * Math.PI) / 180;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const forward = {
    a: c * scale,
    b: s * scale,
    c: -s * scale,
    d: c * scale,
    e: width / 2 - (c * center.x - s * center.y) * scale,
    f: height / 2 - (s * center.x + c * center.y) * scale,
  };
  const inverse = {
    a: c / scale,
    b: -s / scale,
    c: s / scale,
    d: c / scale,
    e: center.x - (c * width + s * height) / (2 * scale),
    f: center.y - (-s * width + c * height) / (2 * scale),
  };
  const output = {} as Marks;
  for (const mark of names) output[mark] = mapPoint(forward, marks[mark]);
  return { forward, inverse, output };
}

function inside(p: Point, size: Size, tolerance = 0) {
  return (
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    p.x >= -tolerance &&
    p.x <= size.width + tolerance &&
    p.y >= -tolerance &&
    p.y <= size.height + tolerance
  );
}

function validOrder({ leftEye, rightEye, crown, chin }: Marks) {
  const dx = rightEye.x - leftEye.x;
  const dy = rightEye.y - leftEye.y;
  const side = (p: Point) => dx * (p.y - leftEye.y) - dy * (p.x - leftEye.x);
  return dx > 0 && side(crown) < 0 && side(chin) > 0;
}

export function eyeHeightFromBottom({ leftEye, rightEye }: Marks) {
  return height - (leftEye.y + rightEye.y) / 2;
}

export function outsideEyeBand(eyeHeight: number) {
  const { min, max } = preferences.eyeHeightFromBottom;
  return eyeHeight < min * height - edgeTolerance || eyeHeight > max * height + edgeTolerance;
}

function advice(m: Measurements, age: Age): Advice[] {
  const findings: Advice[] = [];
  const { pixelsPerInch, maxRollDegrees } = preferences;
  const rollLimit = maxRollDegrees[age];
  // Compare unrounded pixels with the same tolerance as the fitted boundaries.
  if (
    m.headHeight < requirements.headHeight.min * pixelsPerInch - edgeTolerance ||
    m.headHeight > requirements.headHeight.max * pixelsPerInch + edgeTolerance
  ) {
    findings.push({ severity: "warning", code: "head-size" });
  }
  if (m.headroom < preferences.minHeadroom * height - edgeTolerance) {
    findings.push({ severity: "warning", code: "headroom" });
  }
  if (Math.abs(m.horizontalOffset) > preferences.maxHorizontalOffset * width + edgeTolerance) {
    findings.push({ severity: "warning", code: "horizontal-offset" });
  }
  const rollTolerance = Number.EPSILON * 64 * Math.max(width, height);
  if (rollLimit !== null && Math.abs(m.rollDegrees) > rollLimit + rollTolerance) {
    findings.push({ severity: "warning", code: "roll" });
  }
  if (m.sourceWidth < preferences.minSourceWidth - edgeTolerance) {
    findings.push({ severity: "warning", code: "resolution" });
  }
  if (outsideEyeBand(m.eyeHeightFromBottom)) {
    findings.push({ severity: "tip", code: "eye-height" });
  }
  return findings;
}

/** Fit automatically, or evaluate the supplied adjustment exactly as requested. */
export function fitCrop({ source, marks, age }: CropInput, adjustment?: Frame): CropResult {
  if (![source.width, source.height].every((n) => Number.isSafeInteger(n) && n > 0)) {
    return { ok: false, findings: [{ severity: "error", code: "invalid-source" }] };
  }
  const errors: ErrorFinding[] = [];
  for (const mark of names) {
    const p = marks[mark];
    if (!p) errors.push({ severity: "error", code: "missing-mark", mark });
    else if (!inside(p, source)) errors.push({ severity: "error", code: "invalid-mark", mark });
  }
  if (errors.length) return { ok: false, findings: errors };
  const points = marks as Marks;
  if (!validOrder(points)) {
    return { ok: false, findings: [{ severity: "error", code: "invalid-order" }] };
  }
  const { leftEye, rightEye } = points;
  const roll = (Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x) * 180) / Math.PI;
  const frame = adjustment ?? fitFrame(source, points, roll);
  if (!frame) return { ok: false, findings: [{ severity: "error", code: "coverage" }] };
  if (
    !Number.isFinite(frame.rotation) ||
    !Number.isFinite(frame.scale) ||
    frame.scale <= 0 ||
    !inside(frame.center, source)
  ) {
    return { ok: false, findings: [{ severity: "error", code: "invalid-frame" }] };
  }

  const { forward, inverse, output } = projectFrame(frame, points);
  const corners = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: 0, y: height },
    { x: width, y: height },
  ];
  if (corners.some((p) => !inside(mapPoint(inverse, p), source, edgeTolerance))) {
    errors.push({ severity: "error", code: "coverage" });
  }
  for (const mark of names) {
    if (!inside(output[mark], printTile, edgeTolerance)) {
      errors.push({ severity: "error", code: "off-crop", mark });
    }
  }
  if (errors.length) return { ok: false, findings: errors };
  const measurements = {
    headHeight: output.chin.y - output.crown.y,
    headroom: output.crown.y,
    horizontalOffset: (output.leftEye.x + output.rightEye.x - width) / 2,
    eyeHeightFromBottom: eyeHeightFromBottom(output),
    rollDegrees:
      (Math.atan2(output.rightEye.y - output.leftEye.y, output.rightEye.x - output.leftEye.x) *
        180) /
      Math.PI,
    sourceWidth: width / frame.scale,
  };
  if (measurements.headHeight <= 0) {
    return { ok: false, findings: [{ severity: "error", code: "invalid-frame" }] };
  }
  return {
    ok: true,
    frame,
    forward,
    inverse,
    output,
    measurements,
    findings: advice(measurements, age),
  };
}
