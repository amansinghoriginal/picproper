"""Seal one existing alpha build. No network, publishing or Git writes."""

import argparse
from base64 import b64encode
from hashlib import file_digest, sha256
from html import escape
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
from time import time_ns
from zipfile import ZipFile, ZipInfo


VERSION = "v0.1.0-alpha.1"
PROFILE = {"id": "us/passport/print", "revision": 1}
REPO = "https://github.com/amansinghoriginal/picproper"
DIST = Path("dist-alpha")
OUT = Path(".models/alpha-release")
SITE = Path(".models/alpha-rehearsal/site")
STATIC = f"picproper-{VERSION}.zip"
SOURCE = f"picproper-{VERSION}-source.zip"
MODEL_SOURCE = "model-source.zip"
RECORDS = (STATIC, SOURCE, MODEL_SOURCE, "npm.cdx.json", "draft.md")
MODELS = {
    "wasm": "ort-wasm-simd-threaded.wasm",
    "detector": "blazeface.onnx",
    "mesh": "mesh.onnx",
    "worker": "landmarks.js",
}
PINS = json.loads(Path("tools/models/assets.json").read_bytes())["candidate"]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(*args, **kwargs):
    return subprocess.check_output(args, text=True, **kwargs).strip()


def checkout(commit, tagged):
    require(re.fullmatch("[0-9a-f]{40}", commit) and run("git", "rev-parse", "HEAD") == commit,
            "Expected the full reviewed HEAD")
    require(not run("git", "status", "--porcelain", "--untracked-files=normal"), "Dirty checkout")
    require(run("git", "tag", "--points-at", commit, "--list", "v*") in ("", VERSION),
            "Another version points at this commit")
    if tagged or run("git", "tag", "--list", VERSION):
        require(run("git", "rev-parse", "--verify", f"refs/tags/{VERSION}^{{commit}}") == commit,
                "Wrong tag target; never retag")
    if tagged:
        run("git", "merge-base", "--is-ancestor", commit, "refs/remotes/origin/main")


def compact(value):
    return json.dumps(value, separators=(",", ":"))


def digest(data):
    return b64encode(sha256(data).digest()).decode()


def checksum(path):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size, "Missing regular file")
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


class Robots(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.directives = []
        self.feed(html.partition("</head>")[0])
        require(self.directives == ["noindex"], "Expected noindex on every alpha page")

    def handle_starttag(self, tag, attrs):
        if tag == "meta" and dict(attrs).get("name") == "robots":
            self.directives.append(dict(attrs).get("content"))


def inventory(directory):
    require(directory.is_dir() and not directory.is_symlink(), "Missing static directory")
    names = {}
    for file in directory.rglob("*"):
        name = file.relative_to(directory).as_posix()
        if name == "assets" and file.is_dir() and not file.is_symlink():
            continue
        names[name] = checksum(file)
    return names


def check_site(commit):
    files = inventory(DIST)

    def asset(pattern):
        match, = (name for name in files if re.fullmatch(pattern, name))
        return match

    script = asset(r"assets/index-[\w-]+\.js")
    html = "text/html; charset=utf-8"
    types = {
        "index.html": html, script: "text/javascript",
        asset(r"assets/index-[\w-]+\.css"): "text/css",
        asset(r"assets/mark-[\w-]+\.svg"): "image/svg+xml",
        "manifest.webmanifest": "application/manifest+json",
        "picproper-192.png": "image/png", "picproper-512.png": "image/png",
        "help.html": html, "privacy.html": html, "about.html": html,
        **{name: "application/wasm" if key == "wasm" else "application/octet-stream"
           for key, name in MODELS.items()},
    }
    require(files.keys() == types.keys() | {"sw.js", "THIRD-PARTY-NOTICES.md", "ROLLDOWN-NOTICE.txt"},
            "Unexpected or missing static files")
    for name in MODELS.values():
        if name != "landmarks.js":
            require(files[name] == PINS[name], "Model pin mismatch")

    def entry(path):
        return {"path": path, "hash": b64encode(bytes.fromhex(files[path])).decode()}

    model = digest(compact({key: entry(name) for key, name in MODELS.items()}).encode())
    assets = [{"path": path, "type": mime, "hash": entry(path)["hash"]} for path, mime in types.items()]
    manifest = {"profile": PROFILE, "model": model, "assets": assets}
    build = {"version": digest(compact(manifest).encode()), **manifest}
    prefix = f'const build = {compact(build)};\nconst supportedModel = "{model}";\n'
    require((DIST / "sw.js").read_bytes() == prefix.encode() + Path("tools/offline-worker.js").read_bytes(),
            "Wrong profile, model, worker or cache inventory")
    stamp = re.compile(rf"(?<![\w.-]){re.escape(VERSION)}(?![\w.+-])")
    editor = (DIST / script).read_text()
    require(stamp.search(editor) and commit in editor and model in editor, "Editor identity mismatch")
    pages = {name: (DIST / name).read_text() for name in types if name.endswith(".html")}
    for page in pages.values():
        Robots(page)
    about = pages["about.html"]
    require(stamp.search(about.partition("<pre>")[0]) and f'href="{REPO}/tree/{commit}"' in about
            and "Base source (local changes)" not in about, "Wrong About version or source")
    notices = (DIST / "THIRD-PARTY-NOTICES.md").read_text()
    packages = json.loads(Path("package-lock.json").read_bytes())["packages"]
    shipped = {}
    for name in ("react", "react-dom", "scheduler"):
        version = shipped[name] = packages[f"node_modules/{name}"]["version"]
        license_text = Path(f"node_modules/{name}/LICENSE").read_text().strip()
        require(license_text and f"## {name} - {version} (MIT)\n\n{license_text}" in notices,
                "Incomplete npm notices")
    require(files["ROLLDOWN-NOTICE.txt"] == checksum(Path("public/ROLLDOWN-NOTICE.txt"))
            == checksum(Path("node_modules/rolldown/LICENSE")), "Wrong Rolldown notice")
    shipped["rolldown"] = packages["node_modules/rolldown"]["version"]
    for text in (Path("LICENSE").read_text(), notices, Path("public/ROLLDOWN-NOTICE.txt").read_text()):
        block = f"<pre>{escape(text)}</pre>"
        require(block in about and block in pages["index.html"], "Incomplete embedded notices")
    return {"files": files, "profile": PROFILE, "model": model, "cache": build["version"],
            "shippedNpm": shipped}


def model_source(command, files):
    report = json.loads(run(sys.executable, "-B", "tools/models/alpha.py", command,
                            DIST, OUT / MODEL_SOURCE))
    require(report["assets"] == {name: files[name] for name in MODELS.values()}
            and re.fullmatch("[0-9a-f]{64}", report["notices"])
            and report["source"] == checksum(OUT / MODEL_SOURCE), "Model source mismatch")
    return report


def sbom(shipped):
    # npm requires a version for the root purl. Supply it only to isolated lockfile copies.
    project = OUT / "picproper"
    project.mkdir()
    try:
        for filename in ("package.json", "package-lock.json"):
            data = json.loads(Path(filename).read_bytes())
            data["version"] = VERSION[1:]
            if filename == "package-lock.json":
                data["packages"][""]["version"] = VERSION[1:]
            (project / filename).write_text(json.dumps(data))
        result = run("npm", "sbom", "--offline", "--package-lock-only", "--sbom-format=cyclonedx",
                     cwd=project)
        bom = json.loads(result)
        require(bom["metadata"]["component"]["version"] == VERSION[1:]
                and set(shipped.items()) <= {(c["name"], c["version"]) for c in bom["components"]},
                "Incomplete npm SBOM")
        (OUT / "npm.cdx.json").write_text(result + "\n")
    finally:
        shutil.rmtree(project)


def prepare(commit):
    site = check_site(commit)
    OUT.mkdir(parents=True)
    models = model_source("package", site["files"])
    sbom(site["shippedNpm"])
    run("git", "archive", "--format=zip", f"--output={OUT / SOURCE}", commit)
    with ZipFile(OUT / STATIC, "x") as archive:
        for name in sorted(site["files"]):
            archive.writestr(ZipInfo(name), (DIST / name).read_bytes())
    source = f"{REPO}/tree/{commit}"
    docs = f"{REPO}/blob/{commit}/docs"
    (OUT / "draft.md").write_text(f"""# PicProper {VERSION} — draft prerelease, not stable

Try editable on-device eye and chin suggestions for the open photo. Mark the crown and confirm all four points. Suggestions may fail or be wrong; manual alignment remains available. No automated photo-quality or extra-face checks, accuracy claim or guarantee of acceptance. Broad photo and real-device validation remain open.

Photos and marks stay in the browser. The host may log app requests; offline copies cannot be recalled. Use synthetic examples for feedback. See [privacy and limitations]({docs}/architecture.md).

[Reviewed source]({source}) · GPL-3.0-only · [model changes and credits]({docs}/models.md). Supply `{SOURCE}` and `{MODEL_SOURCE}` with the download. Full notices in About. Static `{STATIC}` SHA-256: `{checksum(OUT / STATIC)}`. See `evidence.json` for all digests.

Before publication add merged changes, actual checks and omissions, verified source download links, host and recovery instructions. Mark as prerelease, not latest. No approval or live results implied.
""")
    evidence = {
        "version": VERSION, "commit": commit, "source": source, **site, "models": models,
        "records": {name: checksum(OUT / name) for name in RECORDS},
        "inputs": {name: checksum(Path(name)) for name in ("package-lock.json", "tools/models/assets.json")},
        "node": run("node", "--version"), "npm": run("npm", "--version"),
        "procedure": docs + "/testing.md#alpha-rehearsal",
    }
    path = OUT / "evidence.json"
    path.write_text(json.dumps(evidence, indent=2, sort_keys=True) + "\n")
    pin = checksum(path)
    archived(commit, pin)
    print(f"Local draft only. Record evidence.json SHA-256 separately: {pin}")


def archived(commit, pin):
    path = OUT / "evidence.json"
    require(checksum(path) == pin, "Evidence digest mismatch")
    evidence = json.loads(path.read_bytes())
    require(evidence["version"] == VERSION and evidence["commit"] == commit, "Wrong release")
    require(evidence["records"] == {name: checksum(OUT / name) for name in RECORDS},
            "Archive or evidence changed")
    with ZipFile(OUT / STATIC) as archive:
        require(archive.namelist() == sorted(evidence["files"]), "Wrong ZIP inventory")
        for name, expected in evidence["files"].items():
            require(re.fullmatch(r"(assets/)?[\w-]+\.[\w-]+", name)
                    and sha256(archive.read(name)).hexdigest() == expected, "Wrong archived payload")
    return evidence


def restore(evidence):
    stage = SITE.with_name("staging")
    require(not SITE.exists() and not SITE.is_symlink(), "Withdraw the rehearsal site first")
    stage.mkdir(parents=True)
    try:
        with ZipFile(OUT / STATIC) as archive:
            archive.extractall(stage, evidence["files"])
        require(inventory(stage) == evidence["files"], "Restore mismatch")
        stage.rename(SITE)
    finally:
        if stage.exists():
            shutil.rmtree(stage)


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("withdraw")
    for action in ("prepare", "verify", "restore", "check-tag"):
        command = commands.add_parser(action)
        command.add_argument("commit")
        if action != "prepare":
            command.add_argument("digest")
        if action == "check-tag":
            command.add_argument("--owner-approved", action="store_true")
    args = parser.parse_args(argv)
    require(not any(p.is_symlink() for p in (OUT.parent, OUT, SITE.parent, SITE)), "Unexpected link")
    if args.action == "withdraw":
        require(SITE.is_dir(), "Missing rehearsal site")
        SITE.rename(SITE.with_name(f"withdrawn-{time_ns()}"))
        return
    if args.action == "restore":
        return restore(archived(args.commit, args.digest))
    tagged = args.action == "check-tag"
    if tagged:
        require(args.owner_approved, "Explicit owner approval required for the tag check")
    checkout(args.commit, tagged)
    if args.action == "prepare":
        return prepare(args.commit)
    evidence = archived(args.commit, args.digest)
    site = check_site(args.commit)
    require(all(evidence[key] == value for key, value in site.items()), "Build changed")
    require(model_source("verify", site["files"]) == evidence["models"], "Model records changed")
    print("Verified tag and local bytes only." if tagged else "Verified local bytes only; no tag required.")


if __name__ == "__main__":
    main(sys.argv[1:])
