import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import alpha
import alpha_sources
import records


class AlphaModels(unittest.TestCase):
    def test_sdk_wrappers_keep_directly_included_musl_implementations(self):
        libc = "system/lib/libc/"
        wrappers = {libc + f"emscripten_{op}.c": f'#include "musl/src/string/{op}.c"'.encode()
                    for op in ("memmove", "memset")}
        implementations = {libc + f"musl/src/string/{op}.c": op.encode() for op in ("memmove", "memset")}
        sdk = {**wrappers, **implementations, libc + "unlinked.c": b"unrelated"}
        selected = {alpha_sources.EM + name for name in wrappers}
        output = dict(alpha_sources.retained_sdk(sdk, selected))
        self.assertEqual(output, {"native/" + alpha_sources.EM + p: data
                                  for p, data in (wrappers | implementations).items()})

    def test_sdk_file_credits_preserve_loader_startup_and_callback_headers(self):
        sources = {
            "src/lib/libpthread.js": b"Copyright 2015 The Emscripten Authors",
            "system/lib/pthread/emscripten_tls_init.c": b"Copyright 2019 The Emscripten Authors.  All rights reserved.",
            "system/lib/html5/callback.c": b"Copyright 2023 The Emscripten Authors.  All rights reserved.",
        }
        credits = alpha.sdk_credits({p: b"/*\n * " + s + b"\n */\ncode" for p, s in sources.items()})
        for path, text in sources.items():
            self.assertIn(path.encode() + b": " + text, credits)
        self.assertNotIn(b"code", credits)

    def test_worker_must_match_independent_bundle_and_three_assets_must_match_pins(self):
        files = {"landmarks.js": b"real worker", "mesh.onnx": b"mesh",
                 "blazeface.onnx": b"detector", "ort-wasm-simd-threaded.wasm": b"runtime"}
        pins = {k: alpha.sha(v) for k, v in files.items() if k != "landmarks.js"}
        pins["ort.wasm.bundle.min.mjs"] = alpha.sha(b"input only")
        with (
            patch.dict(alpha.ASSETS, candidate=pins),
            patch.object(Path, "read_bytes", lambda p: files[p.name]),
            patch.object(Path, "is_file", lambda p: p.name in files),
        ):
            self.assertEqual(set(alpha.verify_assets(Path("."), b"real worker")), set(files))
            with self.assertRaisesRegex(ValueError, "landmarks.js"):
                alpha.verify_assets(Path("."), b"different worker")
            files["mesh.onnx"] += b"wrong"
            with self.assertRaisesRegex(ValueError, "mesh.onnx"):
                alpha.verify_assets(Path("."), b"real worker")
            del files["mesh.onnx"]
            with self.assertRaisesRegex(ValueError, "Missing"):
                alpha.verify_assets(Path("."), b"real worker")

    def test_complete_escaped_notices_required_in_template_and_about(self):
        block = b"\nModel <license> & credits"
        notice = ("<details><summary>Third-party notices</summary>"
                  "<pre>React\nModel &lt;license&gt; &amp; credits</pre></details>")
        pages = {"index.html": f'<html><body><template id="notices">{notice}</template></body></html>',
                 "about.html": f"<html><body><main>{notice}</main></body></html>"}
        with (
            patch.object(Path, "read_bytes", return_value=b"React" + block),
            patch.object(Path, "read_text", lambda p: pages[p.name]),
        ):
            alpha.verify_notices(Path("."), block)
            for page in pages:
                for broken in (notice.replace("credits", ""), f"<!--{notice}-->", f"<div hidden>{notice}</div>"):
                    with (self.subTest(page=page, replacement=broken),
                          patch.dict(pages, {page: pages[page].replace(notice, broken)}),
                          self.assertRaises(ValueError)):
                        alpha.verify_notices(Path("."), block)
            with patch.dict(pages, {"index.html": notice}), self.assertRaises(ValueError):
                alpha.verify_notices(Path("."), block)
            duplicate = pages["index.html"].replace("<body>", '<body><template id="notices"></template>')
            with patch.dict(pages, {"index.html": duplicate}), self.assertRaises(ValueError):
                alpha.verify_notices(Path("."), block)
            with self.assertRaises(ValueError):
                alpha.verify_notices(Path("."), block + b"\nmissing attribution")

    def test_rewritten_source_inventory_cannot_omit_files_or_add_private_entries(self):
        def package(files):
            out = io.BytesIO()
            records.package(out, files)
            return out.getvalue()

        files = [("inventory/member-sources.json", b"{}"), ("native/source.h", b"source"),
                 ("notices.txt", b"credits")]
        original = package(files)
        manifest = records.verify_contents(io.BytesIO(original))
        pin = alpha.sha(json.dumps(manifest, sort_keys=True).encode())
        with (
            patch.object(alpha_sources, "TOOLS", ()),
            patch.object(alpha_sources, "MANIFEST_SHA256", pin),
            patch.object(records, "verify_sdk"),
            patch.object(records, "verify_collisions"),
        ):
            alpha_sources.verified(original, b"credits")
            for bad in (package(files[:1] + files[2:]), package(files + [("private", b"extra")]),
                        original + b"extra metadata"):
                with self.assertRaises(ValueError):
                    alpha_sources.verified(bad, b"credits")
            with self.assertRaisesRegex(ValueError, "source notices"):
                alpha_sources.verified(original, b"changed credits")

    def test_no_source_under_the_served_tree(self):
        with self.assertRaisesRegex(ValueError, "outside"):
            alpha.artifact(Path("site"), Path("site/source.zip"), True)
