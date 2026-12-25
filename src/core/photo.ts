import { orientBitmap, readOrientation } from "./orientation";
import { checkChunkCrc, checkPngRows } from "./png";

const maxBytes = 32 * 1024 * 1024;
const previewEdge = 1280;

export class PhotoError extends Error {}

const unreadable = "We couldn’t read that photo. Try another JPEG or PNG, or save a fresh copy.";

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
  for (let offset = 8; offset + 12 <= data.byteLength; ) {
    const start = offset;
    const length = data.getUint32(offset);
    const chunk = String.fromCharCode(...new Uint8Array(data.buffer, offset + 4, 4));
    offset += length + 12;
    if (offset > data.byteLength) break;
    if ((data.getUint8(start + 4) & 0x20) === 0 || chunk === "eXIf") {
      checkChunkCrc(data, start, offset);
    }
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
      await checkPngRows(data, parts);
      return { width, height, pngExif };
    }
  }
  throw new PhotoError(unreadable);
}

function checkJpeg(data: DataView) {
  let frame: { width: number; height: number } | undefined;
  let scanned = false;
  let offset = 2;
  while (offset < data.byteLength && data.getUint8(offset) === 0xff) {
    while (data.getUint8(offset) === 0xff) offset++;
    const marker = data.getUint8(offset++);
    if (marker === 0xd8) break;
    if (marker === 0xd9) {
      if (frame && scanned) return { ...frame, jpegEnd: offset };
      break;
    }
    const length = data.getUint16(offset);
    if (length < 2 || offset + length > data.byteLength) break;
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
    throw new PhotoError("That file is too large. Choose a JPEG or PNG up to 32 MiB.");
  }
  try {
    const data = new DataView(await file.arrayBuffer());
    if (data.getUint16(0) === 0xffd8) {
      return { ...checkJpeg(data), bytes: new Blob([data], { type: "image/jpeg" }) };
    }
    if (data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a) {
      return { ...(await checkPng(data)), bytes: new Blob([data], { type: "image/png" }) };
    }
    throw new PhotoError("Choose a JPEG or PNG. For other formats, convert a copy on your device.");
  } catch (error) {
    throw error instanceof PhotoError ? error : new PhotoError(unreadable);
  }
}

export async function decodePhoto({ bytes, width, height, jpegEnd, pngExif }: PhotoSource) {
  try {
    // Ultra HDR JPEGs can append a gain map after the primary still's EOI.
    let source = jpegEnd && jpegEnd < bytes.size ? bytes.slice(0, jpegEnd, bytes.type) : bytes;
    // PNG eXIf support varies by engine. Omit it only from the decoder input,
    // then apply the tag once regardless of native orientation behavior.
    if (pngExif) {
      const { start, end } = pngExif;
      source = new Blob([bytes.slice(0, start), bytes.slice(end)], { type: bytes.type });
    }
    const image = await createImageBitmap(source, { imageOrientation: "from-image" });
    if (
      (image.width === width && image.height === height) ||
      (bytes.type === "image/jpeg" && image.width === height && image.height === width)
    ) {
      return pngExif ? orientBitmap(image, pngExif.orientation) : image;
    }
    image.close();
    throw new PhotoError(unreadable);
  } catch {
    throw new PhotoError(unreadable);
  }
}

export function makePreview(image: ImageBitmap) {
  const scale = Math.min(1, previewEdge / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new PhotoError(unreadable);
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}
