"""Prepare a local experiment, never the application bundle."""

import hashlib
import io
import json
from pathlib import Path
import platform
import subprocess
import tarfile
from urllib.request import urlopen
from zipfile import ZipFile

from convert import convert


ROOT = Path(".models")
SOURCES = ROOT / "sources"
ASSETS = json.loads(Path(__file__).with_name("assets.json").read_text())
ORT = "https://raw.githubusercontent.com/microsoft/onnxruntime/6af1a932e2286d5c58166085d24c68783033edee/"
EMSCRIPTEN = "https://raw.githubusercontent.com/emscripten-core/emscripten/4.0.23/"
COMPILERS = {
    "osx-aarch_64": "54960dc0dd71d714d653ec2050bd3f3b0e8393f4c3f174dffc89445e5cee601f",
    "osx-x86_64": "47eb86a5ea0eed207916b81534774ab046036a66c2678cc3c2310c41cda9c2ed",
    "linux-aarch_64": "9a7af4dd2e1fbfd72d84cf8c98733198d0aae28966871e57dca5e90236cc7462",
    "linux-x86_64": "46f17ec11a31c78aee697c1e588924b8a3c85d72ffbd10690f6b617a331e4bd8",
}


def checked(name, data, expected):
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"SHA-256 mismatch: {name}")
    return data


def download(url):
    with urlopen(url, timeout=60) as response:
        return response.read()


def source(url, digest):
    path = SOURCES / url.split("/")[-1]
    path.write_bytes(checked(path, download(url), digest))
    return path


def package(spec, digest, group, files):
    archive = subprocess.check_output(
        ["npm", "pack", "--silent", "--ignore-scripts", spec], cwd=SOURCES, text=True
    ).strip()
    data = checked(spec, (SOURCES / archive).read_bytes(), digest)
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
        for name, member in files.items():
            save(group, name, tar.extractfile("package/" + member).read())


def save(group, name, data):
    path = ROOT / group / name
    path.write_bytes(checked(path, data, ASSETS[group][name]))
    print(f"{path}: {len(data):,} bytes")


def models():
    system = {"Darwin": "osx", "Linux": "linux"}[platform.system()]
    cpu = {"arm64": "aarch_64", "aarch64": "aarch_64", "x86_64": "x86_64"}[platform.machine()]
    target = f"{system}-{cpu}"
    compiler = source(
        f"https://github.com/protocolbuffers/protobuf/releases/download/v37.1/protoc-37.1-{target}.zip",
        COMPILERS[target],
    )
    protoc = SOURCES / "protoc"
    with ZipFile(compiler) as archive:
        protoc.write_bytes(archive.read("bin/protoc"))
    protoc.chmod(0o700)
    schema = source(
        "https://raw.githubusercontent.com/onnx/onnx/v1.22.0/onnx/onnx.proto",
        "a05cfbcd1370608b809c5b84c44e3198d3369036458e0b5f297e76ceaf9c4e1b",
    )
    task = source(
        "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
        "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
    )
    with ZipFile(task) as bundle:
        for member, output in [
            ("face_detector.tflite", "blazeface.onnx"),
            ("face_landmarks_detector.tflite", "mesh.onnx"),
        ]:
            original = bundle.read(member)
            save("reference", member, original)
            save("candidate", output, convert(original, protoc, schema))


def main():
    for group in [*ASSETS, "sources"]:
        (ROOT / group).mkdir(parents=True, exist_ok=True)

    save("notices", "Apache-2.0.txt", download("https://www.apache.org/licenses/LICENSE-2.0.txt"))
    save("notices", "protobuf.txt",
         download("https://raw.githubusercontent.com/protocolbuffers/protobuf/v37.1/LICENSE"))
    save("notices", "emscripten.txt", download(EMSCRIPTEN + "LICENSE"))
    save("notices", "musl.txt", download(EMSCRIPTEN + "system/lib/libc/musl/COPYRIGHT"))
    for library in ("libcxx", "libcxxabi", "compiler-rt"):
        save("notices", library + ".txt", download(EMSCRIPTEN + f"system/lib/{library}/LICENSE.TXT"))
    for path in ("LICENSE", "ThirdPartyNotices.txt", "cmake/deps.txt"):
        save("notices", Path(path).name, download(ORT + path))
    models()
    package(
        "onnxruntime-web@1.31.1",
        "bdccdb9fbb9ab537247c0c734e9b1d2b1b338b4f2a09faa58f0dc1cfa27c312c",
        "candidate",
        {
            "ort.wasm.bundle.min.mjs": "dist/ort.wasm.bundle.min.mjs",
            "ort-wasm-simd-threaded.wasm": "dist/ort-wasm-simd-threaded.wasm",
        },
    )
    package(
        "@tensorflow/tfjs-tflite@0.0.1-alpha.10",
        "ce63551608097a5ecb0f0128fc64c53c15843a851fcd17f83e66e1908a628d71",
        "reference",
        {
            "tflite_web_api_cc_simd.js": "wasm/tflite_web_api_cc_simd.js",
            "tflite_web_api_cc_simd.wasm": "wasm/tflite_web_api_cc_simd.wasm",
        },
    )


if __name__ == "__main__":
    main()
