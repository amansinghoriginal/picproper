# PicProper candidate source kit — local review only

Do not publish this ZIP or serve it with the editor. It contains the original Google weight files and upstream source, not an approved release. Use only public synthetic inputs. No photo, suggestion feature or activation is required.

## Reproduce and verify

In a fresh public checkout on disposable Ubuntu 24.04 x86-64, use the [project Node and npm versions](../package.json), `/usr/bin/python3` 3.12, Git, make, patch and tar. Fetch the public inputs online. Run from the checkout root:

```sh
npm run models:prepare
npm run models:review
/usr/bin/python3 -B tools/models/rebuild.py
npm run models:records
```

The [isolated PR job](../.github/workflows/runtime.yml) runs the same preparation and verifies the ZIP before disposal. No upload or shared cache. Record the printed SHA-256 separately. To verify a retained `.models/review-source.zip`, run `npm run models:records -- --verify SHA256` with its expected digest. This checks entry membership, the SHA-256 of every member listed in `SHA256.json` and then the ZIP digest. These are integrity checks, not signatures. Do not expect an editor build or offline source bootstrap: build tools, the pristine checkouts and comparison packages are fetched separately at the recorded versions.

The job logs four public path lists in numbered workflow steps. The [pins](../tools/models/records.py) are from the [original successful rebuild](https://github.com/amansinghoriginal/picproper/actions/runs/51762134625/job/160019586753#step:4:1371). Only matching lists are printed. To check a subsequent run independently, pipe `gh run view RUN_ID --log -R amansinghoriginal/picproper` to `python3 -B tools/models/records.py --check-log`. Missing, reordered or edited entries fail verification. The lists are names and notice hashes, not source file contents.

## Read the kit

- `picproper/` contains the GPL-3.0-only license, build, conversion and verification scripts, pins and model rights record. The repository copy of this README is `docs/runtime-sources.md`; in the ZIP, use `picproper/docs/models.md` and `picproper/tools/models/` for the referenced files. Use a clean checkout to rerun the tools.
- `reference/` contains the two original Google MediaPipe Face Landmarker float16 v1 TFLite members. BlazeFace short range (Valentin Bazarevsky) and Face Mesh V2 (Geng Yan and Ivan Grishchenko) are Apache-2.0. PicProper translates these to ONNX, fixes batch one and changes internal layout with FP32 computation. Preserve the original authors, Apache license, change record and conversion script. The separate blendshape model, task archive and compiled candidates are not in the kit.
- `js/` holds the exact ONNX Runtime Web/Common TypeScript sources, original build recipe, locks and configs. `picproper/tools/models/bundle.py` selects the WASM-only target and reproduces loader processing and bundling. The native and JS checks meet at the standalone loader.
- `inventory/` contains the same normalized lists as the job. `members.txt` records archive extraction, not surviving functions. `objects.txt` includes the merged LTO object and startup code. `inputs.txt` is the compiler dependency set including headers; each `./s/…` or `./b/…` is rooted under `native/`. `notices.txt` identifies discovered license files by path and hash.
- `inventory/member-sources.json` maps extracted object names to **candidate** source paths under `native/`, using CMake's suffixes and the SDK's lowercase object names. An unmatched name or missing candidate blocks packaging. The [startup object](https://github.com/emscripten-core/emscripten/blob/7a5d93b50f6a3a35e85a0d2fc9e667b8498e6aed/tools/system_libs.py#L1602-L1614) is separate.
- `native/s/` holds selected [ORT 41d4d61](https://github.com/microsoft/onnxruntime/tree/41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496) sources, CMake and patch inputs. `native/b/wasm_inferencing/Release/` contains actual dependency and generated inputs, including patched headers. See `notices/deps.txt` and `picproper/tools/models/runtime.sha256` for the original source archives and digests, not a list of everything that ships.
- `native/s/cmake/external/emsdk/` holds SDK installation records and runtime sources. Inspect `upstream/emscripten/tools/system_libs.py` alongside `system/lib/` for the Emscripten 4.0.23 sources, including the HTML5 member named by the check, startup, pthreads, libc, allocator, LLVM support and C++ libraries. These trees include unused alternatives. Do not assume a system-library exemption.
- SDK libraries compile separately from ORT. Retain the SDK's top-level, Emscripten, compatibility and WASI headers even when absent from ORT's depfiles. The kit independently pins `heap.h` (startup and `sbrk`), `proxying.h` and `stack.h` (pthreads), and `wasi/api.h` and `wasi/wasi-helpers.h` (syscalls). Preserve the SDK notices and WASI API's CC0 record. The effective generated version header is under `cache/sysroot/include`, not the source-tree sentinel.
- The [WASM32 loader](https://github.com/emscripten-core/emscripten/blob/7a5d93b50f6a3a35e85a0d2fc9e667b8498e6aed/src/modules.mjs#L380-L393) reads `src/struct_info_generated.json` for C constants and field offsets. The kit checks that table, the [generator](https://github.com/emscripten-core/emscripten/blob/7a5d93b50f6a3a35e85a0d2fc9e667b8498e6aed/tools/gen_struct_info.py#L94-L96), all three specifications and loader consumers against independent digests. It also retains the specifications' named declarations, including WASI, graphics and audio headers with their original notices and SDL's `COPYING`. These generator inputs do not establish that optional libraries were linked. The WASM64 table and a compiler bootstrap are out of scope.
- `notices/` includes Microsoft's license and broad third-party record, model and SDK license texts and the supplemental file-specific terms. `source-credits.txt` indexes leading credits in native sources, not the complete terms. Keep the Lucent notice in supporting documentation and make MPL sources accessible, including the patched Eigen files and ORT's own `Barrier.h` and `EigenNonBlockingThreadPool.h`. See the full component review in `picproper/docs/models.md`.

### Reconcile the pinned inputs

The [first inventory job](https://github.com/amansinghoriginal/picproper/actions/runs/51766537695/job/160033716701#step:7:30) identified `callback.c` for HTML5 and zero unmatched names. But 161 SDK and 31 CMake names each have multiple candidate paths. SDK libc and LLVM libc share names; even one ONNX archive can contain many `defs.cc.o` members. The extraction report lacks member offsets and duplicate names can collapse. No unique selection is inferred. The check pins this collision map, includes **all 470 distinct candidate sources** with their original comments and indexes the applicable notice sets in `notices/collisions.txt`. It also includes the full Sun, Arm and FreeBSD math notices from the colliding musl files. The retained superset is not a count of functions in the optimized binary.

| Extraction or compiler evidence | Source and notice scope |
| --- | --- |
| 458 ORT and 5 model-package members | Microsoft MIT plus applicable file terms, including TensorFlow-derived credits and scikit-learn's BSD terms. |
| 82 Abseil, 21 ONNX, 17 protobuf-lite, 16 RE2 and 1 UTF-8 validity member | Apache-2.0 and ONNX NOTICE; BSD notices and disclaimers, UTF-8 MIT and Lucent notices. |
| Eigen, FlatBuffers, GSL, Boost MP11, nlohmann JSON, date and SafeInt inputs | MPL-2.0 source and additional Eigen header terms, Apache-2.0, Boost and MIT credits, including individual date headers. No separate DLPack or test library group appeared. |
| 426 libc, 32 C++, 12 C++ ABI, 25 compiler-rt, 2 allocator, 1 HTML5, 1 noexit and 2 stub members | Preserve Emscripten MIT and complete musl notices, LLVM licenses and exceptions, dlmalloc origin and SDK modifications. No separate unwind archive appeared. |

This is a source **review** package. Check file-level applicability and preserve applicable terms, source access, modifications and all necessary build inputs with any eventual release. Never publish unreviewed materials by default. Human-authorized evaluation under #22, production privacy and offline tests, and release review remain independent gates.
