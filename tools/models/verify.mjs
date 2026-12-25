import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { chromium, firefox, webkit } from "@playwright/test";
import { observePrivacy } from "../../tests/observePrivacy.ts";
import assets from "./assets.json" with { type: "json" };

const origin = "http://127.0.0.1:4173/";
const tolerances = {
  regressors: 0.002,
  classificators: 0.002,
  Identity: 0.003,
  Identity_1: 0.001,
  Identity_2: 0.000001,
};
const files = new Map();
for (const [group, entries] of Object.entries(assets)) {
  for (const [name, digest] of Object.entries(entries)) {
    const body = await readFile(`.models/${group}/${name}`);
    assert.equal(createHash("sha256").update(body).digest("hex"), digest, name);
    if (group === "notices") continue;
    if (group === "candidate") {
      console.log(`${name}: ${body.length} bytes, ${gzipSync(body, { level: 9 }).length} gzip`);
    }
    const contentType = name.endsWith("js")
      ? "text/javascript"
      : name.endsWith(".wasm")
        ? "application/wasm"
        : "application/octet-stream";
    files.set(origin + name, { group, body, contentType });
  }
}
for (const reference of [true, false]) {
  // Only the old TFLite test runtime needs JS code generation. Close its
  // document before evaluating the candidate under a separate policy.
  files.set(origin + (reference ? "reference" : "candidate"), {
    group: reference ? "reference" : "candidate",
    contentType: "text/html",
    body: `<!doctype html><meta http-equiv="Content-Security-Policy"
      content="default-src 'none'; script-src 'self' '${reference ? "unsafe-eval" : "wasm-unsafe-eval"}'; connect-src 'self'">
      ${reference ? '<script src="./tflite_web_api_cc_simd.js"></script>' : ""}
      <body></body>`,
  });
}

function charts() {
  window.charts = [128, 256].map((size, i) => {
    return ["flat", "ramp", "tiles"].map((pattern) => {
      const image = new Float32Array(size * size * 3);
      for (let j = 0; j < image.length; j++) {
        const x = Math.floor(j / 3) % size;
        const y = Math.floor(j / (3 * size));
        const c = j % 3;
        let value = 128;
        if (pattern === "ramp") value = (x * 3 + y * 5 + c * 73) % 256;
        if (pattern === "tiles") value = (Math.floor(x / 11) + Math.floor(y / 7) + c) % 2 ? 255 : 0;
        image[j] = i === 0 ? (value - 127.5) / 127.5 : value / 255;
      }
      return image;
    });
  });
}

async function referenceResults() {
  async function bytes(path) {
    return new Uint8Array(await (await fetch(path)).arrayBuffer());
  }
  const lite = await window.tflite_web_api_ModuleFactory({
    wasmBinary: await bytes("tflite_web_api_cc_simd.wasm"),
  });
  const refs = [];
  for (const [i, file] of ["face_detector.tflite", "face_landmarks_detector.tflite"].entries()) {
    const data = await bytes(file);
    const ptr = lite._malloc(data.length);
    lite.HEAPU8.set(data, ptr);
    const result = lite.TFLiteWebModelRunner.CreateFromBufferAndOptions(ptr, data.length, {
      numThreads: 1,
      enableProfiling: false,
      maxProfilingBufferEntries: 1024,
    });
    if (!result.ok()) throw new Error("TFLite initialization failed");
    const runner = result.value();
    const inputs = runner.GetInputs();
    const size = i === 0 ? 128 : 256;
    if (inputs.size() !== 1 || inputs.get(0).shape !== `1,${size},${size},3`) {
      throw new Error("Unexpected TFLite input");
    }
    refs.push(
      window.charts[i].map((image) => {
        inputs.get(0).data().set(image);
        if (!runner.Infer()) throw new Error("TFLite inference failed");
        const outputs = runner.GetOutputs();
        const tensors = {};
        for (let j = 0; j < outputs.size(); j++) {
          const output = outputs.get(j);
          const data = output.data();
          if (!(data instanceof Float32Array) || !data.every(Number.isFinite)) {
            throw new Error("Invalid TFLite output");
          }
          tensors[output.name] = { shape: output.shape, data: Array.from(data) };
        }
        outputs.delete();
        return tensors;
      }),
    );
    inputs.delete();
    runner.delete();
    lite._free(ptr);
  }
  return refs;
}

async function preload() {
  async function bytes(path) {
    return new Uint8Array(await (await fetch(path)).arrayBuffer());
  }
  const start = performance.now();
  const [wasm, detector, mesh] = await Promise.all(
    ["ort-wasm-simd-threaded.wasm", "blazeface.onnx", "mesh.onnx"].map(bytes),
  );
  const policy = document.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = "connect-src 'none'";
  document.head.append(policy);
  window.inputs = { wasm, models: [detector, mesh], loadMs: performance.now() - start };
}

async function initialize() {
  const { wasm, models } = window.inputs;
  const start = performance.now();
  const ort = await import("./ort.wasm.bundle.min.mjs");
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmBinary = wasm;
  const sessions = [];
  for (const model of models) {
    sessions.push(await ort.InferenceSession.create(model, { executionProviders: ["wasm"] }));
  }
  window.runtimes = { sessions, ort, initMs: performance.now() - start };
}

async function compare(refs) {
  const { loadMs } = window.inputs;
  const { ort, sessions, initMs } = window.runtimes;
  const deltas = {};
  const firstMs = [];
  for (const [i, session] of sessions.entries()) {
    const size = i === 0 ? 128 : 256;
    const dims = [1, size, size, 3];
    const input = i === 0 ? "input" : "input_12";
    const names =
      i === 0 ? ["regressors", "classificators"] : ["Identity", "Identity_1", "Identity_2"];
    if (session.inputNames.join() !== input || session.outputNames.join() !== names.join()) {
      throw new Error("Unexpected graph signature");
    }
    for (const [pattern, image] of window.charts[i].entries()) {
      const tensor = new ort.Tensor("float32", image, dims);
      const start = performance.now();
      const outputs = await session.run({ [input]: tensor });
      if (pattern === 0) firstMs.push(performance.now() - start);
      const expected = refs[i][pattern];
      if (Object.keys(expected).length !== names.length)
        throw new Error("Unexpected reference output count");
      for (const name of names) {
        const actual = outputs[name];
        const reference = expected[name];
        const target = reference.data;
        if (
          actual.dims.join() !== reference.shape ||
          !(actual.data instanceof Float32Array) ||
          !target.length ||
          actual.data.length !== target.length
        )
          throw new Error(`Unexpected tensor: ${name}`);
        let max = 0;
        for (let j = 0; j < target.length; j++) {
          max = Math.max(max, Math.abs(target[j] - actual.data[j]));
        }
        if (!Number.isFinite(max)) throw new Error(`Nonfinite result: ${name}`);
        deltas[name] = Math.max(deltas[name] ?? 0, max);
        actual.dispose();
      }
      tensor.dispose();
    }
    await session.release();
  }
  return { loadMs, initMs, firstMs, deltas };
}

for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const pending = new Map(files);
    const errors = [];
    let phase = "reference";
    // Intercept everything. No web server, forwarding or external requests.
    await context.route("**/*", (route) => {
      const request = route.request();
      const file = pending.get(request.url());
      if (file?.group !== phase || request.method() !== "GET") {
        errors.push("unexpected request");
        return route.abort();
      }
      pending.delete(request.url());
      return route.fulfill({ body: file.body, contentType: file.contentType });
    });
    await context.routeWebSocket("**/*", (socket) => {
      errors.push("socket");
      return socket.close();
    });
    context.on("requestfailed", () => errors.push("failed request"));
    const reference = await context.newPage();
    reference.on("pageerror", () => errors.push("reference page error"));
    await reference.goto(`${origin}reference`);
    await reference.evaluate(charts);
    const refs = await reference.evaluate(referenceResults);
    await reference.close();
    phase = "candidate";
    const page = await context.newPage();
    page.on("pageerror", () => errors.push("page error"));
    await page.goto(`${origin}candidate`);
    await page.evaluate(charts);
    await page.evaluate(preload);
    page.on("console", () => errors.push("console or privacy event"));
    await page.evaluate(observePrivacy, "");
    await page.evaluate(initialize);
    assert.equal(pending.size, 0, "Missing startup assets");
    phase = "offline";
    await context.setOffline(true);
    const result = await page.evaluate(compare, refs);
    await context.close();
    assert.deepEqual(errors, []);
    console.log(`${engine.name()} ${browser.version()}: ${files.size} local GETs, 0 later`, result);
    for (const [name, limit] of Object.entries(tolerances)) {
      assert.ok(result.deltas[name] <= limit, `${name} exceeds absolute tolerance ${limit}`);
    }
  } finally {
    await browser.close();
  }
}
