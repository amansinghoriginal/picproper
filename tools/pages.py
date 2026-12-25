"""Stage the sealed public alpha for Pages. Never build or execute its contents."""

import argparse
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import stat
import subprocess
from urllib.request import urlopen
from zipfile import ZipFile

from alpha import MODEL_SOURCE, REPO, SOURCE, STATIC, VERSION, inventory, require


# Independent rehearsal record: https://github.com/amansinghoriginal/picproper/issues/65#issuecomment-8074538033
COMMIT = "3d624a81f8d0de9309d12bcce021ab60b69b1ced"
EVIDENCE_SHA = "c1942d793a573803f01bd07a4909bbd0d53678397613e96cfae993f098550d60"
STATIC_SHA = "447c1df98315886c8bcb3aa16ecc8d83b984c75ff9fdf63cccf9f50bd9ff7416"
HOST = "picproper.amantalks.com"
SITE_FILES = {
    "index.html", "about.html", "help.html", "privacy.html", "manifest.webmanifest", "sw.js",
    "assets/index-CmKlzsK_.js", "assets/index-Cs4OOrzS.css", "assets/mark-CeDkuFqd.svg",
    "picproper-192.png", "picproper-512.png", "ROLLDOWN-NOTICE.txt", "THIRD-PARTY-NOTICES.md",
    "ort-wasm-simd-threaded.wasm", "blazeface.onnx", "mesh.onnx", "landmarks.js",
}


def api(path):
    repo = REPO.removeprefix("https://github.com/")
    return json.loads(subprocess.check_output(["gh", "api", f"repos/{repo}/{path}"]))


def release_assets():
    release = api(f"releases/tags/{VERSION}")
    require(release["html_url"] == f"{REPO}/releases/tag/{VERSION}"
            and release["tag_name"] == VERSION and release["published_at"]
            and release["draft"] is False and release["prerelease"] is True,
            "Expected the public alpha prerelease")

    # target_commitish can be a branch. Resolve the actual lightweight or annotated tag.
    tag = api(f"git/ref/tags/{VERSION}")
    require(tag["ref"] == f"refs/tags/{VERSION}", "Wrong tag")
    target = tag["object"]
    if target["type"] == "tag":
        target = api(f"git/tags/{target['sha']}")["object"]
    require(target["type"] == "commit" and target["sha"] == COMMIT, "Wrong tag target")
    require(api(f"compare/{COMMIT}...main")["merge_base_commit"]["sha"] == COMMIT,
            "Reviewed commit is not on main")
    return release["assets"]


def stage(read, site):
    def verified(name, expected):
        data = read(name)
        require(sha256(data).hexdigest() == expected, f"Digest mismatch: {name}")
        return data

    evidence = json.loads(verified("evidence.json", EVIDENCE_SHA))
    records = evidence["records"]
    require(evidence["version"] == VERSION and evidence["commit"] == COMMIT
            and records[STATIC] == STATIC_SHA, "Wrong release evidence")
    for name in (SOURCE, MODEL_SOURCE):
        verified(name, records[name])

    files = evidence["files"]
    with ZipFile(BytesIO(verified(STATIC, STATIC_SHA))) as archive:
        require(files.keys() == SITE_FILES and archive.namelist() == sorted(SITE_FILES),
                "Wrong static inventory")
        for item in archive.infolist():
            # The sealed ZIP records permissions without Unix file type bits.
            require(item.orig_filename == item.filename
                    and stat.S_IFMT(item.external_attr >> 16) in (0, stat.S_IFREG),
                    "Expected regular static files only")
        site.mkdir(parents=True)
        archive.extractall(site)
    require(inventory(site) == files, "Static file digest mismatch")


def prepare(site):
    assets = release_assets()
    pages = api("pages")
    require(pages["build_type"] == "workflow" and pages["public"] is True
            and pages["cname"] == HOST and pages["html_url"] == f"https://{HOST}/"
            and pages["https_enforced"] is True and pages["protected_domain_state"] == "verified"
            and pages["https_certificate"]["state"] == "approved"
            and HOST in pages["https_certificate"]["domains"], "Unexpected Pages configuration")

    def download(name):
        url = f"{REPO}/releases/download/{VERSION}/{name}"
        require(any(a["name"] == name and a["state"] == "uploaded"
                    and a["browser_download_url"] == url for a in assets), f"Missing asset: {name}")
        # Anonymous access, including both corresponding-source archives.
        with urlopen(url, timeout=60) as response:
            return response.read(24 * 1024 * 1024)

    stage(download, site)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--offline", type=Path, metavar="SEALED_DIRECTORY")
    source.add_argument("--public", action="store_true")
    args = parser.parse_args()
    if args.offline:
        stage(lambda name: (args.offline / name).read_bytes(), Path(".models/pages-check"))
    else:
        prepare(Path("pages-site"))
