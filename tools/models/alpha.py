"""Prepare alpha model notices; verify the separate model source and editor bytes."""

import hashlib
import html
import json
from pathlib import Path
import re
import subprocess
import sys

import alpha_sources
import bundle
import notices
from prepare import ASSETS, ORT, ROOT, checked, download


NOTICE = ROOT / "alpha-notices.txt"
NOTICE_SHA256 = "81c4dabdad3543c019f9554084c56b014b11a4bf353e8cad8ff286cf1aaa3b8a"
WORKER = "landmarks.js"
CREDITS = """PicProper v0.1.0-alpha.1 — local landmark suggestions

Google MediaPipe Face Landmarker float16 v1 (Apache License 2.0):
  BlazeFace short range, Valentin Bazarevsky (face_detector.tflite → blazeface.onnx)
  Face Mesh V2, Geng Yan and Ivan Grishchenko (face_landmarks_detector.tflite → mesh.onnx)
PicProper converted both models to ONNX opset 17, fixed batch one, changed the internal layout to NCHW and used FP32 computation with the original FP16 constants. No retraining.

Microsoft ONNX Runtime Web 1.31.1 (41d4d61f14b9c1dd0b2ccda1e9b85dd415fd0496), MIT and additional terms below. PicProper uses the unmodified SIMD WASM and rebundles the WASM-only JavaScript module with its own code in landmarks.js. ORT injects its pre/post scripts, rewrites worker URLs, removes Node paths, minifies the Emscripten loader and bundles it with Common and Web using Terser and esbuild. No separate loader, test runtime or GPU backend is supplied.

Runtime inputs include the Microsoft model package, TensorFlow-derived code, MurmurHash3 and scikit-learn credits; Abseil, ONNX, FlatBuffers, protobuf-lite, UTF-8 range, RE2, Eigen, GSL, MP11, nlohmann JSON, date and SafeInt. ORT carries dependency patches and modified Eigen headers. Emscripten 4.0.23 (MIT option) includes startup and pthread support, HTML5 callback, musl, LLVM libraries and Doug Lea's public-domain dlmalloc with Emscripten changes. The upstream notices are conservative: inclusion here does not mean all listed software is linked.

Additional ORT input credits under the Microsoft MIT terms:
Copyright (c) Huawei. All rights reserved.
Copyright (c) 2023 NVIDIA Corporation.
Copyright (c) 2025 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
Copyright (c) Intel Corporation. All rights reserved. Copyright(C) 2019, 2022 Intel Corporation.
Copyright 2024, 2026 Arm Limited and/or its affiliates <open-source-office@arm.com>
Copyright (c) 2019, 2022, Oracle and/or its affiliates. All rights reserved.
Copyright (c) 2023 Advanced Micro Devices, Inc. All rights reserved.
Apache-2.0: Copyright (c) 2016-present, Facebook, Inc. Copyright 2015-2017 The TensorFlow Authors. All Rights Reserved.

Corresponding source, including the original weights, build and conversion instructions, dependency patches and MPL-2.0 sources (including Barrier.h and EigenNonBlockingThreadPool.h), must accompany this version. Obtain model-source.zip and the matching PicProper source free of charge alongside the release:
https://github.com/amansinghoriginal/picproper/releases/tag/v0.1.0-alpha.1
See docs/runtime-sources.md in the matching source for reproduction and component details.
"""


def sha(data):
    return hashlib.sha256(data).hexdigest()


def credits():
    yield "PicProper changes and attribution", CREDITS.encode()
    for name, digest in ASSETS["notices"].items():
        if name not in ("deps.txt", "protobuf.txt"):
            yield name, checked(name, (ROOT / "notices" / name).read_bytes(), digest)
    for component, files in alpha_sources.dependencies():
        for path, text in notices.collect(component, files, files.__getitem__):
            yield f"{component}: {path}", text
        if component == "eigen":
            for path, text in sorted(files.items()):
                if path.endswith("MKL_support.h") or (
                    not path.endswith("SparseLU_Memory.h") and b"Copyright (c) 1994 by Xerox" in text[:1200]
                ):
                    yield "Eigen: " + path, text.split(b"#ifndef", 1)[0]
    yield "Boost MP11", download("https://raw.githubusercontent.com/boostorg/boost/boost-1.82.0/LICENSE_1_0.txt")
    yield "esbuild helpers", download("https://raw.githubusercontent.com/evanw/esbuild/v0.28.1/LICENSE.md")
    for path, pattern in (
        ("include/onnxruntime/core/platform/Barrier.h", rb"^.*?(?=#include)"),
        ("include/onnxruntime/core/platform/threadpool.h", rb"^.*?(?=#pragma)"),
        ("include/onnxruntime/core/session/onnxruntime_float16.h", rb"// The conversion routines.*?SUCH DAMAGE\."),
        ("onnxruntime/contrib_ops/cpu/murmur_hash3.cc", rb"^.*?(?=#include)"),
        ("onnxruntime/core/mlas/lib/qdwconv_kernelsize.cpp", rb"^/\*.*?\*/"),
    ):
        yield "ORT: " + path, re.search(pattern, download(ORT + path), re.S)[0]
    sdk = alpha_sources.sdk_sources()
    for path in ("AUTHORS", "system/lib/llvm-libc/LICENSE.TXT", "system/lib/libunwind/LICENSE.TXT"):
        yield "Emscripten: " + path, sdk[path]
    for path in ("libcxx/include/__format/escaped_output_table.h", "libcxx/src/include/ryu/common.h"):
        yield "Emscripten: " + path, sdk["system/lib/" + path].split(b"#ifndef", 1)[0]
    # Keep entire permission and disclaimer blocks, including the ambiguous math members.
    comments = {
        text for name, data in sdk.items() if name.startswith("system/lib/libc/musl/") and "/crypt/" not in name
        for text in re.findall(rb"/\*.*?\*/", data, re.S) if b"copyright" in text.lower()
    }
    yield "musl file notices", b"\n".join(sorted(comments))


def build_notice():
    parts = []
    for label, text in credits():
        parts.append(f"\n\n=== {label} ===\n".encode() + text)
    return b"".join(parts).replace(b"\r\n", b"\n") + b"\n"


def notice():
    for name, digest in ASSETS["candidate"].items():
        checked(name, (ROOT / "candidate" / name).read_bytes(), digest)
    return checked(NOTICE, NOTICE.read_bytes(), NOTICE_SHA256)


def verify_notices(dist, block):
    text = (dist / "THIRD-PARTY-NOTICES.md").read_bytes()
    if not text.endswith(block) or text.count(block) != 1:
        raise ValueError("Missing or changed model notices")
    embedded = "<summary>Third-party notices</summary><pre>" + html.escape(text.decode()) + "</pre>"
    for page in ("index.html", "about.html"):
        content = (dist / page).read_text()
        if page == "index.html":
            content, end, _ = content.partition('<template id="notices">')[2].partition("</template>")
            if not end:
                raise ValueError("Missing editor notice template")
        if content.count(embedded) != 1:
            raise ValueError(f"Missing or changed embedded notices: {page}")


def verify_assets(dist, worker):
    expected = {k: v for k, v in ASSETS["candidate"].items() if k != bundle.TARGET}
    if not worker:
        raise ValueError("Missing worker")
    expected[WORKER] = sha(worker)
    for name, digest in expected.items():
        path = dist / name
        if path.is_symlink() or not path.is_file():
            raise ValueError(f"Missing regular model asset: {name}")
        checked(name, path.read_bytes(), digest)
    return expected


def artifact(dist, path, create):
    if path.resolve().is_relative_to(dist.resolve()) or path.is_symlink():
        raise ValueError("Keep the model source outside the static app")
    block = notice()
    verify_notices(dist, block)
    # Reproduce only the worker, never trust a hash supplied by the candidate itself.
    worker = subprocess.check_output([
        "node", "--input-type=module", "-e",
        'import {bundleWorker} from "./tools/landmarks.ts"; process.stdout.write(await bundleWorker());',
    ])
    assets = verify_assets(dist, worker)
    if create:
        data = alpha_sources.verified(alpha_sources.STAGED.read_bytes(), block)
        with path.open("xb") as output:
            output.write(data)
    return {"assets": assets, "notices": sha(block), "source": sha(alpha_sources.verified(path.read_bytes(), block))}


def main(args):
    if args == ["prepare"]:
        NOTICE.write_bytes(checked(NOTICE, build_notice(), NOTICE_SHA256))
    elif args == ["notices"]:
        sys.stdout.buffer.write(notice())
    elif args in (["sources"], ["sources", "--local"]):
        alpha_sources.stage(notice(), len(args) == 2)
    elif len(args) == 3 and args[0] in ("package", "verify"):
        print(json.dumps(artifact(Path(args[1]), Path(args[2]), args[0] == "package")))
    else:
        raise SystemExit("Expected prepare, notices, sources [--local] or (package|verify) DIST SOURCE_ZIP")


if __name__ == "__main__":
    main(sys.argv[1:])
