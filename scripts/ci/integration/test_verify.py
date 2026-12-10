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
