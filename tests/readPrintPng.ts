import assert from "node:assert/strict";
import { crc32, inflateSync } from "node:zlib";

// Independent reader for PicProper downloads, not a general-purpose PNG decoder.
export function readPrintPng(file: Buffer, width: number, height: number) {
  assert.equal(file.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  let cursor = 8;
  function take(name: string) {
    const size = file.readUInt32BE(cursor);
    const start = cursor + 4;
    const end = start + 4 + size;
    assert.equal(file.toString("latin1", start, start + 4), name);
    assert.equal(file.readUInt32BE(end), crc32(file.subarray(start, end)));
    cursor = end + 4;
    return file.subarray(start + 4, end);
  }

  const header = take("IHDR");
  assert.equal(header.readUInt32BE(0), width);
  assert.equal(header.readUInt32BE(4), height);
  assert.deepEqual(header.subarray(8), Buffer.of(8, 2, 0, 0, 0));
  const compressed = take("IDAT");
  assert.equal(take("IEND").length, 0);
  assert.equal(cursor, file.length);

  const stride = width * 3;
  const length = height * (stride + 1);
  const rows = inflateSync(compressed, { maxOutputLength: length, rejectGarbageAfterEnd: true });
  assert.equal(rows.length, length);
  const rgb = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1);
    assert.equal(rows[start], 0);
    rows.copy(rgb, y * stride, start + 1, start + 1 + stride);
  }
  return rgb;
}
