# Local landmark preparation

**Verification only. Do not publish `.models/`.** Neither the editor nor its build imports these files. The current production policy does not permit compiling WebAssembly. This experiment changes neither that policy nor the manual workflow. It tests conversion, not detection quality, suggestion behavior, worker isolation or suitability for passports.

## Reproduce

Use the [project Node and npm versions](../README.md#run-locally), CPython 3.11 or later with HTTPS support, and macOS or Linux on arm64 or x86-64. From a clean checkout:

```sh
npm ci
npx playwright install --only-shell chromium firefox webkit
npm run models:prepare
npm run models:verify
```

Only setup and preparation need network access. The [preparer](../tools/models/prepare.py) uses the Python standard library, `npm pack --ignore-scripts` and an isolated, digest-checked `protoc` executable. It installs no packages globally and runs no package scripts. Downloads go in `.models/sources/`. It checks SHA-256 **before** parsing archives, executing the compiler or translating either member. [File pins](../tools/models/assets.json) cover every candidate, reference and notice file. Verification rechecks those bytes before opening any browser. Discard `.models/` to repeat from scratch. Never accept a changed digest just to get a passing run.

## Weight rights and changes

Google's [Face Landmarker guide](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker#models) identifies the short-range detector and V2 landmark model. Its [linked model repository at a fixed revision](https://huggingface.co/litert-community/MediaPipe-FaceLandmarker/blob/cfb66f449dc5cb9f8dada3d52174d4cdae1c9ef1/README.md) declares Apache-2.0 for the exact `64184e22…e0bc9ff` bundle, matching [Google's float16 v1 archive](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task). Both Google cards separately state “LICENSED UNDER Apache License, Version 2.0” on page 1. This is weight-specific evidence, not an inference from an SDK license.

| Google model and original member | Model card SHA-256 |
| --- | --- |
| [BlazeFace short range](https://storage.googleapis.com/mediapipe-assets/MediaPipe%20BlazeFace%20Model%20Card%20%28Short%20Range%29.pdf), Valentin Bazarevsky, June 9, 2021. `face_detector.tflite` also matches [standalone v1](https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite) byte for byte. | `cd335c06fc0de7807cd815a0777a697932598bcdb28fa98adaaabf847485f758` |
| [Face Mesh V2](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20MediaPipe%20Face%20Mesh%20V2.pdf), Geng Yan and Ivan Grishchenko, September 15, 2022. `face_landmarks_detector.tflite`. | `c6add060f4ebfb37b2690136b6c711c7e5fcb7038baa2649ae3338b83979565a` |

Apache-2.0 permits modification and redistribution and is compatible with GPLv3. Keep the full license, author credits, applicable notices and prominent change information. The four-member archive contains no separate NOTICE. Neither the blendshape model nor the geometry metadata is extracted. The guide and cards are evidence, not app content. Do not use the models for identification or surveillance.

PicProper's [specialized translator](../tools/models/convert.py) reads [TFLite tables](https://github.com/google-ai-edge/LiteRT/blob/v2.5.0/tflite/converter/schema/schema.fbs) only for these exact input hashes. It emits ONNX IR 8, opset 17, with a change notice in each model. Batch is fixed to one. FP16 constants are retained and cast to FP32 for computation; convolution filters, depthwise groups, channel padding and PReLU slopes follow NCHW internally. Transpose back before flattening and at image-shaped outputs. No retraining, new quantization, postprocessing, external tensors or custom operators. Keep the two original members, scripts and file pins with any future corresponding source.

| Candidate | FP32 RGB input, NHWC | Raw FP32 outputs in original order |
| --- | --- | --- |
| `blazeface.onnx` | `input` 1×128×128×3, `(byte − 127.5) / 127.5` | `regressors` 1×896×16, `classificators` 1×896×1. No anchor decoding, sigmoid or suppression. |
| `mesh.onnx` | `input_12` 1×256×256×3, `byte / 255` | `Identity` 1×1×1×1434 (478 xyz triples), `Identity_1` 1×1×1×1 (presence), `Identity_2` 1×1 (auxiliary tongue score). No face crop or mapping back to the source. |

## Tools, runtime and redistribution gate

- Build only: [protobuf 37.1](https://github.com/protocolbuffers/protobuf/releases/tag/v37.1) (BSD-3-Clause), with per-platform release ZIP hashes in the preparer, serializes the pinned [ONNX 1.22.0 schema](https://github.com/onnx/onnx/blob/v1.22.0/onnx/onnx.proto) (Apache-2.0). PicProper's scripts are GPL-3.0-only. Python is a local prerequisite, not redistributed.
- Test only: Google's [`@tensorflow/tfjs-tflite` 0.0.1-alpha.10](https://www.npmjs.com/package/@tensorflow/tfjs-tflite/v/0.0.1-alpha.10) (Apache-2.0). Only the SIMD JS glue and WASM interpreter run, against the unchanged TFLite members. No TensorFlow.js core, MediaPipe SDK or third-party conversion. This older reference glue generates JS functions, so the synthetic reference document alone permits JS evaluation. It is closed before the ONNX document opens. Never include this reference runtime in an app.
- Candidate only: Microsoft [ONNX Runtime Web 1.31.1](https://github.com/microsoft/onnxruntime/tree/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/js/web) (MIT). Use **only** `ort.wasm.bundle.min.mjs` and `ort-wasm-simd-threaded.wasm` from the same pinned package. The [bundle recipe](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/js/web/script/build.ts#L712-L724) and included source map show ORT common/web and a [transformed, minified loader](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/js/web/script/build.ts#L134-L191), not the npm dependency tree or GPU backends. The **standalone** `ort-wasm-simd-threaded.mjs` in the retained archive hashes to `30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3`. It is a rebuild comparison target, not a separate runtime request.
- `.models/notices/` preserves the Apache license, compiler license, Microsoft MIT license, complete `ThirdPartyNotices.txt`, [dependency versions and source digests](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/cmake/deps.txt) and supplemental [Emscripten 4.0.23](https://github.com/emscripten-core/emscripten/tree/7a5d93b50f6a3a35e85a0d2fc9e667b8498e6aed) notices. Review includes MIT Emscripten, musl's copyright file, LLVM runtime notices, Apache-2.0 ONNX, FlatBuffers and Abseil, BSD protobuf and RE2, and MPL-2.0 Eigen.

### Runtime provenance and pending independent rebuild

The checked WASM embeds `ORT Build Info: git-branch=HEAD, git-commit-id=41d4d61f1`. The preparer checks this and uses [41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496](https://github.com/microsoft/onnxruntime/commit/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496), one packaging-validation change after the [v1.31.1 tag](https://github.com/microsoft/onnxruntime/commit/6af1a932e2286d5c58166085d24c68783033edee). The tag would embed a different ID. Cross-check: Microsoft's [Linux x64 release](https://github.com/microsoft/onnxruntime/releases/download/v1.31.1/onnxruntime-linux-x64-1.31.1.tgz) (SHA-256 `c849e36a1ef3e22d4ff217b9d1ce4a3cf5b9467b975610913ae959ad5b16bdc9`) contains that full `GIT_COMMIT_ID` and identical license and notices. Neither this nor the [reported byte-identical rebuild](https://github.com/microsoft/onnxruntime/discussions/34446#discussioncomment-20271117) is a WASM build attestation.

The [read-only PR check](../.github/workflows/runtime.yml) runs only for changes to the listed runtime tools and pins, independently of the editor. Run the focused controls with `python3 -B -m unittest discover -s tools/models -p test_rebuild.py`. Reproduce the build with `/usr/bin/python3 -B tools/models/rebuild.py` from a fresh checkout in a disposable Ubuntu 24.04 x86-64 environment with Git, make, patch, Python 3.12 and tar. Allow network for public sources and tools. The check uses four build jobs, a 90-minute limit and no shared caches, credentials in Git, uploads or publication.

The [script](../tools/models/rebuild.py) checks out the detached revision with recursive submodules, including [emsdk](https://github.com/emscripten-core/emsdk/tree/c0bb220cb6e6f4e0fabb6f6db9efd53390ef5e56). It pins CMake 3.28.6 (BSD-3-Clause), SDK Node 22.16.0 (MIT with bundled notices, npm 10.9.2) and the Linux [Emscripten 4.0.23](https://github.com/emscripten-core/emscripten/tree/7a5d93b50f6a3a35e85a0d2fc9e667b8498e6aed) toolchain archives. The SDK pair must match CMake's cache, PATH and both version checks before compilation. Use it for the [loader postprocessor](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/cmake/onnxruntime_webassembly.cmake#L359-L367) and npm comparison. The MIT SDK installer uses Emscripten's locked production npm tree with install scripts disabled. These are build dependencies only. The runner's base utilities are not a frozen image.

The target follows the [Release parameters](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/tools/ci_build/github/azure-pipelines/templates/web-ci.yml#L142-L150), [SIMD, threads, API exception handling](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/tools/ci_build/github/azure-pipelines/templates/linux-wasm-ci.yml#L54-L57) and [plain WASM job](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/tools/ci_build/github/azure-pipelines/templates/linux-wasm-ci.yml#L117-L127), not JSEP or WebGPU. Preserve the nine-character Git abbreviation. Map compile-time paths with `-ffile-prefix-map` rather than writing outside the checkout. Compare both WASM and standalone loader **byte for byte** against the verified npm archive. A mismatch is a failure, not permission to normalize the binaries or update pins.

#### Inventory and rights review

The [archive SHA-256 list](../tools/models/runtime.sha256) supplements ORT's `cmake/deps.txt` with independent pins for the local source mirror. A downloaded archive is not proof of inclusion. Under `.models/rebuild/`, inspect `extracted.tsv` from [wasm-ld `--why-extract`](https://github.com/llvm/llvm-project/blob/5243501cca02d7e54294d4bb5de0a85b06c40b7d/lld/wasm/Driver.cpp#L866-L883) and `members.txt` for archive members selected before [link-time optimization](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/cmake/adjust_global_compile_flags.cmake#L18-L30). These are conservative inputs, not proof every function survived. The same link's `link.map` and `objects.txt` can show only a merged `.lto.o`. The check requires separate ORT and dependency extraction evidence.

`inputs.txt` conservatively lists checkout-local compiler dependencies including headers; `notices.txt` hashes license and notice files found in the unpacked CMake sources, including unused code. The check reports grouped counts and listing digests only. Repeat in an isolated checkout for detailed review; no binary or source tree is uploaded.

| Source candidates | What to retain and check before distribution |
| --- | --- |
| ORT, GSL, SafeInt, nlohmann JSON, date | MIT license and applicable copyright notices, including file-specific terms. |
| Abseil, FlatBuffers, ONNX, DLPack | Apache-2.0 license, attribution and modification notices; check applicable [ONNX NOTICE](https://github.com/onnx/onnx/blob/v1.22.0/NOTICE) entries rather than assuming all wheel dependencies apply. |
| protobuf, RE2 | BSD notices and disclaimers, plus the [MIT utf8_range license](https://github.com/protocolbuffers/protobuf/blob/v33.6/third_party/utf8_range/LICENSE) and [complete Lucent notice](https://github.com/google/re2/blob/2024-07-02/util/rune.cc) where included. |
| Boost MP11, Eigen | Boost Software License 1.0 for MP11. Preserve Eigen's file-level terms and make MPL source available with access instructions. The preparer saves the original Eigen archive, [both patches](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/cmake/external/eigen.cmake#L7-L15) and [Microsoft's modified MPL header](https://github.com/microsoft/onnxruntime/blob/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496/include/onnxruntime/core/platform/EigenNonBlockingThreadPool.h#L1-L10) under `.models/sources/`. |
| Build inputs | Protoc and GoogleTest (BSD-3-Clause), Google Benchmark (Apache-2.0). Do not infer they ship from presence in the mirror. Check linked SDK libraries and generated loader code against the supplemental notices above. |

The listings are review aids, not a complete SBOM or license scanner. Review [file-specific terms](https://github.com/microsoft/onnxruntime/discussions/34446#discussioncomment-20298348), generated code, SDK libraries and actual headers, verify JS bundling separately and retain corresponding source, patches, build scripts and notices for any eventual release.

**Unresolved for #21:** ORT's notices and dependency list cover multiple builds, including unrelated proprietary backends. They are not a link manifest for the npm WASM binary. They do not prove which exact transitive objects, modifications or system libraries it contains. Before shipping, obtain a matching inventory and corresponding source or build it from audited pinned source, confirm every license and notice against the result, and repeat the checks on those bytes. Do not treat a matching package hash as sufficient. Keep publication blocked on unknown rights, missing integrity evidence or telemetry.

## Numerical and network checks

The [verifier](../tools/models/verify.mjs) generates neutral gray, a wrapping RGB ramp and asymmetric alternating tiles. These exercise constant response, channel/spatial ordering, stride and border behavior. They contain no photographs. Each browser compares all 50,004 output scalars by name and shape across the three inputs, rejecting nonfinite values. Absolute limits avoid unstable relative errors near zero and do not increase with large negative logits. They allow modest FP32 kernel accumulation differences while keeping positions far below one input pixel and logits within 0.002 (at most 0.0005 probability change after sigmoid). They are conversion limits, not acceptance or accuracy thresholds.

| Output | Maximum allowed absolute difference | Largest observed |
| --- | ---: | ---: |
| Raw box/keypoint regressions | 0.002 | 0.000504 |
| Detector logits | 0.002 | 0.001145 |
| Landmark coordinates | 0.003 | 0.001061 |
| Presence logit | 0.001 | 0.000163 |
| Auxiliary score | 0.000001 | < 1e-15 |

Candidate size: 213,691 + 2,430,710 model bytes, 77,024 JS bytes and 14,848,852 WASM bytes = **17,570,277 bytes** (6,314,906 bytes summed gzip level 9). The manual build adds zero model bytes. This excludes reference tools, source and notices, so it is not a complete release size.

One fresh browser per engine, Apple M5, macOS 27.3, December 25, 2026. Times in milliseconds. Preload includes Playwright's in-memory delivery of the two models and WASM. Initialization includes importing the local JS bundle and creating both sessions. These are individual observations, not network benchmarks or timing thresholds.

| Browser | Preload | Initialization | First detector / mesh run |
| --- | ---: | ---: | ---: |
| Chromium 161.0.8219.4 | 100.7 | 129.4 | 8.5 / 7.8 |
| Firefox 162.0.1 | 93 | 250 | 5 / 10 |
| WebKit 27.2 | 202 | 85 | 7 / 8 |

Playwright fulfills exact loopback GETs from hash-checked memory without starting a server or forwarding requests. Each phase allows one document and four files, once each. Unknown requests, failures and sockets fail verification. After preloading both models and the WASM bytes, the candidate denies connections and installs the [privacy observer](../tests/observePrivacy.ts) before importing ORT. The harness permits WASM compilation but not JS evaluation or workers. Both sessions use CPU WASM with one thread and no proxy. Inference and disposal run offline, with no further requests or console output. This checks these calls only, not delayed behavior, production CSP, mobile startup or the [future worker and offline tests](testing.md#privacy-checks). No real-image evaluation or accuracy claim; [#22](https://github.com/amansinghoriginal/picproper/issues/22) remains separate.
