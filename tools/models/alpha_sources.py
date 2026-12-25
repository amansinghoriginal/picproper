"""Select source inputs for one reviewed build, never a checkout or the internal ZIP."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stdout
import hashlib
import io
import json
from pathlib import Path
from posixpath import normpath
import re
import sys
import tarfile
from zipfile import ZipFile

import bundle
import notices
import records
from prepare import ASSETS, EMSCRIPTEN, ORT_REVISION, ORT_SHA256, ROOT, SOURCES, checked, download
from rebuild import LOADER_SHA256, fetch


STAGED = ROOT / "alpha-model-source.zip"
MANIFEST_SHA256 = "a388f3f5aeb8536c6226c46b13870f0b70a20e6fa6bf382b3296652d081f5ecd"
DEPS = "b/wasm_inferencing/Release/_deps/"
SDK = "s/cmake/external/emsdk/upstream/"
EM = SDK + "emscripten/"
# The Release wrappers #include these implementations, not separate archive members.
MUSL_INCLUDES = {
    "system/lib/libc/musl/src/string/memmove.c": "1304f9ddfc18594f5d9a84691892b9fdaf3be8ecc6d7f365c691abb138eaf74e",
    "system/lib/libc/musl/src/string/memset.c": "2a74d9e7f988945e0d691d480b78d77a228da0d2be401c1000637cc879b2c0be",
}
INSTALLER = "https://raw.githubusercontent.com/emscripten-core/emsdk/c0bb220cb6e6f4e0fabb6f6db9efd53390ef5e56/"
LLVM = "https://raw.githubusercontent.com/llvm/llvm-project/5243501cca02d7e54294d4bb5de0a85b06c40b7d/"
TREES = {"eigen": "eigen3", "microsoft_gsl": "gsl", "json": "nlohmann_json"}
TOOLS = ("prepare.py", "convert.py", "rebuild.py", "bundle.py", "assets.json", "runtime.sha256")
README = b"""PicProper v0.1.0-alpha.1 model source supplement
Use with the matching PicProper source, not in the website. See its
docs/runtime-sources.md for the verified build commands and limitations.
Preserve notices.txt, original terms and modification records.

weights/: Apache-2.0 Google originals. tools/models/: PicProper GPLv3-only
conversion and rebuild recipes. native/s/: Microsoft ORT inputs, including
the TypeScript and loader build inputs, CMake patches and SDK sources.
native/b/.../_deps/: unmodified inputs; apply native/s/cmake patches using
ORT's build. Regenerate ONNX C++ from the bundled schemas and the config
header from CMake. Recreate the SDK sysroot from its sources. The inventories
record compiler paths, not ZIP names. The member index points to candidate
sources under native/, using the schema for the generated protobuf member.
This selection is not an offline toolchain. Follow the pinned recipes for
the full build trees and tools. See SHA256.json for entry digests.
"""


def archive(name, url, digest, select):
    path = SOURCES / name
    if not path.exists():
        fetch(url, path, digest)
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
            raise ValueError(f"Changed source: {name}")
        stream.seek(0)
        if name.endswith(".zip"):
            with ZipFile(stream) as source:
                return {k: source.read(p) for p in source.namelist()
                        if not p.endswith("/") and select(k := p.partition("/")[2])}
        with tarfile.open(fileobj=stream, mode="r|gz") as source:
            return {k: source.extractfile(p).read() for p in source
                    if p.isfile() and select(k := p.name.partition("/")[2])}


def dependencies(inputs=()):
    data = checked("deps.txt", (ROOT / "notices/deps.txt").read_bytes(), ASSETS["notices"]["deps.txt"])
    urls = {s.split(";")[0]: s.split(";")[1] for s in data.decode().splitlines()
            if s and not s.startswith("#")}
    for row in (records.TOOLS / "runtime.sha256").read_text().splitlines():
        digest, name = row.split()
        if name not in notices.FILES or name == "dlpack":
            continue
        tree = TREES.get(name, name)
        prefix = DEPS + tree + "-src/"
        paths = {p.removeprefix(prefix) for p in inputs if p.startswith(prefix)}
        paths.update(notices.FILES[name])
        paths.update({
            "re2": ["util/utf.h", "util/rune.cc"],
            "eigen": ["Eigen/src/Core/arch/Default/Half.h", "Eigen/src/Geometry/AlignedBox.h",
                      "Eigen/src/OrderingMethods/Eigen_Colamd.h", "Eigen/src/SparseLU/SparseLU_Memory.h",
                      "Eigen/src/Core/arch/ZVector/Complex.h", "Eigen/src/Core/arch/ZVector/MathFunctions.h",
                      "Eigen/src/Core/arch/ZVector/PacketMath.h", "Eigen/src/Core/RandomImpl.h",
                      "Eigen/src/Core/util/MKL_support.h", "Eigen/src/SparseCore/SparseColEtree.h"],
        }.get(name, []))

        def select(path):
            return (path in paths or path == "CMakeLists.txt" or
                    (path.startswith("cmake/") and path.endswith(".cmake") and
                     not re.search("test|example", path, re.I)) or
                    (name == "eigen" and path.startswith("Eigen/src/SparseLU/SparseLU_")) or
                    (name in ("json", "mp11", "date") and path.startswith("include/")) or
                    (name == "onnx" and re.fullmatch(r"onnx/(gen_proto\.py|[^/]+\.proto3?)", path)) or
                    (name == "protobuf" and re.fullmatch(r"src/google/protobuf/(descriptor|cpp_features)\.proto", path)))

        url = urls[name]
        files = archive(url.split("/")[-1], url, digest, select)
        if paths - files.keys():
            raise ValueError(f"Missing {name} input: {sorted(paths - files.keys())}")
        yield name, files


def sdk_sources():
    rev = EMSCRIPTEN.rstrip("/").split("/")[-1]
    files = archive("emscripten.tar.gz", f"https://codeload.github.com/emscripten-core/emscripten/tar.gz/{rev}",
                    "015f48d9ba599d23390c7c7ba144e3acb3aa4db54a13acd035fb41eb8b62e3fe",
                    lambda p: (p in records.LOADER_INPUTS or
                               re.match(r"system/include/(?:[^/]+\.h$|(?:AL|GL|SDL|emscripten|wasi|compat|uuid)/)", p) or
                               re.match(r"system/lib/(libc|libcxx|libcxxabi|llvm-libc|libunwind|compiler-rt|pthread|html5)/", p)
                               or p in ("AUTHORS", "LICENSE", "system/lib/dlmalloc.c", "package.json",
                                        "package-lock.json", "emscripten-version.txt")
                               or re.fullmatch(r"(src/.*\.m?js|(?:tools/[^/]+|[^/]+)\.py)", p)))
    for name, digest in (records.LOADER_INPUTS | records.SDK_HEADERS | MUSL_INCLUDES).items():
        checked(name, files[name], digest)
    return files


def retained_sdk(sdk, selected):
    for path, data in sdk.items():
        if (path.endswith((".c", ".cpp", ".s", ".S", ".cc", ".md", ".sh"))
                and EM + path not in selected and path not in MUSL_INCLUDES):
            continue
        yield "native/" + EM + path, data


def ort_sources(inputs):
    paths = {p[2:] for p in inputs if p.startswith("s/") and not p.startswith(SDK)}
    paths.update(("LICENSE", "ThirdPartyNotices.txt", ".gitmodules", "VERSION_NUMBER", "model_package/CMakeLists.txt",
                  "include/onnxruntime/core/platform/Barrier.h"))
    paths.update("js/" + k for k in bundle.PINS)
    package = SOURCES / "onnxruntime-web-1.31.1.tgz"
    with tarfile.open(fileobj=io.BytesIO(checked(package, package.read_bytes(), ORT_SHA256))) as npm:
        checked(bundle.LOADER, npm.extractfile("package/dist/" + bundle.LOADER).read(), LOADER_SHA256)
        data = npm.extractfile("package/dist/" + bundle.TARGET + ".map").read()
    mapping = json.loads(checked("bundle map", data, "135fc27fec132a8d1d6649390b779192a073f261f131362fde5051426c61f0fc"))
    js = {normpath("js/web/dist/" + name): text.encode()
          for name, text in zip(mapping["sources"], mapping["sourcesContent"], strict=True)}
    checked("transformed loader", js.pop("js/web/dist/" + bundle.LOADER),
            "d69b120bf038842d077c1782bc3597b2a8cf9ecd87085040f566bc6bae391797")
    paths.update(js)
    files = archive("ort.tar.gz", f"https://codeload.github.com/microsoft/onnxruntime/tar.gz/{ORT_REVISION}",
                    "2534907510879a8bfd9d11bae7c42a6632600960089b9f6cd2f6794404b9c111",
                    lambda p: p in paths or re.fullmatch(
                        r"cmake/(?:external/)?[^/]+\.(?:txt|cmake|in)|cmake/vcpkg-ports/abseil/absl_cuda.*\.patch|"
                        r"cmake/patches/(?:date|eigen|flatbuffers|gsl|onnx|protobuf)/.*\.patch|"
                        r"tools/(?:ci_build/(?:build|build_args|logger|gen_def|__init__)|python/util/(?!.*test).*?)\.py|"
                        r"onnxruntime/wasm/(?:pre|js_post_js|wasm_post_build)\.js|"
                        r"onnxruntime/core/flatbuffers/.*\.fbs", p))
    if paths - files.keys() or any(files[name] != text for name, text in js.items()):
        raise ValueError("Incomplete ORT or mismatched JavaScript source")
    return files


def sources(lists, block):
    records.verify_lists(lists)
    for name, rows in lists.items():
        yield f"inventory/{name}.txt", "\n".join(rows).encode()
    yield "notices.txt", block
    for name, digest in ASSETS["reference"].items():
        if name.endswith(".tflite"):
            yield "weights/" + name, checked(name, (ROOT / "reference" / name).read_bytes(), digest)
    yield "README.txt", README
    yield "LICENSE", Path("LICENSE").read_bytes()
    for name in TOOLS:
        yield "tools/models/" + name, (records.TOOLS / name).read_bytes()

    inputs = {normpath(p) for p in lists["inputs"]}
    sdk = sdk_sources()
    paths = {records.WORK / p for p in inputs}
    paths.update(records.WORK / EM / p for p in sdk if not p.startswith("system/lib/libunwind/"))
    with redirect_stdout(io.StringIO()):
        index = records.member_sources(lists["members"], paths)
    # Keep editable schema source rather than generated C++.
    index["_deps/onnx-build/libonnx.a(onnx-ml.pb.cc.o)"] = [DEPS + "onnx-src/onnx/onnx-ml.proto"]
    yield "inventory/member-sources.json", json.dumps(index, indent=2, sort_keys=True).encode()
    selected = {p for matches in index.values() for p in matches}
    yield from retained_sdk(sdk, selected)
    clang = SDK + "lib/clang/22/include/"
    extra = {p: LLVM + "clang/lib/Headers/" + p.removeprefix(clang)
             for p in sorted(inputs) if p.startswith(clang)}
    for name in ("LICENSE", "emsdk", "emsdk.py", "emsdk_manifest.json", "emscripten-releases-tags.json"):
        extra["s/cmake/external/emsdk/" + name] = INSTALLER + name
    extra["esbuild/internal/runtime/runtime.go"] = "https://raw.githubusercontent.com/evanw/esbuild/v0.28.1/internal/runtime/runtime.go"
    with ThreadPoolExecutor(max_workers=4) as pool:
        for name, data in zip(extra, pool.map(download, extra.values()), strict=True):
            yield "native/" + name, data
    for name, data in ort_sources(inputs).items():
        yield "native/s/" + name, data
    for name, files in dependencies(inputs):
        tree = TREES.get(name, name)
        for path, data in files.items():
            yield f"native/{DEPS}{tree}-src/{path}", data


def verified(data, block):
    manifest = records.verify_contents(io.BytesIO(data))
    checked("reviewed model source inventory", json.dumps(manifest, sort_keys=True).encode(), MANIFEST_SHA256)
    records.verify_sdk(manifest)
    for name in TOOLS:
        checked(name, (records.TOOLS / name).read_bytes(), manifest["tools/models/" + name])
    checked("source notices", block, manifest["notices.txt"])
    with ZipFile(io.BytesIO(data)) as archive:
        index = json.loads(archive.read("inventory/member-sources.json"))
        records.verify_collisions(records.candidate_coverage(index, manifest))
        # A matching set of entries alone doesn't exclude extra bytes, comments or metadata.
        clean = io.BytesIO()
        records.package(clean, ((name, archive.read(name)) for name in manifest))
        if data != clean.getvalue():
            raise ValueError("Noncanonical source ZIP")
    return data


def stage(block, local):
    lists = ({k: (records.WORK / f"{k}.txt").read_text().splitlines() for k in records.PINS}
             if local else records.read_log(sys.stdin))
    output = io.BytesIO()
    records.package(output, sorted(sources(lists, block)))
    data = verified(output.getvalue(), block)
    STAGED.write_bytes(data)
    print("Model source ZIP SHA-256", hashlib.sha256(data).hexdigest())
