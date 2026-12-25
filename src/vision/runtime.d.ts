// The alpha bundles the verified WASM-only ESM. Only drawing tests substitute a double.
declare module "picproper-ort" {
  export const env: {
    wasm: { numThreads: number; proxy: boolean; wasmBinary: Uint8Array };
    logLevel: string;
  };
  export class Tensor {
    constructor(type: "float32", data: Float32Array, dims: number[]);
    data: Float32Array;
    dispose(): void;
  }
  export class InferenceSession {
    static create(
      bytes: Uint8Array,
      options: { executionProviders: string[] },
    ): Promise<InferenceSession>;
    run(feeds: Record<string, Tensor>): Promise<Record<string, Tensor>>;
  }
}
