"""Exercise the Pages handoff with synthetic releases and no network."""

from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import shutil
import stat
import unittest
from unittest.mock import patch
from zipfile import ZipFile, ZipInfo

import pages


def digest(data):
    return sha256(data).hexdigest()


class Pages(unittest.TestCase):
    def setUp(self):
        work = Path(".models/pages-test")
        work.mkdir(parents=True)
        self.addCleanup(shutil.rmtree, work)
        self.site = work / "site"
        self.files = {name: f"synthetic {name}".encode() for name in pages.SITE_FILES}
        self.data = {pages.SOURCE: b"project source", pages.MODEL_SOURCE: b"model source"}
        self.seal()

        base = f"{pages.REPO}/releases"
        self.urls = {f"{base}/download/{pages.VERSION}/{name}": name for name in self.data}
        self.release = {
            "html_url": f"{base}/tag/{pages.VERSION}", "tag_name": pages.VERSION,
            "published_at": "2026-01-01", "draft": False, "prerelease": True,
            "assets": [{"name": name, "state": "uploaded", "browser_download_url": url}
                       for url, name in self.urls.items()],
        }
        self.tag = {"ref": f"refs/tags/{pages.VERSION}",
                    "object": {"type": "commit", "sha": pages.COMMIT}}
        self.host = {
            "build_type": "workflow", "public": True, "cname": pages.HOST,
            "html_url": f"https://{pages.HOST}/", "https_enforced": True,
            "protected_domain_state": "verified",
            "https_certificate": {"state": "approved", "domains": [pages.HOST]},
        }
        responses = {
            f"releases/tags/{pages.VERSION}": self.release,
            f"git/ref/tags/{pages.VERSION}": self.tag,
            "git/tags/annotated": {"object": self.tag["object"]},
            f"compare/{pages.COMMIT}...main": {"merge_base_commit": {"sha": pages.COMMIT}},
            "pages": self.host,
        }
        self.enterContext(patch.object(pages, "api", responses.__getitem__))
        self.enterContext(patch.object(pages, "urlopen",
                                       lambda url, timeout: BytesIO(self.data[self.urls[url]])))

    def seal(self, *, extra=None, link=None):
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            for name in sorted(self.files):
                info = ZipInfo(name)
                if name == link:
                    info.external_attr = stat.S_IFLNK << 16
                archive.writestr(info, self.files[name])
            if extra:
                archive.writestr(extra, "extra")
        self.data[pages.STATIC] = buffer.getvalue()
        evidence = {
            "version": pages.VERSION, "commit": pages.COMMIT,
            "records": {name: digest(self.data[name])
                        for name in (pages.STATIC, pages.SOURCE, pages.MODEL_SOURCE)},
            "files": {name: digest(data) for name, data in self.files.items()},
        }
        self.data["evidence.json"] = json.dumps(evidence).encode()
        self.enterContext(patch.multiple(pages, EVIDENCE_SHA=digest(self.data["evidence.json"]),
                                         STATIC_SHA=digest(buffer.getvalue())))

    def test_only_verified_static_bytes_reach_fresh_site(self):
        self.tag["object"] = {"type": "tag", "sha": "annotated"}
        pages.prepare(self.site)
        self.assertEqual(pages.inventory(self.site), {n: digest(d) for n, d in self.files.items()})
        with self.assertRaises(FileExistsError):
            pages.prepare(self.site)

    def test_wrong_tag_or_nonpublic_prerelease(self):
        for record, change in (
            (self.tag, {"object": {"type": "commit", "sha": "0" * 40}}),
            (self.release, {"draft": True}), (self.release, {"prerelease": False}),
            (self.release, {"tag_name": "other"}), (self.release, {"published_at": None}),
        ):
            with self.subTest(change=change), patch.dict(record, change), self.assertRaises(ValueError):
                pages.prepare(self.site)
        self.assertFalse(self.site.exists())

    def test_missing_source_or_changed_download(self):
        self.release["assets"].pop(0)
        with self.assertRaisesRegex(ValueError, "Missing asset"):
            pages.prepare(self.site)
        for name in self.data:
            with self.subTest(name=name), patch.dict(self.data, {name: b"changed"}):
                with self.assertRaisesRegex(ValueError, "Digest mismatch"):
                    pages.stage(self.data.__getitem__, self.site)
        self.assertFalse(self.site.exists())

    def test_reject_extra_or_link_even_with_matching_archive_digest(self):
        for change in ({"extra": "evidence.json"}, {"link": "index.html"}):
            self.seal(**change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                pages.prepare(self.site)
        self.assertFalse(self.site.exists())

    def test_reject_substitution_even_if_all_17_files_match_the_manifest(self):
        self.files["model-source.zip"] = self.files.pop("mesh.onnx")
        self.seal()
        with self.assertRaisesRegex(ValueError, "inventory"):
            pages.prepare(self.site)
        self.assertFalse(self.site.exists())

    def test_refuse_changed_pages_settings(self):
        for change in ({"cname": "other.example"}, {"https_enforced": False},
                       {"build_type": "legacy"}, {"https_certificate": {"state": "new"}}):
            with self.subTest(change=change), patch.dict(self.host, change), self.assertRaises(ValueError):
                pages.prepare(self.site)
        self.assertFalse(self.site.exists())
