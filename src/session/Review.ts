import { type CropResult, type Frame, fitCrop, projectFrame } from "../core/geometry";
import { type Age, warningText } from "../profiles/usPassportPrint";
import type { Photo, Revision } from "./PhotoSession";

// Pan the photo in tile pixels. Zoom (%) and rotation (°) are relative to the fit.
export const automatic = Object.freeze({ horizontal: 0, vertical: 0, zoom: 100, rotation: 0 });
export type Framing = Readonly<Record<keyof typeof automatic, number>>;

export interface Approval extends Revision {
  readonly age: Age;
  readonly override: boolean;
  readonly tile: ImageData;
}

export interface CropChecks {
  readonly warnings: readonly string[];
  readonly unavailable: readonly string[];
}

export interface Review {
  readonly framing: Framing;
  readonly projection: ReturnType<typeof projectFrame>;
  readonly crop: CropResult;
  readonly checks?: CropChecks;
  readonly pixels?: { readonly tile: ImageData; readonly canvas: HTMLCanvasElement };
  readonly error?: string;
  readonly approval?: Approval;
}

export function reviewWarnings({ crop, checks }: Review) {
  const warnings = crop.findings
    .filter((item) => item.severity === "warning")
    .map(({ code }) => warningText[code]);
  return warnings.concat(checks?.warnings ?? []);
}

function adjusted(base: Frame, { horizontal, vertical, zoom, rotation }: Framing): Frame {
  const scale = (base.scale * zoom) / 100;
  const degrees = base.rotation + rotation;
  const angle = (degrees * Math.PI) / 180;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // Invert the requested translation in the new axes, not the previous edit's axes.
  return {
    center: {
      x: base.center.x - (c * horizontal + s * vertical) / scale,
      y: base.center.y - (c * vertical - s * horizontal) / scale,
    },
    scale,
    rotation: degrees,
  };
}

export function startReview(photo: Photo, age: Age, framing: Framing): Review {
  const { alignment } = photo;
  if (alignment.state !== "confirmed") throw new Error("Confirm the points first.");
  const { marks, crop: fit } = alignment;
  const frame = framing === automatic ? fit.frame : adjusted(fit.frame, framing);
  const crop = framing === automatic ? fit : fitCrop({ source: photo, age, marks }, frame);
  const projection = crop.ok ? crop : projectFrame(frame, marks);
  return { framing, crop, projection };
}

export function display(tile: ImageData) {
  const canvas = document.createElement("canvas");
  canvas.width = tile.width;
  canvas.height = tile.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas");
  context.putImageData(tile, 0, 0);
  return Object.freeze({ tile, canvas });
}
