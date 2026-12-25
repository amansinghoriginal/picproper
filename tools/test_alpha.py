"""Exercise local packaging with the manual bundle and synthetic model bytes."""

from contextlib import redirect_stdout
from hashlib import sha256
import io
import json
from pathlib import Path
import shutil
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import alpha


class Rehearsal(unittest.TestCase):
    def setUp(self):
        self.commit = alpha.run("git", "rev-parse", "HEAD")
        self.dist = Path(".models/artifact-test/dist-alpha")
        work = self.dist.parent
        work.mkdir(parents=True)
        self.addCleanup(shutil.rmtree, work)
        shutil.copytree("dist", self.dist)
        self.out = work / "release"
        self.site = work / "rehearsal/site"
        self.enterContext(patch.multiple(alpha, DIST=self.dist, SITE=self.site, OUT=self.out, PINS={}))
        self.enterContext(redirect_stdout(io.StringIO()))
        self.worker = self.dist / "sw.js"
        header = self.worker.read_text().splitlines()[0].removeprefix("const build = ")
        self.assets = json.loads(header.removesuffix(";"))["assets"]
        model = {}
        for key, name in alpha.MODELS.items():
            data = f"synthetic {key}".encode()
            (self.dist / name).write_bytes(data)
            alpha.PINS[name] = sha256(data).hexdigest()
            model[key] = {"path": name, "hash": alpha.digest(data)}
            mime = "application/wasm" if key == "wasm" else "application/octet-stream"
            self.assets.append({"path": name, "type": mime})
        self.model = alpha.digest(alpha.compact(model).encode())
        for page in self.dist.glob("*.html"):
            text = page.read_text().replace("<head>", '<head><meta name="robots" content="noindex">')
            text = text.replace("Base source (local changes)", "Source code ·")
            page.write_text(text.replace("Development build", alpha.VERSION))
        self.script, = self.dist.glob("assets/*.js")
        self.editor()

    def editor(self, version=alpha.VERSION, commit=None, model=None):
        commit = commit or self.commit
        self.script.write_text(f"""
const channel = new MessageChannel();
navigator.serviceWorker.controller.postMessage({{
  action: "prepare", script: import.meta.url, model: "{model or self.model}",
  profile: {{ id: "us/passport/print", revision: 1 }}
}}, [channel.port2]);
document.body.innerHTML = `<button>Help</button><dialog><details>
  <summary>About PicProper</summary><p>PicProper · {version} · U.S. print profile 1</p>
  <a href="{alpha.REPO}/tree/{commit}">Source code · {commit[:12]}</a>
</details></dialog>`;
document.querySelector("button").onclick = () => document.querySelector("dialog").showModal();
// Decoy: {self.commit} {alpha.VERSION} {self.model}
""")
        self.rehash()

    def rehash(self):
        for item in self.assets:
            item["hash"] = alpha.digest((self.dist / item["path"]).read_bytes())
        manifest = {"profile": alpha.PROFILE, "model": self.model, "assets": self.assets}
        build = {"version": alpha.digest(alpha.compact(manifest).encode()), **manifest}
        self.worker.write_text(f'const build = {alpha.compact(build)};\n'
                               f'const supportedModel = "{self.model}";\n'
                               + Path("tools/offline-worker.js").read_text())

    def prepare(self):
        run = alpha.run

        def fixture(*args, **kwargs):
            if args[0:2] in (("git", "status"), ("git", "tag")):
                return ""
            if args[2:3] != ("tools/models/alpha.py",):
                return run(*args, **kwargs)
            _, _, _, action, dist, archive = args
            self.assertEqual((dist, archive), (self.dist, self.out / "model-source.zip"))
            if action == "package":
                with ZipFile(archive, "x") as kit:
                    kit.writestr("fixture", "synthetic source")
            else:
                self.assertEqual(action, "verify")
            return json.dumps({"assets": alpha.PINS, "notices": "1" * 64,
                               "source": alpha.checksum(archive)})

        self.enterContext(patch.object(alpha, "run", fixture))
        alpha.main(["prepare", self.commit])
        self.review = [self.commit, alpha.checksum(self.out / "evidence.json")]

    def test_offline_recovery_after_interrupted_rollout(self):
        self.prepare()
        alpha.main(["verify", *self.review])
        with ZipFile(self.out / alpha.SOURCE) as source:
            self.assertEqual(source.read("LICENSE"), Path("LICENSE").read_bytes())
        sbom = json.loads((self.out / "npm.cdx.json").read_bytes())
        self.assertEqual(sbom["metadata"]["component"]["version"], "0.1.0-alpha.1")
        expected = alpha.inventory(self.dist)
        shutil.rmtree(self.dist)

        def interrupt(stage, _):
            (stage / "index.html").write_text("partial")
            raise InterruptedError

        with patch.object(ZipFile, "extractall", side_effect=interrupt), self.assertRaises(InterruptedError):
            alpha.main(["restore", *self.review])
        self.assertFalse(self.site.exists())
        abandoned = self.site.with_name("staging")
        abandoned.mkdir()
        (abandoned / "index.html").write_text("partial after abrupt stop")
        alpha.main(["restore", *self.review])
        self.assertEqual((abandoned / "index.html").read_text(), "partial after abrupt stop")
        with self.assertRaisesRegex(ValueError, "Withdraw"):
            alpha.main(["restore", *self.review])
        self.assertEqual(alpha.inventory(self.site), expected)
        alpha.main(["withdraw"])
        self.assertFalse(self.site.exists())
        alpha.main(["restore", *self.review])
        self.assertEqual(alpha.inventory(self.site), expected)

    def test_no_tag_or_implicit_approval(self):
        self.prepare()
        with self.assertRaisesRegex(ValueError, "approval"):
            alpha.main(["check-tag", *self.review])
        with patch.object(alpha, "run", side_effect=[self.commit, "", "", "0" * 40]):
            with self.assertRaisesRegex(ValueError, "tag target"):
                alpha.main(["check-tag", *self.review, "--owner-approved"])
        with patch.object(alpha, "run", side_effect=[self.commit, " M app"]):
            with self.assertRaisesRegex(ValueError, "Dirty"):
                alpha.main(["prepare", self.commit])
        with self.assertRaisesRegex(ValueError, "digest"):
            alpha.main(["restore", self.commit, "f" * 64])

    def test_build_or_any_record_changed_after_testing(self):
        self.prepare()
        for name in (*alpha.RECORDS, "evidence.json"):
            record = self.out / name
            data = record.read_bytes()
            record.write_bytes(data[:-1])
            with self.subTest(record=name), self.assertRaises(ValueError):
                alpha.main(["verify", *self.review])
            record.write_bytes(data)
        (self.dist / "picproper-192.png").write_bytes(b"changed")
        self.rehash()
        with self.assertRaisesRegex(ValueError, "Build changed"):
            alpha.main(["verify", *self.review])

    def test_invalid_inputs_even_with_updated_cache(self):
        for name, before, after, reason in (
            ("privacy.html", "noindex", "index", "noindex"),
            ("about.html", alpha.VERSION, alpha.VERSION + "0", "version"),
            ("about.html", self.commit, "0" * 40, "source"),
            ("index.html", "MIT License", "missing", "embedded"),
            ("THIRD-PARTY-NOTICES.md", "## scheduler", "## removed", "npm notices"),
            ("mesh.onnx", "synthetic", "different", "pin"),
        ):
            file = self.dist / name
            original = file.read_text()
            file.write_text(original.replace(before, after))
            self.rehash()
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, reason):
                alpha.check_site(self.commit)
            file.write_text(original)

    def test_identity_must_be_active_not_a_comment(self):
        for conflict in ({"commit": "0" * 40}, {"version": alpha.VERSION + "0"}, {"model": "other"}):
            self.editor(**conflict)
            with self.subTest(conflict=conflict), self.assertRaisesRegex(ValueError, "Editor"):
                alpha.check_site(self.commit)
        manual, = Path("dist/assets").glob("*.js")
        self.script.write_text(manual.read_text() + f"\n// {self.commit} {alpha.VERSION} {self.model}")
        self.rehash()
        with self.assertRaisesRegex(ValueError, "Editor"):
            alpha.check_site(self.commit)

    def test_inert_or_misplaced_noindex_is_not_a_head_directive(self):
        page = self.dist / "privacy.html"
        original = page.read_text()
        meta = '<meta name="robots" content="noindex">'
        for html in (original.replace(meta, f"<template>{meta}</template>"),
                     original.replace(meta, "").replace("</body>", f"{meta}</body>")):
            page.write_text(html)
            self.rehash()
            with self.assertRaisesRegex(ValueError, "noindex"):
                alpha.check_site(self.commit)

    def test_reject_extra_missing_and_linked_files(self):
        extra = self.dist / "extra.txt"
        extra.write_text("not part of the release")
        with self.assertRaisesRegex(ValueError, "static files"):
            alpha.check_site(self.commit)
        extra.unlink()
        worker = self.dist / "landmarks.js"
        worker.unlink()
        with self.assertRaisesRegex(ValueError, "static files"):
            alpha.check_site(self.commit)
        worker.symlink_to("mesh.onnx")
        with self.assertRaisesRegex(ValueError, "regular file"):
            alpha.check_site(self.commit)
