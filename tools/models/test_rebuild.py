import unittest
from unittest.mock import patch

import rebuild


HEADER = "reference\textracted\tsymbol\n"
ORT = "api.cc.o\tlibonnxruntime_session.a(session.cc.o)\tOrtGetApiBase\n"
RE2 = "libonnxruntime_session.a(session.cc.o)\t_deps/re2-build/libre2.a(rune.cc.o)\tchartorune\n"


class RuntimeEvidence(unittest.TestCase):
    def test_aggregate_and_one_sided_extraction_are_not_an_inventory(self):
        aggregate = "api.cc.o\tort-wasm-simd-threaded.wasm.lto.o\tfunc\n"
        for records in ("", aggregate, ORT, RE2):
            with self.subTest(records=records), self.assertRaises(ValueError):
                rebuild.extracted_members(HEADER + records)

    def test_counts_extracted_members_not_references_or_duplicate_symbols(self):
        rows = ORT + RE2 + RE2.replace("chartorune", "runetochar")
        self.assertEqual(rebuild.extracted_members(HEADER + rows), {
            "libonnxruntime_session.a(session.cc.o)", "_deps/re2-build/libre2.a(rune.cc.o)"
        })

    def test_compile_only_with_matching_sdk_cache_path_and_versions(self):
        sdk = rebuild.NODE_BIN
        cache = f"NODE_EXECUTABLE:FILEPATH={sdk}/node\nNPM_CLI:FILEPATH={sdk}/npm"
        for selected, shadowed, versions, allowed in [
            (cache.replace(str(sdk), "/usr/bin"), False, [], False),
            (cache, True, [], False),
            (cache, False, ["v22.16.0", "9.0.0"], False),
            (cache, False, ["v22.16.0", "10.9.2"], True),
        ]:
            def which(tool, path):
                first = "/usr/bin" if shadowed else path.split(":")[0]
                return f"{first}/{tool}"

            with (
                self.subTest(cache=selected, shadowed=shadowed, versions=versions),
                patch.object(rebuild.Path, "mkdir"),
                patch.object(rebuild.Path, "read_text", return_value=selected),
                patch.object(rebuild.shutil, "which", side_effect=which),
                patch.object(rebuild.subprocess, "check_output", side_effect=versions),
                patch.object(rebuild, "check_loader") as probe,
                patch.object(rebuild.subprocess, "run") as run,
            ):
                if allowed:
                    rebuild.compile_runtime()
                else:
                    with self.assertRaises(ValueError):
                        rebuild.compile_runtime()
                self.assertEqual(probe.called, allowed)
                self.assertEqual(any("--build" in call.args[0] for call in run.call_args_list), allowed)
