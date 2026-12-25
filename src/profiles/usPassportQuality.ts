import { measureQuality } from "../core/quality";

type Check =
  { status: "clear" | "uncertain" | "unavailable" } | { status: "advisory"; remedy: string };
type Checks = Record<"blur" | "clipping" | "shadow" | "color" | "pattern", Check>;

function check(pronounced: boolean, clear: boolean, remedy: string): Check {
  if (pronounced) return { status: "advisory", remedy };
  return { status: clear ? "clear" : "uncertain" };
}

/** Synthetic evaluation only. No check is validated for use on personal photos. */
export function assessQuality(tile?: ImageData): Checks {
  const unavailable = { status: "unavailable" } as const;
  const readings = measureQuality(tile);
  if (!readings) {
    return {
      blur: unavailable,
      clipping: unavailable,
      shadow: unavailable,
      color: unavailable,
      pattern: unavailable,
    };
  }
  const {
    detail: [left, right],
    clipped,
    differences,
    background,
  } = readings;
  return {
    blur:
      left === undefined || right === undefined
        ? unavailable
        : check(
            Math.max(left, right) <= 0.5,
            Math.min(left, right) >= 0.75,
            "Check the face at full size. Retake with the camera steady and focused on the face.",
          ),
    clipping: check(
      clipped >= 0.25,
      clipped <= 0.05,
      "Check for lost detail in very bright or dark areas. Retake in soft, even light.",
    ),
    shadow:
      clipped === 1
        ? unavailable
        : check(
            differences.filter((d) => d >= 0.5).length >= 4 ||
              differences.filter((d) => d <= -0.5).length >= 4,
            differences.filter((d) => Math.abs(d) <= 0.2).length >= 4,
            "Check for shadows. Retake with even light on both sides of the face.",
          ),
    color: check(
      background.every(({ distance }) => distance >= 80),
      background.every(({ distance }) => distance <= 40),
      "Check the background color. Retake against a white or off-white surface.",
    ),
    pattern: check(
      background.every(({ spread }) => spread >= 60),
      background.every(({ spread }) => spread <= 20),
      "Check for patterns or shadows. Retake in front of a plain, evenly lit background.",
    ),
  };
}
