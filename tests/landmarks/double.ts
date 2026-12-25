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
      scores[0] = 3;
      boxes.set([60, 60, 64, 64, 47, 47, 73, 47]);
      return { classificators: new Tensor(scores), regressors: new Tensor(boxes) };
    }
    const mesh = new Float32Array(478 * 3);
    const pixel = (x: number) => 128 + ((x - 300) * 256) / 450;
    for (const i of [33, 133, 362, 263]) mesh.set([pixel(i < 200 ? 240 : 360), pixel(240)], 3 * i);
    mesh.set([pixel(300), pixel(420)], 3 * 152);
    return { Identity: new Tensor(mesh), Identity_1: new Tensor(Float32Array.of(3)) };
  }
}
