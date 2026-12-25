import assert from "node:assert/strict";
import { decode } from "jpeg-js";

// jpeg-js ignores optional segments and can stop early. Check the complete
// marker sequence separately before decoding the downloaded file.
export function readPrintJpeg(file: Buffer, width: number, height: number) {
  assert.equal(file.readUInt16BE(), 0xffd8);
  let offset = 2;
  function read(marker: number) {
    assert.equal(file.readUInt16BE(offset), marker);
    const length = file.readUInt16BE(offset + 2);
    assert(length >= 2);
    const start = offset + 4;
    offset += length + 2;
    assert(offset <= file.length);
    return file.subarray(start, offset);
  }
  const quantization = read(0xffdb);
  assert.equal(quantization[0], 0);
  assert.deepEqual(quantization.subarray(1), Buffer.alloc(64, 1));
  const frame = read(0xffc0);
  assert.equal(frame[0], 8);
  assert.equal(frame.readUInt16BE(1), height);
  assert.equal(frame.readUInt16BE(3), width);
  assert.deepEqual(frame.subarray(5), Buffer.from("03011100021100031100", "hex"));
  const tables = read(0xffc4);
  let cursor = 0;
  for (const id of [0, 16]) {
    assert.equal(tables[cursor], id);
    const counts = tables.subarray(cursor + 1, cursor + 17);
    cursor += 17 + counts.reduce((sum, n) => sum + n, 0);
  }
  assert.equal(cursor, tables.length);
  assert.deepEqual(read(0xffda), Buffer.from("03010002000300003f00", "hex"));
  const start = offset;
  while (offset < file.length - 2) {
    if (file[offset++] === 255) assert.equal(file[offset++], 0);
  }
  assert(offset > start);
  assert.deepEqual(file.subarray(offset), Buffer.of(255, 217));

  const image = decode(file, {
    tolerantDecoding: false,
    maxResolutionInMP: 3,
    maxMemoryUsageInMB: 64,
    formatAsRGBA: false,
  });
  assert.equal(image.width, width);
  assert.equal(image.height, height);
  assert.equal(image.data.length, width * height * 3);
  return image.data;
}
