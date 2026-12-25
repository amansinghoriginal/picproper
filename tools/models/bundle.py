"""Rebuild only ORT's WASM browser module, starting with the standalone loader."""

from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import subprocess
import tarfile

from prepare import ASSETS, ORT, ORT_SHA256, SOURCES, checked, download


JS = Path(".models/js").resolve()
TARGET = "ort.wasm.bundle.min.mjs"
LOADER = "ort-wasm-simd-threaded.mjs"
PINS = {
    "package-lock.json": "5b26350490c9d46401ded7c03313f57a88dda9e1fd8d41b6f67122ea4271ae7a",
    "web/package-lock.json": "983b7a9b324fb00bf1831cfd4b81535a5fe9e7e5b9da63860dbbb2f51476c0c2",
    "web/script/build.ts": "910cc498998ab4f122d4a9ce2501e9e4b8607986559b08143279eacfc51cc15d",
    "tsconfig.json": "0c1c1b52ccd108e8d4d5a369ed0417ccd9d1588b16bd239347422502e096c3b7",
    "web/tsconfig.json": "d0fc3a1065827f7685b26b1b274f45c15acda5ccbe800ba94d15038c396124d6",
    "web/lib/wasm/proxy-worker/tsconfig.json": "9a471e4ee3848a934b6686aeadf70ee0071d53ef1f1431fad8fba012d1365526",
    "web/package.json": "3274d95a36ef1d906fec7ac4eca2ae804bdf7c06c626e4d4a2c72b5d9ee03817",
    "common/package.json": "c8e59240260cd3d230f1417765e0dbe098323ef65a5785991059de1bd5d7cde0",
    "common/tsconfig.json": "9bb41e70af6a97ccdd52e2420ef2f39a591498aca3862732d1960fd9d5cc4d4c",
    "common/lib/type-helper.ts": "b5554b99ed285174bc655a6da44131bff7cb9eac2cb39d4766c34569bc41c91b",
    "common/lib/tensor-utils.ts": "72cd92f3a240d664ceec21a8f6eb34ee488f70cbb4e193ebdd6dee6780e6c0bd",
}


def get_source(name):
    contents = download(ORT + "js/" + name)
    if name in PINS:
        checked(name, contents, PINS[name])
    path = JS / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(contents)


def tools():
    # Preserve the upstream dependency closure and integrity, not unrelated SDKs.
    root = JS / "package-lock.json"
    locks = json.loads(root.read_bytes())["packages"]
    web = json.loads((JS / "web/package-lock.json").read_bytes())["packages"]
    roots = ["typescript", "terser", "esbuild", "minimist"]
    packages = {}
    pending = roots.copy()
    while pending:
        name = "node_modules/" + pending.pop()
        if name in packages:
            continue
        entry = packages[name] = locks[name]
        for key in ("dependencies", "optionalDependencies"):
            pending.extend(entry.get(key, {}))
    # The build script uses Web's source-map; source-map-support needs the older one.
    packages["node_modules/source-map-support/node_modules/source-map"] = packages[
        "node_modules/source-map"
    ]
    packages["node_modules/source-map"] = web["node_modules/source-map"]
    for entry in packages.values():
        if not entry["integrity"].startswith("sha512-"):
            raise ValueError("Missing tool integrity")
        entry.pop("resolved", None)
    versions = {name: packages["node_modules/" + name]["version"] for name in [*roots, "source-map"]}
    packages[""] = {"devDependencies": versions}
    root.rename(JS / "upstream-lock.json")
    (JS / "package.json").write_text(json.dumps({"private": True, **packages[""]}))
    root.write_text(json.dumps({"lockfileVersion": 3, "packages": packages}))
    subprocess.run(["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"], cwd=JS, check=True)
    (JS / "node_modules/onnxruntime-common").symlink_to(JS / "common", target_is_directory=True)


def build():
    # Keep the pinned build functions and only the WASM bundle invocation from main.
    program = (JS / "web/script/build.ts").read_text()
    start = program.index("// ort.wasm.bundle.min.mjs")
    end = program.index("// ort.webgl[.min].[m]js", start)
    single = "// PicProper: select only the original ort.wasm.bundle target.\n"
    single += program[:program.index("async function main(")] + "async function main() {\n"
    single += program[start:end] + "await postProcess(); await validate(); }\nvoid main();\n"
    (JS / "web/script/single.ts").write_text(single)
    tsc = ["node", "node_modules/typescript/bin/tsc", "--noCheck"]
    subprocess.run([*tsc, "-p", "common"], cwd=JS, check=True)
    subprocess.run([*tsc, "--target", "ES2020", "--module", "Node16",
                    "--esModuleInterop", "web/script/single.ts"], cwd=JS, check=True)
    subprocess.run(["node", "web/script/single.js"], cwd=JS, check=True)


def main():
    archive = SOURCES / "onnxruntime-web-1.31.1.tgz"
    checked(archive, archive.read_bytes(), ORT_SHA256)
    with tarfile.open(archive) as package:
        expected = {name: package.extractfile("package/dist/" + name).read()
                    for name in (TARGET, TARGET + ".map", LOADER)}
    checked(TARGET, expected[TARGET], ASSETS["candidate"][TARGET])
    dist = JS / "web/dist"
    if JS.exists():
        raise SystemExit("Remove the generated .models/js directory before rebuilding")
    JS.mkdir()
    dist.mkdir(parents=True)
    (dist / LOADER).write_bytes(expected[LOADER])
    source_map = json.loads(expected[TARGET + ".map"])
    sources = dict(zip(source_map["sources"], source_map["sourcesContent"], strict=True))
    embedded = sources.pop(LOADER)
    ts = {(dist / name).resolve().relative_to(JS).as_posix(): data for name, data in sources.items()}
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(get_source, [*PINS, *ts]))
    for name, data in ts.items():
        if (JS / name).read_bytes() != data.encode():
            raise ValueError(f"Source mismatch: {name}")
    print(f"{len(ts)} TypeScript sources match the pinned ORT revision")
    tools()
    build()
    actual = json.loads((dist / (TARGET + ".map")).read_bytes())
    if actual["sourcesContent"][actual["sources"].index(LOADER)] != embedded:
        raise ValueError("Transformed loader mismatch")
    for name in (TARGET, TARGET + ".map"):
        if (dist / name).read_bytes() != expected[name]:
            raise ValueError(f"Rebuilt {name} differs from npm")
    print("Transformed loader, bundle and source map match npm")


if __name__ == "__main__":
    main()
