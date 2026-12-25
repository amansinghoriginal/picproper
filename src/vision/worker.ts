import { env, InferenceSession, Tensor } from "picproper-ort";
import type { Size } from "../core/geometry";
import { extract, extraFaces, input, oneFace, square } from "./landmarks";

async function run<T>(
  session: InferenceSession,
  size: 128 | 256,
  rgb: Float32Array,
  read: (outputs: Record<string, Tensor>) => T,
) {
  const tensor = new Tensor("float32", rgb, [1, size, size, 3]);
  let outputs: Record<string, Tensor> = {};
  try {
    outputs = await session.run({ [size === 128 ? "input" : "input_12"]: tensor });
    return read(outputs);
  } finally {
    rgb.fill(0);
    tensor.dispose();
    for (const output of Object.values(outputs)) {
      output.data.fill(0);
      output.dispose();
    }
  }
}

async function initialize(wasm: ArrayBuffer, detector: ArrayBuffer, mesh: ArrayBuffer) {
  env.logLevel = "fatal";
  env.wasm.numThreads = 1;
  env.wasm.proxy = false;
  env.wasm.wasmBinary = new Uint8Array(wasm);
  const create = (bytes: ArrayBuffer) =>
    InferenceSession.create(new Uint8Array(bytes), { executionProviders: ["wasm"] });
  const detect = await create(detector);
  const landmarks = await create(mesh);

  const locate = (image: ImageData, finalCrop = false) =>
    run(detect, 128, input(image, square(image), 128), ({ classificators, regressors }) => {
      if (!classificators || !regressors) throw new Error("Detector outputs");
      const decide = finalCrop ? extraFaces : oneFace;
      return decide(image, classificators.data, regressors.data);
    });
  const suggest = (image: ImageData, original: Size, region: ReturnType<typeof square>) =>
    run(landmarks, 256, input(image, region, 256), ({ Identity, Identity_1 }) => {
      if (!Identity || Identity_1?.data.length !== 1) throw new Error("Mesh outputs");
      return extract(image, original, region, Identity.data, Number(Identity_1.data[0]));
    });

  // Exercise both graphs before selection, even if no subsequent control
  // clears the detector. Neither warmup result is a suggestion.
  const blank = new ImageData(256, 256);
  await locate(blank);
  await suggest(blank, blank, square(blank));
  self.onmessage = async ({ data: { id, image, original } }) => {
    try {
      const region = await locate(image, !original);
      const result =
        region && typeof region !== "string" ? await suggest(image, original, region) : region;
      self.postMessage({ id, result });
    } catch {
      self.postMessage(null);
    } finally {
      image.data.fill(0);
    }
  };
  self.postMessage("ready");
}

self.onmessage = ({ data }) => {
  self.onmessage = null;
  initialize(data.wasm, data.detector, data.mesh).catch(() => self.postMessage(null));
};
