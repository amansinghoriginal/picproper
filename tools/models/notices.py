"""Stage public source and supplemental notices for review, never deployment."""

from pathlib import Path
import re
import tarfile
from zipfile import ZipFile

from prepare import ASSETS, EMSCRIPTEN, ORT, ROOT, checked, download, source


FILES = {
    "abseil_cpp": ["LICENSE", "AUTHORS"],
    "date": ["LICENSE.txt"],
    "dlpack": ["LICENSE"],
    "eigen": ["COPYING.README", "COPYING.MPL2", "COPYING.APACHE", "COPYING.BSD", "COPYING.MINPACK"],
    "flatbuffers": ["LICENSE"],
    "json": ["LICENSE.MIT"],
    "microsoft_gsl": ["LICENSE"],
    "mp11": [],
    "onnx": ["LICENSE", "NOTICE"],
    "protobuf": ["LICENSE", "third_party/utf8_range/LICENSE"],
    "re2": ["LICENSE"],
    "safeint": ["LICENSE"],
}


def collect(name, entries, read):
    for path in FILES[name]:
        yield path, read(path)
    if name == "re2":
        for path in ("util/utf.h", "util/rune.cc"):
            text = read(path)
            yield path, text[:text.index(b"*/") + 2]
    if name == "date":
        for path in sorted(entries):
            if path.startswith("include/date/") and path.endswith(".h"):
                text = read(path)
                end = b"// SOFTWARE."
                yield path, text[text.index(b"// The MIT License"):text.index(end) + len(end)]
    if name in ("json", "mp11"):
        credits = {
            line for path in entries if path.startswith("include/") and path.endswith(".hpp")
            for line in read(path).splitlines()[:15] if b"Copyright" in line
        }
        yield "header credits", b"\n".join(sorted(credits))
    if name == "eigen":
        for path in ("Eigen/src/Core/arch/Default/Half.h", "Eigen/src/Geometry/AlignedBox.h",
                     "Eigen/src/OrderingMethods/Eigen_Colamd.h", "Eigen/src/SparseLU/SparseLU_Memory.h"):
            yield path, read(path).split(b"#ifndef", 1)[0]


def main():
    deps = (ROOT / "notices/deps.txt").read_bytes()
    checked("deps.txt", deps, ASSETS["notices"]["deps.txt"])
    urls = {s.split(";")[0]: s.split(";")[1] for s in deps.decode().splitlines()
            if s and not s.startswith("#")}
    pins = {name: digest for digest, name in (
        row.split() for row in Path(__file__).with_name("runtime.sha256").read_text().splitlines()
    )}
    records = {}
    for name in FILES:
        path = source(urls[name], pins[name])
        if name == "protobuf":
            with tarfile.open(path) as archive:
                records[name] = list(collect(name, [], lambda p: archive.extractfile("protobuf-33.6/" + p).read()))
        else:
            with ZipFile(path) as archive:
                entries = {p.partition("/")[2]: p for p in archive.namelist()}
                records[name] = list(collect(name, entries, lambda p: archive.read(entries[p])))

    documents = [
        ("Boost MP11", "https://raw.githubusercontent.com/boostorg/boost/boost-1.82.0/LICENSE_1_0.txt",
         "c9bff75738922193e67fa726fa225535870d2aa1059f91452c411736284ad566"),
        ("LLVM libc", EMSCRIPTEN + "system/lib/llvm-libc/LICENSE.TXT",
         "ebcd9bbf783a73d05c53ba4d586b8d5813dcdf3bbec50265860ccc885e606f47"),
        ("libunwind", EMSCRIPTEN + "system/lib/libunwind/LICENSE.TXT",
         "b5efebcaca80879234098e52d1725e6d9eb8fb96a19fce625d39184b705f7b6d"),
    ]
    for label, url, digest in documents:
        records[label] = [(url, checked(url, download(url), digest))]
    headers = [
        ("include/onnxruntime/core/platform/Barrier.h", rb"^.*?(?=#include)",
         "536e79c70c3f9420209793aeff41d923f174b9803fb5872b8bd356859a5abc18"),
        ("include/onnxruntime/core/platform/threadpool.h", rb"^.*?(?=#pragma)",
         "ab44160ba88aad3a12e027986f6fecb97792b4a6ed55140079f532d61655c00f"),
        ("include/onnxruntime/core/session/onnxruntime_float16.h",
         rb"// The conversion routines.*?SUCH DAMAGE\.",
         "88b242845d25981633a0bbd1c148e273cf8bfb016ea3f57c4af41a06530f72b0"),
        ("onnxruntime/contrib_ops/cpu/murmur_hash3.cc", rb"^.*?(?=#include)",
         "33da04dad8d7f07c964bb555fa68c03741e236f1513a668c0786f6f658d92765"),
    ]
    records["ORT"] = []
    for name, pattern, digest in headers:
        contents = source(ORT + name, digest).read_bytes()
        records["ORT"].append((name, re.search(pattern, contents, re.S)[0]))
    esbuild = "js/node_modules/esbuild/LICENSE.md"
    records["esbuild"] = [(esbuild, checked(esbuild, (ROOT / esbuild).read_bytes(),
        "b40ec5baec7bb34fa5b1c09521fa3cd52d5fad7adafed74932a2010d3612a681"))]
    with (ROOT / "supplement.txt").open("wb") as out:
        out.write(b"Review candidates only. Supplement to .models/notices/, not release clearance.\n")
        for name, docs in records.items():
            for path, data in docs:
                out.write(f"\n== {name}: {path} ==\n".encode() + data + b"\n")
    print("Supplemental review notices written to .models/supplement.txt")


if __name__ == "__main__":
    main()
