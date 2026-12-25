"""Create a local source review kit; log only previously fingerprinted public paths."""

from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import bundle
from prepare import ASSETS, ROOT, checked
from rebuild import BASE, LOADER_SHA256, RELEASE, SDK, SOURCE, WORK


# Raw listings from the byte-identical Ubuntu build in run 51762134625.
PINS = {
    "members": "1bf726f505b4594cb2af1eb79e6d30629740bb05593e4307cd87585f49712f0c",
    "objects": "e3b71e17ac294b1a75b9ef14ebd91400ef350fc3cc3581e0e05bfa12b7e8df76",
    "inputs": "ff7150050ea3aca30e36fcdee5ba1f9463feabee8a764796a4fc706ec1d91db5",
    "notices": "cb5c938d0ff3698871d46540f8fe8ac08c4c33a330374c4b658c79b6bb49030c",
}
PREFIX = "PP21 inventory "
KIT = ROOT / "review-source.zip"
TOOLS = Path("tools/models")


def verify_lists(lists):
    if lists.keys() != PINS.keys():
        raise ValueError("Unexpected inventory scope")
    for name, digest in PINS.items():
        checked(name, "\n".join(lists[name]).encode(), digest)


def emit(lists):
    verify_lists(lists)
    for name, rows in lists.items():
        print(f"::group::{name} ({len(rows)})")
        for i in range(0, len(rows), 20):
            print(PREFIX + name, json.dumps(rows[i:i + 20], separators=(",", ":")))
        print("::endgroup::")


def read_log(lines):
    lists = {key: [] for key in PINS}
    for line in lines:
        if PREFIX in line:
            name, chunk = line.split(PREFIX, 1)[1].split(" ", 1)
            lists[name].extend(json.loads(chunk))
    verify_lists(lists)
    return lists


def native_files(lists):
    paths = set()
    for row in lists["notices"]:
        digest, name = row.split("  ", 1)
        path = WORK / name
        path.resolve().relative_to(WORK)
        checked(name, path.read_bytes(), digest)
        paths.add(path)
    paths.update(WORK / name for name in lists["inputs"])

    # Include the inputs to code generation and the upstream edits, not just
    # generated headers. Keep patches in their original CMake directory layout.
    for pattern in (
        "cmake/*.txt", "cmake/*.cmake", "cmake/*.in", "cmake/external/*.cmake",
        "cmake/vcpkg-ports/abseil/absl_cuda*.patch",
        "tools/ci_build/*.py", "tools/python/util/**/*.py", "model_package/CMakeLists.txt",
        "onnxruntime/wasm/*.js", "onnxruntime/core/flatbuffers/**/*.fbs",
        "include/onnxruntime/core/platform/Barrier.h", "include/onnxruntime/core/session/onnxruntime_float16.h",
        "LICENSE", "ThirdPartyNotices.txt", ".gitmodules", "VERSION_NUMBER",
    ):
        paths.update(SOURCE.glob(pattern))
    for component in ("date", "eigen", "flatbuffers", "gsl", "onnx", "protobuf"):
        paths.update((SOURCE / "cmake/patches" / component).glob("*.patch"))
    for pattern in ("*-src/CMakeLists.txt", "*-src/cmake/**/*.cmake", "onnx-src/onnx/*.proto*",
                    "onnx-src/onnx/gen_proto.py", "protobuf-src/src/google/protobuf/**/*.proto"):
        paths.update((RELEASE / "_deps").glob(pattern))

    # SDK libraries are built outside the application's compiler depfiles.
    em = SDK / "upstream/emscripten"
    html5, = (name for name in lists["members"] if "libhtml5.a(" in name)
    member = re.search(r"libhtml5\.a\((\w+)\.o\)$", html5)
    if not member or not (em / "system/lib/html5" / (member[1] + ".c")).is_file():
        raise ValueError("Missing HTML5 member source")
    print("HTML5 SDK member:", member[1] + ".c")
    for library in ("libc", "libcxx", "libcxxabi", "compiler-rt", "pthread", "html5", "llvm-libc"):
        tree = em / "system/lib" / library
        if not tree.is_dir():
            raise ValueError(f"Missing SDK source: {library}")
        paths.update(p for p in tree.rglob("*") if p.is_file())
    for pattern in ("src/**/*.js", "src/**/*.mjs", "tools/**/*.py", "*.py", "package*.json",
                    "LICENSE", "AUTHORS", "system/lib/dlmalloc.c", "emscripten-version.txt",
                    "emscripten-revision.txt"):
        paths.update(em.glob(pattern))
    paths.update(SDK / p for p in ("LICENSE", "emsdk", "emsdk.py", "emsdk_manifest.json",
                                  "emscripten-releases-tags.json"))
    if not any(path.name == "EigenNonBlockingThreadPool.h" for path in paths):
        raise ValueError("Missing modified Eigen header")
    return paths


def member_sources(members, paths):
    # CMake retains the language suffix (foo.cc.o); emsdk removes it,
    # lowercases names and disambiguates collisions with __<number>.
    index = defaultdict(set)
    for path in paths:
        if path.suffix.lower() not in (".cc", ".c", ".cpp", ".s", ".cxx"):
            continue
        sdk = path.is_relative_to(SDK)
        key = path.stem.lower() if sdk else path.name
        index[sdk, key].add(path.resolve().relative_to(WORK).as_posix())
    result = {}
    for member in members:
        archive, obj = member[:-1].split("(", 1)
        name = Path(archive).name
        sdk = name.startswith(("libc-", "libc++", "libcompiler_rt-", "libdlmalloc-")) or name in {
            "libhtml5.a", "libnoexit.a", "libstubs.a"
        }
        key = Path(obj).stem
        if sdk:
            key = re.sub(r"__\d+$", "", key.lower())
        result[member] = sorted(index[sdk, key])
    # Not a lazy archive extraction: the SDK explicitly links this startup object.
    startup = SDK / "upstream/emscripten/system/lib/pthread/emscripten_tls_init.c"
    if startup not in paths:
        raise ValueError("Missing crtbegin source")
    result["crtbegin.o"] = [startup.relative_to(WORK).as_posix()]
    for status, names in (
        ("unmatched", [m for m, matches in result.items() if not matches]),
        ("ambiguous", [m for m, matches in result.items() if len(matches) > 1]),
    ):
        print("Source path candidates:", status, len(names), names)
    return json.dumps(result, sort_keys=True, indent=2).encode()


def sources(lists):
    for name, rows in lists.items():
        yield f"inventory/{name}.txt", "\n".join(rows).encode()
    credits = set()
    paths = native_files(lists)
    yield "inventory/member-sources.json", member_sources(lists["members"], paths)
    for path in sorted(paths):
        relative = path.resolve().relative_to(WORK)
        content = path.read_bytes()
        if b"\0" in content:
            raise ValueError(f"Unexpected binary source: {relative}")
        for line in content.splitlines()[:40]:
            if re.match(rb"^[/*#\s]*(?:Copyright\b|SPDX-(?:FileCopyrightText|License-Identifier):)", line, re.I):
                credits.add(relative.as_posix().encode() + b": " + line.strip())
        yield "native/" + relative.as_posix(), content
    yield "notices/source-credits.txt", b"\n".join(sorted(credits))

    for group, entries in ASSETS.items():
        for name, digest in entries.items():
            data = checked(name, (ROOT / group / name).read_bytes(), digest)
            if group == "notices" or name.endswith(".tflite"):
                yield f"{group}/{name}", data
    yield "notices/supplement.txt", checked(
        "supplement", (ROOT / "supplement.txt").read_bytes(),
        "ae2d59184a94453f44d5fe40f4e34ee40cd604494db95403ba09e9c7f8dfffd7",
    )

    # The Common and Web sources for the verified browser module, not node_modules.
    dist = bundle.JS / "web/dist"
    source_map = json.loads(checked(
        "bundle map", (dist / (bundle.TARGET + ".map")).read_bytes(),
        "135fc27fec132a8d1d6649390b779192a073f261f131362fde5051426c61f0fc",
    ))
    for name, original in zip(source_map["sources"], source_map["sourcesContent"], strict=True):
        if name != bundle.LOADER:
            relative = (dist / name).resolve().relative_to(bundle.JS)
            if (SOURCE / "js" / relative).read_bytes() != original.encode():
                raise ValueError(f"JS source mismatch: {name}")
            yield "js/" + relative.as_posix(), original.encode()
    for name, digest in bundle.PINS.items():
        yield "js/" + name, checked(name, (SOURCE / "js" / name).read_bytes(), digest)
    for name in ("LICENSE", ".npmrc", ".nvmrc", "package.json", "package-lock.json",
                 "tests/observePrivacy.ts", "docs/models.md", ".github/workflows/runtime.yml"):
        yield "picproper/" + name, Path(name).read_bytes()
    for filename in ("assets.json", "runtime.sha256", "convert.py", "prepare.py", "verify.mjs",
                     "rebuild.py", "test_rebuild.py", "bundle.py", "notices.py", "records.py",
                     "test_records.py"):
        path = TOOLS / filename
        yield "picproper/" + path.as_posix(), path.read_bytes()
    instructions = Path("docs/runtime-sources.md").read_bytes()
    yield "picproper/docs/runtime-sources.md", instructions
    yield "README.md", instructions.replace(b"](../", b"](picproper/")


def package(path, entries):
    manifest = {}
    with ZipFile(path, "w") as out:
        for name, data in entries:
            digest = hashlib.sha256(data).hexdigest()
            if name in manifest:
                if manifest[name] != digest:
                    raise ValueError(f"Conflicting source: {name}")
                continue
            manifest[name] = digest
            out.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)
        out.writestr(ZipInfo("SHA256.json"), json.dumps(manifest, indent=2, sort_keys=True))


def verify_contents(path):
    with ZipFile(path) as archive:
        manifest = json.loads(archive.read("SHA256.json"))
        if sorted(archive.namelist()) != sorted([*manifest, "SHA256.json"]):
            raise ValueError("Source manifest membership mismatch")
        for name, digest in manifest.items():
            checked(name, archive.read(name), digest)


def verify(path):
    verify_contents(path)
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def main():
    if sys.argv[1:] == ["--check-log"]:
        read_log(sys.stdin)
        print("All four public inventories match the pinned build")
        return
    if len(sys.argv) == 3 and sys.argv[1] == "--verify":
        if verify(KIT) != sys.argv[2]:
            raise ValueError("Unexpected source ZIP hash")
        print("Source ZIP and every manifest entry verified")
        return
    if sys.argv[1:]:
        raise SystemExit("Expected no arguments, --check-log or --verify SHA256")
    lists = {name: (WORK / (name + ".txt")).read_text().splitlines() for name in PINS}
    emit(lists)
    for name, digest in [(BASE + ".wasm", ASSETS["candidate"][BASE + ".wasm"]),
                         (BASE + ".mjs", LOADER_SHA256)]:
        checked(name, (RELEASE / name).read_bytes(), digest)
    package(KIT, sources(lists))
    print("Local review-source.zip SHA-256", verify(KIT))


if __name__ == "__main__":
    main()
