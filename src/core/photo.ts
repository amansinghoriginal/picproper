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
  readonly lateExif?: { start: number; end: number };
}

async function checkPng(data: DataView<ArrayBuffer>) {
  if (data.getUint32(8) !== 13 || data.getUint32(12) !== 0x49484452)
    throw new PhotoError(unreadable);
  const width = data.getUint32(16);
  const height = data.getUint32(20);
  checkSize(width, height);
  const parts: BlobPart[] = [];
  let lateExif: PhotoSource["lateExif"];
  for (let offset = 33; offset + 12 <= data.byteLength; ) {
    const start = offset;
    const length = data.getUint32(offset);
    const chunk = String.fromCharCode(...new Uint8Array(data.buffer, offset + 4, 4));
    offset += length + 12;
    if (offset > data.byteLength) break;
    if (chunk === "acTL") {
      throw new PhotoError("Choose a still photo instead of an animated PNG.");
    }
    if (chunk === "eXIf" && parts.length) lateExif = { start, end: offset };
    if (chunk === "IDAT" && length) {
      parts.push(new Uint8Array(data.buffer, start + 8, length));
    }
    if (chunk === "IEND" && !length && parts.length) {
      // Some decoders return a blank bitmap for corrupt PNG data. Check the
      // compressed stream without keeping a second full-size pixel buffer.
      const channels = [1, 0, 3, 1, 2, 0, 4][data.getUint8(25)];
      const depth = data.getUint8(24);
      if (!channels || ![1, 2, 4, 8, 16].includes(depth)) break;
      const bytes = height * (1 + Math.ceil((width * channels * depth) / 8));
      const interlaced = data.getUint8(28) === 1;
      const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream("deflate"));
      let size = 0;
      for await (const block of stream) {
        size += block.length;
        // Adam7 can split a row into seven passes, each with padding and a filter byte.
        if (size > bytes + (interlaced ? 14 * height : 0)) throw new PhotoError(unreadable);
      }
      if (size < bytes) break;
      return { width, height, lateExif };
    }
  }
  throw new PhotoError(unreadable);
}

function checkJpeg(data: DataView) {
  let frame: { width: number; height: number } | undefined;
  let offset = 2;
  while (offset < data.byteLength && data.getUint8(offset) === 0xff) {
    while (data.getUint8(offset) === 0xff) offset++;
    const marker = data.getUint8(offset++);
    const length = data.getUint16(offset);
    if (length < 2 || offset + length > data.byteLength) break;
    // Check the frame before letting the native decoder allocate a pixel buffer.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (frame || length < 8) break;
      frame = checkSize(data.getUint16(offset + 5), data.getUint16(offset + 3));
    }
    offset += length;
    if (marker === 0xda) {
      if (frame && data.getUint16(data.byteLength - 2) === 0xffd9) return frame;
      break;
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

export async function decodePhoto({ bytes, width, height, lateExif }: PhotoSource) {
  try {
    // Browsers ignore PNG orientation after the pixel data. Present that chunk
    // just after IHDR to the decoder without changing the stored original.
    let source = bytes;
    if (lateExif) {
      const { start, end } = lateExif;
      source = new Blob(
        [bytes.slice(0, 33), bytes.slice(start, end), bytes.slice(33, start), bytes.slice(end)],
        { type: bytes.type },
      );
    }
    // Let the same decoder apply EXIF exactly once for both preview and full-size use.
    const image = await createImageBitmap(source, { imageOrientation: "from-image" });
    if (
      (image.width === width && image.height === height) ||
      (image.width === height && image.height === width)
    )
      return image;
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
