import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import verify


class LocalMergeTests(unittest.TestCase):
    def test_candidate_binds_both_parents_and_current_main(self):
        pr = {
            "state": "open",
            "base": {"ref": "main", "sha": "stale-pr-metadata"},
            "head": {"sha": "feature"},
            "merge_commit_sha": "merge",
        }
        commit = {
            "parents": [{"sha": "base"}, {"sha": "feature"}],
            "tree": {"sha": "tree"},
        }
        for main in ["base", "moved"]:
            with patch(
                "verify.api", side_effect=[pr, commit, {"object": {"sha": main}}]
            ):
                if main == "base":
                    self.assertEqual(
                        verify.candidate(1), ("base", "feature", "merge", "tree")
                    )
                else:
                    with self.assertRaises(ValueError):
                        verify.candidate(1)
        commit["parents"].reverse()
        with (
            patch("verify.api", side_effect=[pr, commit, {"object": {"sha": "base"}}]),
            self.assertRaises(ValueError),
        ):
            verify.candidate(1)

    def test_missing_worker_empty_output_and_cancel_fail(self):
        for workers, command in [
            ([], []),
            (["test"], ["true"]),
            (["test"], ["bash", "-c", "kill -TERM $$"]),
        ]:
            with (
                tempfile.TemporaryDirectory() as directory,
                patch("verify.adapter", return_value=command),
            ):
                receipt = Path(directory) / "candidate"
                with self.assertRaises(SystemExit):
                    verify.verify(
                        ("b", "h", "s", "t"), workers, None, receipt, ["format"]
                    )
                data = json.loads((receipt / "receipt.json").read_text())
                self.assertTrue(
                    "format" in data["pending"] or data["lanes"]["format"]["exit"] != 0
                )

    def test_gate_receives_receipts_in_isolation(self):
        with (
            tempfile.TemporaryDirectory() as directory,
            patch.dict(verify.RUNTIME_SLOTS, {"test-plan": "plan"}, clear=True),
        ):
            path = Path(directory) / "test-plan.log"
            for data in ("", "!", "YQ=="):
                path.write_text("runtime-receipt=" + data + "\nlane-complete-123\n")
                if data == "YQ==":
                    script = verify.gate_script(path.parent, "123", "base", "merge")
                    self.assertIn("runtime-ci-123-plan-attempt-1", script)
                    self.assertIn("runtime-ci.mjs gate", script)
                    self.assertIn("\nYQ==\n", script)
                else:
                    with self.assertRaises(ValueError):
                        verify.gate_script(path.parent, "123", "base", "merge")

    def test_missing_runtime_receipt_persists_failure(self):
        # Simulate an executor which exits successfully after emitting just the marker.
        worker = ["sed", "-n", r"s/^printf .* \(lane-complete-[a-f0-9]*\)$/\1/p"]
        with (
            tempfile.TemporaryDirectory() as directory,
            patch("verify.adapter", return_value=worker),
            patch.dict(verify.RUNTIME_SLOTS, {"test-plan": "plan"}, clear=True),
        ):
            path = Path(directory) / "candidate"
            with self.assertRaises(SystemExit):
                verify.verify(
                    ("base", "head", "sha", "tree"), ["mock"], None, path, ["test-plan"]
                )
            results = json.loads((path / "receipt.json").read_text())["lanes"]
            self.assertEqual(results["test-plan"]["exit"], 0)
            self.assertEqual(results["runtime-gate"]["exit"], 1)

    def test_diagnostics_and_duplicate_devices(self):
        for args in [
            ["--lane", "preview", "--merge"],
            ["--lane", "preview", "--linux", "crater one other"],
            ["--lane", "preview", "--linux", "macos bash"],
        ]:
            with (
                patch(
                    "sys.argv", ["verify", "1", "--linux", "crater one image", *args]
                ),
                self.assertRaises(SystemExit) as error,
            ):
                verify.main()
            self.assertEqual(error.exception.code, 2)
