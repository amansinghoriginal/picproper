from contextlib import redirect_stdout
import hashlib
import io
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import records


class SourceRecords(unittest.TestCase):
    def test_specification_requires_its_headers_without_compiler_depfiles(self):
        em = records.SDK / "upstream/emscripten"
        spec = b'[// optional API\n{"file":"emscripten/val.h"}]'
        name = "src/struct_info_cxx.json"
        header = em / "system/include/emscripten/val.h"
        with (
            patch.object(records, "LOADER_INPUTS", {name: hashlib.sha256(spec).hexdigest()}),
            patch.object(records.Path, "read_bytes", return_value=spec),
            patch.object(records.Path, "is_file", lambda path: path == header),
        ):
            self.assertEqual(records.loader_files(em), {em / name, header})
            with patch.object(records.Path, "is_file", return_value=False), self.assertRaises(ValueError):
                records.loader_files(em)

    def test_rewritten_manifest_cannot_hide_missing_or_wrong_abi(self):
        prefix = "native/s/cmake/external/emsdk/upstream/emscripten/src/"
        spec = "struct_info_internal.json"
        table = "struct_info_generated.json"
        valid = [(prefix + spec, b"spec"), (prefix + table, b"wasm32")]
        pins = {key.removeprefix(prefix): hashlib.sha256(data).hexdigest() for key, data in valid}
        with (
            patch.object(records, "LOADER_INPUTS", {"src/" + key: val for key, val in pins.items()}),
            patch.object(records, "SDK_HEADERS", {}),
        ):
            records.verify_sdk({prefix + key: digest for key, digest in pins.items()})
            for entries in [valid[:1], valid[1:], [valid[0], (prefix + table, b"wasm64")]]:
                kit = io.BytesIO()
                records.package(kit, entries)
                manifest = records.verify_contents(kit)
                with self.assertRaisesRegex(ValueError, "SDK input"):
                    records.verify_sdk(manifest)

    def test_sdk_only_headers_do_not_depend_on_abi_or_compiler_discovery(self):
        root = records.SDK / "upstream/emscripten"
        prefix = "native/" + root.relative_to(records.WORK).as_posix() + "/"
        manifest = {prefix + key: digest for key, digest in records.LOADER_INPUTS.items()}
        manifest.update({prefix + key: digest for key, digest in records.SDK_HEADERS.items()})
        records.verify_sdk(manifest)
        for name in ("emscripten/heap.h", "emscripten/proxying.h", "emscripten/stack.h",
                     "wasi/api.h", "wasi/wasi-helpers.h"):
            with self.subTest(header=name):
                entries = manifest.copy()
                entries.pop(prefix + "system/include/" + name)
                with self.assertRaisesRegex(ValueError, name):
                    records.verify_sdk(entries)
        with patch.object(records.Path, "read_bytes", return_value=b"wrong header"):
            with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                records.sdk_headers(root)

    def test_source_candidates_keep_sdk_collisions_and_unmatched_members_visible(self):
        system = records.SDK / "upstream/emscripten/system/lib"
        paths = {
            system / "pthread/emscripten_tls_init.c",
            system / "libc/_exit.c",
            system / "libc/_Exit.c",
            records.SOURCE / "example.cc",
        }
        members = ["libc-mt.a(_exit__1.o)", "libonnx.a(example.cc.o)", "libre2.a(unknown.cc.o)"]
        with redirect_stdout(io.StringIO()):
            matches = records.member_sources(members, paths)
        self.assertEqual(len(matches[members[0]]), 2)
        self.assertEqual(matches[members[1]], ["s/example.cc"])
        self.assertEqual(matches[members[2]], [])
        names = {"native/" + path for group in matches.values() for path in group}
        with self.assertRaisesRegex(ValueError, "Unmatched"):
            records.candidate_coverage(matches, names)
        del matches[members[2]]
        self.assertIn(members[0], records.candidate_coverage(matches, names))
        names.remove("native/" + matches[members[0]][0])
        with self.assertRaisesRegex(ValueError, "Missing candidate"):
            records.candidate_coverage(matches, names)

    def test_collision_notices_keep_both_origins_and_the_complete_comment(self):
        aliases = {"libc-mt.a(acos.o)": ["sdk/libc/musl/acos.c", "sdk/llvm-libc/acos.cpp"]}
        with self.assertRaisesRegex(ValueError, "collision inventory"):
            records.verify_collisions(aliases)
        notice = b"/* Copyright Example\nRetain this entire notice. */"
        with (
            patch.object(records, "verify_collisions"),
            patch.object(records.Path, "read_bytes", return_value=notice + b"\nvoid example();"),
        ):
            text = records.collision_notices(aliases)
        self.assertIn(notice, text)
        self.assertNotIn(b"void example", text)
        self.assertIn(b"notices/musl.txt", text)
        self.assertIn(b"notices/supplement.txt (LLVM libc)", text)

    def test_only_emit_matching_lists_and_reject_missing_chunks(self):
        rows = [f"libexample.a(unit{i}.o)" for i in range(42)]
        digest = hashlib.sha256("\n".join(rows).encode()).hexdigest()
        output = io.StringIO()
        with patch.object(records, "PINS", {"members": digest}), redirect_stdout(output):
            with self.assertRaises(ValueError):
                records.emit({"members": rows + ["/unexpected"]})
            self.assertEqual(output.getvalue(), "")
            records.emit({"members": rows})
            log = ["job\tstep\t" + line for line in output.getvalue().splitlines()]
            self.assertEqual(records.read_log(log), {"members": rows})
            with self.assertRaises(ValueError):
                records.read_log(log[:-2])

    def test_archive_detects_replaced_source_and_extra_file(self):
        kit = io.BytesIO()
        records.package(kit, [("original.h", b"source")])
        records.verify_contents(kit)
        with ZipFile(kit) as archive:
            manifest = archive.read("SHA256.json")
        for replace in (True, False):
            changed = io.BytesIO()
            with ZipFile(changed, "w") as archive:
                archive.writestr("SHA256.json", manifest)
                archive.writestr("original.h", b"changed" if replace else b"source")
                if not replace:
                    archive.writestr("extra", b"extra")
            with self.assertRaises(ValueError):
                records.verify_contents(changed)
