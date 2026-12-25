import { readFileSync } from "node:fs";
import type { Marks, Point } from "../../src/core/geometry.ts";
import { type Age, ages } from "../../src/profiles/usPassportPrint.ts";

export type Landmarks = Omit<Marks, "crown">;
export const defects = ["blur", "clipping", "shadow", "color", "pattern"] as const;
export type Quality = Partial<Record<(typeof defects)[number], boolean>>;
type Variant =
  "original" | "tilt" | "partial" | "pair" | "soft-background" | (typeof defects)[number];

export type Sample = {
  split: "calibration" | "held-out";
  age: Age | "none";
  variant: Variant;
  svg: string;
  // null: no safe single-face suggestion. Omitted: not scored for this task.
  suggestion?: Landmarks | null;
  quality?: Quality;
};

function marks(left: number, right: number, y: number, chin: number): Landmarks {
  return { leftEye: { x: left, y }, rightEye: { x: right, y }, chin: { x: 300, y: chin } };
}

// Visual estimates from gridded renders, independent of the control generator.
const references = {
  Adult: marks(229, 371, 281, 435),
  Child: marks(229, 371, 281, 435),
  Baby: marks(227, 373, 287, 445),
};

function control(age: Age) {
  const [skin, points] = (
    {
      Adult: ["#77442e", marks(240, 360, 240, 420)],
      Child: ["#ce895b", marks(235, 365, 253, 410)],
      Baby: ["#f0bb93", marks(225, 375, 265, 400)],
    } as const
  )[age];
  const covering =
    age === "Adult" ? '<ellipse cx="300" cy="275" rx="190" ry="245" fill="#33455a"/>' : "";
  const eye = ({ x, y }: Point) => `<circle cx="${x}" cy="${y}" r="10"/>`;
  const svg = `${covering}
    <ellipse cx="300" cy="240" rx="${age === "Baby" ? 167 : 144}" ry="${points.chin.y - 240}" fill="${skin}"/>
    <g fill="#21191b" opacity="${age === "Baby" ? 0.45 : 1}">
      ${eye(points.leftEye)}${eye(points.rightEye)}
      <ellipse cx="300" cy="340" rx="31" ry="4"/>
    </g>`;
  return { svg, points };
}

function tilt({ x, y }: Point) {
  const a = Math.PI / 18;
  return {
    x: 300 + Math.cos(a) * (x - 300) - Math.sin(a) * (y - 300),
    y: 300 + Math.sin(a) * (x - 300) + Math.cos(a) * (y - 300),
  };
}

function tile(content: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600">
    <rect width="600" height="600" fill="#fffcf6"/>${content}</svg>`;
}

const blur = '<filter id="blur"><feGaussianBlur stdDeviation="14"/></filter>';
const clean = { blur: false, clipping: false, shadow: false, color: false, pattern: false };

export function* cases(): Generator<Sample> {
  for (const split of ["calibration", "held-out"] as const) {
    yield {
      split,
      age: "none",
      variant: "original",
      suggestion: null,
      svg: tile(
        split === "calibration" ? "" : '<path d="M0 0L600 600" stroke="black" stroke-width="50"/>',
      ),
    };
    for (const age of ages) {
      const { svg, points } =
        split === "calibration"
          ? control(age)
          : {
              svg: readFileSync(new URL(`${age}.svg`, import.meta.url), "utf8"),
              points: references[age],
            };
      const base = { split, age };
      const face = svg.replace('fill="#f2f5ff"', 'fill="none"');
      yield {
        ...base,
        variant: "original",
        svg: tile(svg),
        suggestion: points,
        quality: split === "calibration" ? clean : undefined,
      };
      yield {
        ...base,
        variant: "tilt",
        svg: tile(`<g transform="rotate(10 300 300)">${face}</g>`),
        suggestion: {
          leftEye: tilt(points.leftEye),
          rightEye: tilt(points.rightEye),
          chin: tilt(points.chin),
        },
      };
      yield {
        ...base,
        variant: "partial",
        svg: tile(`<g transform="translate(-300 0)">${face}</g>`),
        suggestion: null,
      };
      yield {
        ...base,
        variant: "pair",
        svg: tile(
          `<g transform="translate(0 150) scale(.5)">${face}<g transform="translate(600)">${face}</g></g>`,
        ),
        suggestion: null,
      };

      const variants = {
        "soft-background": `${blur}<rect width="300" height="600" fill="#f7f5ee" filter="url(#blur)"/>${face}`,
        blur: `${blur}<g filter="url(#blur)">${face}</g>`,
        clipping: `<filter id="clip"><feComponentTransfer color-interpolation-filters="sRGB">
          <feFuncR type="linear" slope="6"/><feFuncG type="linear" slope="6"/><feFuncB type="linear" slope="6"/>
          </feComponentTransfer></filter><g filter="url(#clip)">${face}</g>`,
        shadow: `${face}<rect width="300" height="600" fill="black" opacity=".7"/>`,
        color: `<rect width="600" height="600" fill="#43aec0"/>${face}`,
        pattern: `<path d="M0 100H600M0 300H600M0 500H600" stroke="#395474" stroke-width="80"/>${face}`,
      };
      for (const variant of ["soft-background", ...defects] as const) {
        yield {
          ...base,
          variant,
          svg: tile(variants[variant]),
          quality: variant === "soft-background" ? clean : { [variant]: true },
        };
      }
    }
  }
}
