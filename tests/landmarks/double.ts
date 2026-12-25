// Synthetic graph outputs only. The real worker still handles image sampling,
// anchor decoding, projection, tensor disposal and replies.
export const env = { wasm: {} };

export class Tensor {
  readonly data: Float32Array;
  constructor(data: Float32Array | string, rgb?: Float32Array) {
    this.data = typeof data === "string" ? (rgb ?? new Float32Array()) : data;
  }
  dispose() {}
}

export class InferenceSession {
  static create() {
    return new InferenceSession();
  }

  run(feeds: Record<string, Tensor>) {
    if (feeds.input) {
      const scores = new Float32Array(896).fill(-10);
      const boxes = new Float32Array(896 * 16);
      // Sample the blue channel across the drawings, above the diagonal
      // on the empty card. No labels, filenames or sequence numbers enter
      // the worker. Both of the first two anchors are centered at (4, 4).
      const rgb = feeds.input.data;
      const painted = (x: number) => Number(rgb[3 * (52 * 128 + x) + 2]) < 0.8;
      if (painted(64)) {
        scores[0] = 3;
        boxes.set([60, 60, 64, 64, 47, 47, 73, 47]);
      } else if (painted(32) && painted(96)) {
        scores.set([3, 2]);
        boxes.set([28, 60, 40, 40, 20, 52, 36, 52]);
        boxes.set([92, 60, 40, 40, 84, 52, 100, 52], 16);
      } else if (painted(4)) {
        scores[0] = 3;
        boxes.set([4, 60, 64, 64, -9, 47, 17, 47]);
      }
      return { classificators: new Tensor(scores), regressors: new Tensor(boxes) };
    }
    const mesh = new Float32Array(478 * 3);
    const pixel = (x: number) => 128 + ((x - 300) * 256) / 450;
    for (const i of [33, 133, 362, 263]) mesh.set([pixel(i < 200 ? 240 : 360), pixel(240)], 3 * i);
    mesh.set([pixel(300), pixel(420)], 3 * 152);
    return { Identity: new Tensor(mesh), Identity_1: new Tensor(Float32Array.of(3)) };
  }
}
