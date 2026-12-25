from contextlib import redirect_stdout
import hashlib
import io
import json
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import records


class SourceRecords(unittest.TestCase):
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
            matches = json.loads(records.member_sources(members, paths))
        self.assertEqual(len(matches[members[0]]), 2)
        self.assertEqual(matches[members[1]], ["s/example.cc"])
        self.assertEqual(matches[members[2]], [])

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
