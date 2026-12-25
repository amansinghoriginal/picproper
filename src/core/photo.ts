import { checkProfile, decodeOptions, pngProfile, UnsupportedColor, verifyColor } from "./color";
import type { ColorChart } from "./colorCharts";
import { checkHeif } from "./heif";
import { orientBitmap, readOrientation, supportsExifColor } from "./orientation";
import { checkChunkCrc, checkPngRows } from "./png";

export const photoAccept = "image/jpeg,image/png,image/heic,image/heif,.heic,.heif";

const maxBytes = 32 * 1024 * 1024;
const previewEdge = 1280;

export class PhotoError extends Error {}

const unreadable = "We couldn’t read that photo. Try another JPEG or PNG, or save a fresh copy.";
const convert = "On your device, export a high-quality JPEG copy in sRGB, then choose that copy.";
const unsupportedHeif = `This browser couldn’t open that HEIC or HEIF still. ${convert}`;
const unsupportedColor = `We couldn’t verify that photo’s colors. ${convert}`;

function checkSize(width: number, height: number) {
  if (!width || !height) throw new PhotoError(unreadable);
  if (width > 8192 || height > 8192 || width * height > 25_000_000) {
    throw new PhotoError(
      "That photo is too large. Choose a copy up to 25 megapixels and 8,192 pixels per side.",
    );
  }
  return { width, height };
}

export interface PhotoSource {
  readonly bytes: Blob;
  readonly width: number;
  readonly height: number;
  readonly chart?: ColorChart;
  readonly jpegEnd?: number;
  readonly pngExif?: { start: number; end: number; orientation: number };
}

async function checkPng(data: DataView<ArrayBuffer>) {
  if (data.getUint32(8) !== 13 || data.getUint32(12) !== 0x49484452)
    throw new PhotoError(unreadable);
  const width = data.getUint32(16);
  const height = data.getUint32(20);
  checkSize(width, height);
  const parts: BlobPart[] = [];
  let pngExif: PhotoSource["pngExif"];
  let chart: ColorChart | undefined;
  let colorTagged = false;
  let standardChromaticity = true;
  for (let offset = 8; offset + 12 <= data.byteLength; ) {
    const start = offset;
    const length = data.getUint32(offset);
    const chunk = String.fromCharCode(...new Uint8Array(data.buffer, offset + 4, 4));
    offset += length + 12;
    if (offset > data.byteLength) break;
    if (
      (data.getUint8(start + 4) & 0x20) === 0 ||
      ["eXIf", "iCCP", "sRGB", "cICP", "cHRM", "gAMA"].includes(chunk)
    ) {
      checkChunkCrc(data, start, offset);
    }
    if (chunk === "iCCP" || chunk === "sRGB" || chunk === "cICP") {
      if (colorTagged || parts.length) throw new UnsupportedColor();
      colorTagged = true;
      if (chunk === "iCCP") {
        const profile = await pngProfile(new Uint8Array(data.buffer, start + 8, length));
        if (profile === "p3") chart = "png";
      }
      if (chunk === "sRGB" && (length !== 1 || data.getUint8(start + 8) > 3))
        throw new UnsupportedColor();
      if (chunk === "cICP" && (length !== 4 || data.getUint32(start + 8) !== 0x010d0001))
        throw new UnsupportedColor();
    }
    // Legacy PNG color chunks are fallbacks when no higher-priority tag is present.
    if (chunk === "cHRM") {
      const srgb = [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000];
      standardChromaticity &&=
        length === 32 && srgb.every((n, i) => n === data.getUint32(start + 8 + 4 * i));
    }
    if (chunk === "gAMA")
      standardChromaticity &&= length === 4 && Math.abs(data.getUint32(start + 8) - 45455) < 10;
    if (chunk === "acTL") {
      throw new PhotoError("Choose a still photo instead of an animated PNG.");
    }
    if (chunk === "eXIf") {
      if (pngExif) break;
      const orientation = readOrientation(new DataView(data.buffer, start + 8, length));
      pngExif = { start, end: offset, orientation };
    }
    if (chunk === "IDAT" && length) {
      parts.push(new Uint8Array(data.buffer, start + 8, length));
    }
    if (chunk === "IEND" && !length && parts.length) {
      if (!colorTagged && !standardChromaticity) throw new UnsupportedColor();
      await checkPngRows(data, parts);
      return { width, height, pngExif, chart };
    }
  }
  throw new PhotoError(unreadable);
}

function checkJpeg(data: DataView) {
  let frame: { width: number; height: number } | undefined;
  let scanned = false;
  let colorTagged = false;
  let exifSupported = true;
  let chart: ColorChart | undefined;
  let offset = 2;
  while (offset < data.byteLength && data.getUint8(offset) === 0xff) {
    while (data.getUint8(offset) === 0xff) offset++;
    const marker = data.getUint8(offset++);
    if (marker === 0xd8) break;
    if (marker === 0xd9) {
      // A valid embedded ICC profile takes precedence even if it follows EXIF.
      if (!colorTagged && !exifSupported) throw new UnsupportedColor();
      if (frame && scanned) return { ...frame, jpegEnd: offset, chart };
      break;
    }
    const length = data.getUint16(offset);
    if (length < 2 || offset + length > data.byteLength) break;
    if (
      marker === 0xe1 &&
      length >= 8 &&
      data.getUint32(offset + 2) === 0x45786966 &&
      data.getUint16(offset + 6) === 0
    ) {
      // Orientation and color can arrive in different APP1 segments.
      try {
        exifSupported &&= supportsExifColor(new DataView(data.buffer, offset + 8, length - 8));
      } catch {
        exifSupported = false;
      }
    }
    if (
      marker === 0xe2 &&
      length >= 14 &&
      String.fromCharCode(...new Uint8Array(data.buffer, offset + 2, 12)) === "ICC_PROFILE\0"
    ) {
      if (colorTagged || scanned || length < 16 || data.getUint16(offset + 14) !== 0x0101)
        throw new UnsupportedColor();
      colorTagged = true;
      const profile = new DataView(data.buffer, offset + 16, length - 16);
      if (checkProfile(profile) === "p3") chart = "jpeg";
    }
    // Check the frame before letting the native decoder allocate a pixel buffer.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (frame || length < 8) break;
      frame = checkSize(data.getUint16(offset + 5), data.getUint16(offset + 3));
    }
    offset += length;
    if (marker === 0xda) {
      if (!frame || length < 8 || length !== 6 + 2 * data.getUint8(offset - length + 2)) break;
      // Each progressive or baseline scan must contain entropy data. A stuffed
      // FF represents a pixel-data byte; restart markers alone aren't data.
      let pixels = false;
      while (offset < data.byteLength) {
        if (data.getUint8(offset) !== 0xff) {
          pixels = true;
          offset++;
          continue;
        }
        const code = data.getUint8(offset + 1);
        if (code === 0) pixels = true;
        else if (code < 0xd0 || code > 0xd7) break;
        offset += 2;
      }
      if (!pixels) break;
      scanned = true;
    }
  }
  throw new PhotoError(unreadable);
}

export async function readPhoto(file: Blob): Promise<PhotoSource> {
  if (file.size > maxBytes) {
    throw new PhotoError("That file is too large. Choose a photo up to 32 MiB.");
  }
  try {
    const data = new DataView(await file.arrayBuffer());
    if (data.getUint16(0) === 0xffd8) {
      return { ...checkJpeg(data), bytes: new Blob([data], { type: "image/jpeg" }) };
    }
    if (data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a) {
      return { ...(await checkPng(data)), bytes: new Blob([data], { type: "image/png" }) };
    }
    if (data.byteLength >= 8 && data.getUint32(4) === 0x66747970) {
      try {
        return { ...checkHeif(data, checkSize), bytes: new Blob([data], { type: "image/heic" }) };
      } catch (error) {
        if (error instanceof PhotoError || error instanceof UnsupportedColor) throw error;
        throw new PhotoError(unsupportedHeif);
      }
    }
    throw new PhotoError(
      "Choose a JPEG or PNG, or convert a copy to high-quality JPEG on your device.",
    );
  } catch (error) {
    if (error instanceof UnsupportedColor) throw new PhotoError(unsupportedColor);
    throw error instanceof PhotoError ? error : new PhotoError(unreadable);
  }
}

export async function decodePhoto(
  { bytes, width, height, jpegEnd, pngExif, chart }: PhotoSource,
  current: () => boolean,
) {
  if (chart) {
    try {
      await verifyColor(chart);
    } catch {
      throw new PhotoError(bytes.type === "image/heic" ? unsupportedHeif : unsupportedColor);
    }
  }
  if (!current()) return;
  try {
    // Ultra HDR JPEGs can append a gain map after the primary still's EOI.
    let source = jpegEnd && jpegEnd < bytes.size ? bytes.slice(0, jpegEnd, bytes.type) : bytes;
    // PNG eXIf support varies by engine. Omit it only from the decoder input,
    // then apply the tag once regardless of native orientation behavior.
    if (pngExif) {
      const { start, end } = pngExif;
      source = new Blob([bytes.slice(0, start), bytes.slice(end)], { type: bytes.type });
    }
    const image = await createImageBitmap(source, decodeOptions);
    // Native decoding cannot be interrupted. Avoid another full-size conversion surface.
    if (!current()) {
      image.close();
      return;
    }
    if (
      (image.width === width && image.height === height) ||
      (bytes.type === "image/jpeg" && image.width === height && image.height === width)
    ) {
      return orientBitmap(image, pngExif?.orientation ?? 1, !!chart);
    }
    image.close();
  } catch {
    // Reject missing native codecs and corrupt streams identically per file.
  }
  throw new PhotoError(bytes.type === "image/heic" ? unsupportedHeif : unreadable);
}

export function makePreview(image: ImageBitmap) {
  const scale = Math.min(1, previewEdge / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d", { colorSpace: "srgb" });
  if (!context) throw new PhotoError(unreadable);
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}
