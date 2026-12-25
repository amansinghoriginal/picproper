# Landmark notices and corresponding source

## Public alpha preparation

Keep three outputs separate. Only the reviewed static `dist-alpha/` can become a website. The release must separately offer the exact PicProper source revision and `model-source.zip` together at no charge. The larger `review-source.zip` below is **internal only**. Never serve `.models/`, publish a checkout or commit generated files. These commands prepare and verify local files, not a tag, upload or deployment.

Use the [model prerequisites](models.md#reproduce) and `npm ci` in a clean checkout. For #62 alone, prepare notices and the source supplement as follows:

```sh
npm run models:prepare
python3 -B tools/models/alpha.py prepare
python3 -B tools/models/alpha.py notices | shasum -a 256
gh run view 51770881517 --log -R amansinghoriginal/picproper | python3 -B tools/models/alpha.py sources
python3 -B -m unittest discover -s tools/models
```

`prepare` fetches additional license inputs online. `notices` rechecks all four [candidate pins](../tools/models/assets.json) and prints only the pinned UTF-8 text. At integration, include `prepare` in `models:prepare` and append `notices` stdout unchanged to alpha's `THIRD-PARTY-NOTICES.md` **before** `writePages`. That embeds the full text as escaped text in the editor notice template and About page before either page is hashed. No new public asset, reference runtime, raw MJS or source tree. Do not append it in the manual build.

`sources` consumes only the four pinned path inventories from [the verified Linux job](https://github.com/amansinghoriginal/picproper/actions/runs/51770881517/job/160047703612), not a binary artifact. If the log expires, use `python3 -B tools/models/alpha.py sources --local` with the same four `.models/rebuild/*.txt` inventories from [a local rebuild](#reproduce-and-verify). Preparation needs network for upstream sources. Reuse the validated `.models/alpha-model-source.zip` for the same inputs; do not repeat a native build per editor change.

With #61's `npm run build:alpha` output and worker builder, #63 runs the following offline checks from the same checkout. Use a fresh existing evidence directory outside the site for `package`; it refuses to replace an existing ZIP. `verify` checks the supplied ZIP, not the staging copy.

```sh
python3 -B tools/models/alpha.py package dist-alpha .models/alpha-release/model-source.zip
python3 -B tools/models/alpha.py verify dist-alpha .models/alpha-release/model-source.zip
```

Both return JSON `assets` (path → hex SHA-256), `notices` (model block SHA-256) and `source` (source ZIP SHA-256). They check the two graphs and WASM against independent pins, reproduce just `landmarks.js` using `bundleWorker()` from `tools/landmarks.ts` for byte comparison and check both embedded copies against the full notice file. The generated summary and preformatted credits must be real elements in the editor's `template#notices` and About's main content, not comments. This checks the markup, not CSS or browser behavior. The release wrapper must verify the **whole** file set, application licenses, revision, version, cache inventory and unchanged archive separately. Never regenerate the editor for verification.

The [ordinary PR job](../.github/workflows/checks.yml) runs `python3 -B -m unittest discover -s tools/models -p test_alpha.py` without downloading models, invoking the native compiler or publishing anything.

### What was checked

The [selector](../tools/models/alpha_sources.py) starts from the [independent native and JS evidence](models.md#runtime-provenance-and-independent-rebuild), not everything in npm, the mirror or the private kit. It rechecks all four listings (1,101 member names, 71 post-LTO map entries, 3,748 compiler paths, 25 notice records) and **all 470 candidate paths** across 192 collisions. The source index uses the editable ONNX schema for the generated protobuf member. It is not a claim about surviving functions.

- `weights/` holds only Google's two unmodified, licensed TFLite originals. `tools/models/` supplies conversion and rebuild recipes and pins. Use the matching PicProper source for the app, worker, lockfile and packaging tools. The [model record](models.md#weight-rights-and-changes) identifies authors, rights evidence, technical changes and checksums.
- `native/s/` includes ORT `41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496`, the 38 Common/Web source-map inputs, build recipe and locks, WASM scripts, CMake inputs and patches. The [JS rebuild](models.md#independent-javascript-check) bridges the standalone loader to the transformed loader (SHA-256 `d69b120bf038842d077c1782bc3597b2a8cf9ecd87085040f566bc6bae391797`) in the pinned WASM-only module. PicProper rebundles that module; the standalone loader and map aren't shipped.
- `native/b/…/_deps/` contains the selected **pre-patch** [dependency sources](../tools/models/runtime.sha256), including Eigen and patch targets. Preserve both Eigen patches, ORT's `Barrier.h` and `EigenNonBlockingThreadPool.h`, the license texts and the modification record. Reapply patches via the upstream build, regenerate protobuf C++ from the schemas and generate `onnxruntime_config.h` from CMake.
- The `native/s/cmake/external/emsdk/` subset includes the installer, Emscripten `7a5d93b50f6a3a35e85a0d2fc9e667b8498e6aed` startup, glue, ABI specifications, table, generator, header trees and library source candidates, plus 25 Clang headers at the [SDK's LLVM revision](https://chromium.googlesource.com/emscripten-releases/+/aaa43392544d695232b70eda706d751f18980c2a/DEPS). Generate the sysroot through the SDK; `system/include/emscripten/version.h` is a sentinel, not the effective generated header. `native/esbuild/` preserves the emitted helper source. The subset is not a standalone checkout or offline compiler bootstrap. Use the recorded full upstream inputs and build scripts to reproduce the outputs.
- The pinned Release wrappers [memmove](https://github.com/emscripten-core/emscripten/blob/7a5d93b50f6a3a35e85a0d2fc9e667b8498e6aed/system/lib/libc/emscripten_memmove.c#L25) and [memset](https://github.com/emscripten-core/emscripten/blob/7a5d93b50f6a3a35e85a0d2fc9e667b8498e6aed/system/lib/libc/emscripten_memset.c#L21) include the musl implementations directly. Keep and verify both `musl/src/string/*.c` inputs independently of the standalone member names.
- `notices.txt` preserves the generated model notice block, including the broad upstream Microsoft record, MLAS and Eigen/SuperLU notices, Lucent terms, SDK and musl file notices, LLVM exceptions, Unicode data notice, Ryu and emitted-helper credits. It includes 198 Emscripten copyright lines with their source paths and upstream years, including `libpthread.js`, `emscripten_tls_init.c` and `callback.c`. The [component table](#reconcile-the-pinned-inputs) explains why retaining a notice is not proof the code ships.

Local rehearsal with the pinned inputs on macOS and Python 3.15.2:

| Record | SHA-256 |
| --- | --- |
| Model notice block, 643,058 bytes | `8ed690916610d2f06dec43609ce9f58a6704baba66fb1a134e9ecbcb4989d019` |
| 6,873-entry `SHA256.json`, parsed and reserialized with Python `json.dumps(manifest, sort_keys=True)` | `a388f3f5aeb8536c6226c46b13870f0b70a20e6fa6bf382b3296652d081f5ecd` |
| Model source ZIP, 20,410,161 bytes in this run | `e83ae958503bf8c8500f63f75a59d38132612b8cd36dee6d3ffbddfdd07768f6` |

The independent inventory pin rejects self-consistent but incomplete or expanded manifests. The verifier rechecks every entry and canonical ZIP encoding; use the same Python and compression environment for packaging and verification. Record the actual ZIP digest with release evidence. A staged worker and React-rendered notices exercise the contract, not an integrated release.

**Distribution gate:** No rights clearance follows from these tests. Before distribution review the actual worker, component terms, modifications, MPL source availability and GPLv3 corresponding source for the complete build, including any required generator or build inputs not covered by these subsets. Confirm recipients can retrieve both matching source packages via the release location in the notices without payment, credentials or missing links, and preserve that access. The address is a target, not evidence of publication. Stop for unknown rights, incomplete sources, changed pins or unavailable access. Integrated privacy, offline, fallback and approval checks remain separate; #22 remains a stable-release gate.

## Internal candidate source kit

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

This is a source **review** package. Check file-level applicability and preserve applicable terms, source access, modifications and all necessary build inputs with any eventual release. Never publish unreviewed materials by default. See the [separate alpha gate](#public-alpha-preparation).
