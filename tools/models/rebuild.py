"""Independent, disposable Linux build. Compare only; never package the result."""

from collections import Counter
import hashlib
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import tarfile
from urllib.request import urlopen

from prepare import ASSETS, ORT_PACKAGE, ORT_REVISION, ORT_SHA256, checked


WORK = Path(".models/rebuild").resolve()
SOURCE = WORK / "s"
BUILD = WORK / "b/wasm_inferencing"
RELEASE = BUILD / "Release"
SDK = SOURCE / "cmake/external/emsdk"
TOOLCHAIN = "aaa43392544d695232b70eda706d751f18980c2a"
BASE = "ort-wasm-simd-threaded"
LOADER_SHA256 = "30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3"


def fetch(url, path, digest):
    path.parent.mkdir(parents=True, exist_ok=True)
    with urlopen(url, timeout=120) as response, path.open("xb") as output:
        shutil.copyfileobj(response, output)
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
            raise ValueError(f"Digest mismatch: {path.name}")


def inputs():
    subprocess.run(["git", "init", "-q", SOURCE], check=True)
    for args in [
        ["remote", "add", "origin", "https://github.com/microsoft/onnxruntime.git"],
        ["fetch", "--depth=1", "origin", ORT_REVISION],
        ["checkout", "--detach", ORT_REVISION],
        ["config", "core.abbrev", "9"],
        ["submodule", "update", "--init", "--recursive", "--depth=1"],
    ]:
        subprocess.run(["git", *args], cwd=SOURCE, check=True)

    # Fill ORT's local mirror from its own pinned URLs with independent SHA-256 checks.
    deps = (SOURCE / "cmake/deps.txt").read_bytes()
    checked("deps.txt", deps, ASSETS["notices"]["deps.txt"])
    urls = {
        row.split(";")[0]: row.split(";")[1]
        for row in deps.decode().splitlines() if row and not row.startswith("#")
    }
    for line in Path(__file__).with_name("runtime.sha256").read_text().splitlines():
        digest, name = line.split()
        url = urls[name]
        fetch(url, SOURCE / "mirror" / url.removeprefix("https://"), digest)

    # emsdk uses the download prefix and Node version in its pinned manifest.
    fetch(
        f"https://storage.googleapis.com/webassembly/emscripten-releases-builds/linux/{TOOLCHAIN}/wasm-binaries.tar.xz",
        SDK / "downloads" / f"{TOOLCHAIN}-wasm-binaries.tar.xz",
        "5f1565fe45a1223cedf3b0300f5089c2c64954d2895b2aaedc85043c719be965",
    )
    node = "node-v22.16.0-linux-x64.tar.xz"
    fetch(
        f"https://nodejs.org/dist/v22.16.0/{node}",
        SDK / "downloads" / node,
        "f4cb75bb036f0d0eddf6b79d9596df1aaab9ddccd6a20bf489be5abe9467e84e",
    )
    fetch(
        "https://github.com/Kitware/CMake/releases/download/v3.28.6/cmake-3.28.6-linux-x86_64.tar.gz",
        WORK / "cmake.tar.gz",
        "931e3c0d546ee03ca72bb147ccd9b49e3b6252f765f66bf21b9d165519940458",
    )
    subprocess.run(["tar", "-xzf", "cmake.tar.gz"], cwd=WORK, check=True)


def compile_runtime():
    BUILD.parent.mkdir()
    # Reproduce __FILE__ strings without creating or mounting the upstream agent paths.
    env = dict(
        os.environ,
        PATH=f"{WORK}/cmake-3.28.6-linux-x86_64/bin:/usr/bin:/bin:{os.environ['PATH']}",
        EMCC_CFLAGS=f"-ffile-prefix-map={WORK}=/mnt/azure_nvme_temp/_work/1",
        EMSDK_KEEP_DOWNLOADS="1", npm_config_ignore_scripts="true", npm_config_audit="false",
    )
    subprocess.run([
        "/usr/bin/python3", SOURCE / "tools/ci_build/build.py",
        "--parallel", "4", "--config", "Release", "--skip_submodule_sync",
        "--build_wasm", "--enable_wasm_simd", "--enable_wasm_threads",
        "--target", "onnxruntime_webassembly", "--skip_tests", "--disable_rtti",
        "--build_dir", BUILD, "--enable_wasm_api_exception_catching", "--wasm_run_tests_in_browser",
        "--cmake_extra_defines", "FETCHCONTENT_TRY_FIND_PACKAGE_MODE=NEVER",
        f"CMAKE_EXE_LINKER_FLAGS=-Wl,-Map={WORK}/link.map",
    ], cwd=BUILD.parent, env=env, check=True)


def inventory():
    # The link map sees only selected object contributions. Compiler dependency
    # files also see header-only code, conservatively including unused definitions.
    link = (WORK / "link.map").read_text()
    objects = set(re.findall(r"(\S+\.a\([^\s()]+\.o\)|\S+\.o):\(", link))
    inputs = set()
    for dep in RELEASE.rglob("*.o.d"):
        fields = dep.read_text().replace("\\\n", " ").split()
        inputs.update(path for path in fields[1:] if path.startswith(f"{WORK}/"))
    if not objects or not any(path.endswith("EigenNonBlockingThreadPool.h") for path in inputs):
        raise ValueError("Incomplete link map or compiler dependencies")

    archives = Counter(Path(obj.split("(")[0]).name for obj in objects)
    groups = Counter()
    for path in sorted(inputs):
        source = Path(path)
        if "_deps" in source.parts:
            group = source.parts[source.parts.index("_deps") + 1]
        elif source.is_relative_to(SDK):
            group = "emsdk"
        else:
            group = "ORT" if source.is_relative_to(SOURCE) else "generated"
        groups[group] += 1
    for label, counts in [("linked objects", archives), ("source/header paths", groups)]:
        print(label, dict(sorted(counts.items())))
    for marker in ("EigenNonBlockingThreadPool.h", "third_party/utf8_range/", "util/rune.cc"):
        print("compiler inputs matching", marker, sum(marker in path for path in inputs))
    notices = set()
    for tree in (RELEASE / "_deps").glob("*-src"):
        for path in tree.rglob("*"):
            if path.is_file() and re.match(r"^(licen[cs]e|notice|copying|copyright)", path.name, re.I):
                notices.add(f"{hashlib.sha256(path.read_bytes()).hexdigest()}  {path}")
    if not notices:
        raise ValueError("No third-party notices found")
    for name, entries in [("objects", objects), ("inputs", inputs), ("notices", notices)]:
        listing = "\n".join(sorted(entries)).replace(str(WORK), ".").encode()
        (WORK / f"{name}.txt").write_bytes(listing)
        print(name, len(entries), hashlib.sha256(listing).hexdigest())


def compare():
    filename = subprocess.check_output(
        ["npm", "pack", "--ignore-scripts", "--silent", ORT_PACKAGE], cwd=WORK, text=True
    ).strip()
    package = WORK / filename
    checked(ORT_PACKAGE, package.read_bytes(), ORT_SHA256)
    mismatches = []
    with tarfile.open(package) as archive:
        for name, digest in [
            (BASE + ".wasm", ASSETS["candidate"][BASE + ".wasm"]),
            (BASE + ".mjs", LOADER_SHA256),
        ]:
            expected = checked(name, archive.extractfile(f"package/dist/{name}").read(), digest)
            actual = (RELEASE / name).read_bytes()
            print(name, hashlib.sha256(actual).hexdigest(), "identical:", actual == expected)
            if actual != expected:
                mismatches.append(name)
    inventory()
    if mismatches:
        raise ValueError(f"Rebuild differs from npm: {mismatches}")


if __name__ == "__main__":
    if platform.system() != "Linux" or platform.machine() != "x86_64":
        raise SystemExit("Use a disposable x86-64 Linux checkout")
    WORK.mkdir(parents=True)
    inputs()
    compile_runtime()
    compare()
