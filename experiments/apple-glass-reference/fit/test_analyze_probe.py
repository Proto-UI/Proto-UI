"""Synthetic fixture tests for analyze_probe.py (run with python3 -m unittest)."""

import json
import os
import tempfile
import unittest

import numpy as np
from PIL import Image

from analyze_probe import (
    analyze,
    analyze_glow,
    analyze_magnetic,
    analyze_translucency,
    classify_translucency,
    compute_pull_metrics,
    load_boxes,
    pixel_box,
)


def _write_boxes(directory, stem, entries):
    path = os.path.join(directory, stem + ".jsonl")
    with open(path, "w", encoding="utf-8") as fh:
        for item in entries:
            fh.write(json.dumps(item) + "\n")
    return path


def _pattern(size):
    w, h = size
    yy, xx = np.mgrid[0:h, 0:w]
    arr = np.zeros((h, w, 3), dtype=np.uint8)
    block = ((xx // 12) + (yy // 12)) % 2
    stripe = (xx // 5) % 3
    arr[..., 0] = np.where(block == 0, 235, 20) + stripe * 5
    arr[..., 1] = np.where(stripe == 0, 220, 40)
    arr[..., 2] = np.where(block == 1, 230, 50)
    return np.clip(arr, 0, 255).astype(np.uint8)


class TranslucencyTests(unittest.TestCase):
    def test_opaque_and_refractive_controls(self):
        with tempfile.TemporaryDirectory() as tmp:
            size = (200, 120)
            pat = _pattern(size)
            plain = np.full((size[1], size[0], 3), 128, dtype=np.uint8)
            ref = pat.copy()
            # btn-opaque is painted solid grey in the refraction capture: backdrop is completely blocked.
            ref[20:60, 110:170] = 128
            Image.fromarray(plain).save(os.path.join(tmp, "probe-buttons-all-light-plain-rest.png"))
            Image.fromarray(ref).save(os.path.join(tmp, "probe-buttons-all-light-refraction-rest.png"))
            boxes = [
                {"id": "btn-glass", "frame": [20, 20, 60, 40], "scale": 1},
                {"id": "btn-opaque", "frame": [110, 20, 60, 40], "scale": 1},
            ]
            for stem in ["probe-buttons-all-light-refraction", "probe-buttons-all-light-plain"]:
                _write_boxes(tmp, stem, boxes)

            rows = {r["id"]: r for r in analyze_translucency(tmp)}
            self.assertEqual(rows["btn-opaque"]["class"], "opaque")
            self.assertLess(rows["btn-opaque"]["interior_mean_diff"], 2.0)
            self.assertNotEqual(rows["btn-glass"]["class"], "opaque")
            self.assertGreater(rows["btn-glass"]["interior_mean_diff"], 20.0)
            self.assertEqual(
                classify_translucency(1.0, 2.0), "opaque"
            )
            self.assertEqual(classify_translucency(12.0, 30.0), "refractive-glass")
            self.assertEqual(classify_translucency(4.0, 9.0), "translucent")

    def test_scale_three_boxes_map_to_pixel_rects(self):
        with tempfile.TemporaryDirectory() as tmp:
            _write_boxes(
                tmp,
                "p-light-refraction",
                [{"id": "glass", "frame": [10, 10, 40, 20], "scale": 3}],
            )
            boxes = load_boxes(tmp, "p", "light", "refraction", image_size=(300, 240))
            self.assertEqual(len(boxes), 1)
            self.assertEqual(pixel_box(boxes[0], (300, 240)), (30, 30, 150, 90))


class GlowTests(unittest.TestCase):
    def test_glow_metrics_and_heatmaps(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, "out")
            size = (240, 180)
            rest = np.full((size[1], size[0], 3), 120, dtype=np.uint8)
            glow = rest.copy()
            # Rim brightened by +40, interior brightened by +12 on btn-glass at (30, 30, 90, 40).
            glow[30:70, 30:120] += 40
            glow[36:64, 36:114] = rest[36:64, 36:114] + 12
            stem = "probe-buttons-all-light-refraction"
            Image.fromarray(rest).save(os.path.join(tmp, stem + "-rest.png"))
            Image.fromarray(glow).save(os.path.join(tmp, stem + "-hover-btn-glass.png"))
            Image.fromarray(rest).save(os.path.join(tmp, stem + "-hover-btn-plain.png"))
            _write_boxes(
                tmp,
                stem,
                [
                    {"id": "btn-glass", "frame": [30, 30, 90, 40], "scale": 1},
                    {"id": "btn-plain", "frame": [140, 30, 70, 40], "scale": 1},
                ],
            )
            rows = {r["control"]: r for r in analyze_glow(tmp, out)}
            self.assertTrue(rows["btn-glass"]["glow"])
            self.assertGreater(rows["btn-glass"]["dL_interior"], 8.0)
            self.assertGreater(rows["btn-glass"]["dL_rim"], 30.0)
            self.assertFalse(rows["btn-plain"]["glow"])
            self.assertAlmostEqual(rows["btn-plain"]["dL_interior"], 0.0, places=3)
            heat_path = os.path.join(out, rows["btn-glass"]["heatmap"])
            self.assertTrue(os.path.isfile(heat_path))
            with Image.open(heat_path) as im:
                # Three panels of 90 px width plus two 4 px white separators.
                self.assertEqual(im.size, (90 * 3 + 8, 40))


class MagneticTests(unittest.TestCase):
    def _make_log(self, path, layer_values, gesture_boxes):
        """Writes a layer log with 60 Hz samples and scripted touch gestures.

        layer_values: dict lid -> function(t_ms) -> (midX, midY, w, h, a, tx)
        gesture_boxes: list of (start_ms, end_ms, start_xy, end_xy) touch intervals.
        """
        lines = ["0.0\tstart\t-page probe-buttons-all -parts LAYERS -scheme light -backdrop refraction"]
        for lid in layer_values:
            lines.append("0.0\tlayer %s\tCALayer of MockView" % lid)
        step = 1000.0 / 60.0
        t = 0.0
        touch_lines = []
        for start, end, s_xy, e_xy in gesture_boxes:
            touch_lines.append((start, "touch down", "%g %g" % s_xy))
            # Finger moves during [start+200, start+700].
            for k in range(1, 6):
                frac = k / 5.0
                mx = s_xy[0] + (e_xy[0] - s_xy[0]) * frac
                my = s_xy[1] + (e_xy[1] - s_xy[1]) * frac
                touch_lines.append((start + 200 + k * 100, "touch move", "%g %g" % (mx, my)))
            touch_lines.append((end, "touch up", "%g %g" % e_xy))
        touch_lines.sort(key=lambda x: x[0])
        ti = 0
        while t <= 6000.0:
            while ti < len(touch_lines) and touch_lines[ti][0] <= t:
                tt, kind, val = touch_lines[ti]
                lines.append("%.1f\t%s\t%s" % (tt, kind, val))
                ti += 1
            for lid, fn in layer_values.items():
                mx, my, w, h, a, tx = fn(t)
                lines.append(
                    "%.1f\tat %s\t%.3f %.3f %.3f %.3f %.4f 0 0 %.4f %.3f 1.000" % (t, lid, mx, my, w, h, a, a, tx)
                )
            t += step
        with open(path, "w", encoding="utf-8") as fh:
            fh.write("\n".join(lines) + "\n")

    def test_magnetic_swell_rise_settle_and_static_control(self):
        with tempfile.TemporaryDirectory() as tmp:
            boxes = [
                {"id": "btn-glass", "frame": [100, 100, 120, 44], "scale": 1},
                {"id": "btn-plain", "frame": [100, 200, 120, 44], "scale": 1},
            ]
            _write_boxes(tmp, "probe-buttons-all-light-refraction", boxes)

            def glass_layer(t):
                # Rest at (160, 122) until touch down at 1000 ms; pull toward +80 X finger, swell to a=1.18,
                # return inside finger at ~2800 ms, release at 3000 ms, settle by ~3900 ms.
                if t < 1000 or t >= 3900:
                    shift, scale = 0.0, 1.0
                elif t < 1900:
                    k = (t - 1000) / 900.0
                    shift, scale = 38.0 * k, 1.0 + 0.18 * k
                elif t < 2800:
                    shift, scale = 38.0, 1.18
                else:
                    k = (t - 2800) / 1100.0
                    shift, scale = 38.0 * (1 - k), 1.18 - 0.18 * k
                return (160.0 + shift, 122.0, 120.0 * scale, 44.0 * scale, scale, 0.0)

            def label_layer(t):
                # Small inner label (must lose to the main surface layer by area).
                return (160.0, 122.0, 40.0, 20.0, 1.0, 0.0)

            def plain_layer(t):
                return (160.0, 222.0, 120.0, 44.0, 1.0, 0.0)

            self._make_log(
                os.path.join(tmp, "motion-buttons.log"),
                {"1": glass_layer, "2": label_layer, "3": plain_layer},
                [(1000, 3000, (160, 122), (240, 122)), (4200, 4900, (160, 222), (160, 152))],
            )
            controls = {c["id"]: c for c in analyze_magnetic(tmp)[0]}
            glass = controls["btn-glass"]
            self.assertTrue(glass["magnetic"])
            self.assertTrue(glass["swell"])
            self.assertGreater(glass["max_scale_x"], 1.15)
            self.assertLess(glass["max_scale_x"], 1.21)
            self.assertGreaterEqual(glass["max_abs_dx"], 35.0)
            self.assertGreater(glass["dx"], 35.0)
            self.assertGreater(glass["press_rise_ms"], 300)
            self.assertLess(glass["press_rise_ms"], 1200)
            self.assertIsNotNone(glass["release_settle_ms"])
            self.assertGreater(glass["release_settle_ms"], 100)
            self.assertLess(glass["release_settle_ms"], 1300)

            plain = controls["btn-plain"]
            self.assertGreaterEqual(plain["pulls"], 1)
            self.assertFalse(plain["magnetic"])
            self.assertFalse(plain["swell"])

    def test_standalone_layers_log_and_unmeasured_controls_in_md(self):
        with tempfile.TemporaryDirectory() as tmp:
            boxes = [
                {"id": "row-one", "frame": [40, 40, 200, 40], "scale": 1},
                {"id": "row-untouched", "frame": [40, 120, 200, 40], "scale": 1},
            ]
            _write_boxes(tmp, "probe-fields-dark-refraction", boxes)
            lines = [
                "0.0\tstart\t-page probe-fields -scheme dark -backdrop refraction",
                "0.0\tlayer 5\tCALayer of UIView",
            ]
            for i in range(120):
                t = float(i) * 20.0
                # Touch down at 400 ms on (140, 60), drag up to (140, -20) by 900 ms, up at 1100 ms.
                dy = 0.0 if t < 400 else max(-30.0, -30.0 * (t - 400) / 500.0) if t < 1100 else 0.0
                lines.append("%.1f\tat 5\t140 %.3f 200 40 1 0 0 1 0 %.3f 1" % (t, 60 + dy, -dy))
            lines += ["400.0\ttouch down\t140 60", "900.0\ttouch move\t140 -20", "1100.0\ttouch up\t140 60"]
            path = os.path.join(tmp, "probe-fields-dark-refraction.layers.log")
            with open(path, "w", encoding="utf-8") as fh:
                fh.write("\n".join(lines) + "\n")

            summary = analyze(tmp)
            self.assertTrue(os.path.isfile(os.path.join(tmp, "probe-summary.json")))
            md_path = os.path.join(tmp, "probe-summary.md")
            self.assertTrue(os.path.isfile(md_path))
            with open(md_path, encoding="utf-8") as fh:
                md = fh.read()
            self.assertIn("row-one", md)
            self.assertIn("row-untouched", md)
            self.assertIn("Translucency (refraction vs plain)", md)
            self.assertIn("Magnetic Pull & Swell", md)
            magnetic = {c["id"]: c for c in summary["magnetic"]}
            self.assertTrue(magnetic["row-one"]["magnetic"])
            self.assertNotIn("row-untouched", magnetic)  # listed in MD table with pulls = 0

    def test_returning_pull_uses_peak_finger_excursion(self):
        # Finger presses inside btn-glass, pulls +80 X and returns to start before releasing (-back style).
        # Layer follows by ~30 pt during excursion; using only the final move would measure finger_dist=0.
        with tempfile.TemporaryDirectory() as tmp:
            _write_boxes(
                tmp,
                "probe-buttons-all-light-refraction",
                [{"id": "btn-glass", "frame": [100, 100, 120, 44], "scale": 1}],
            )
            lines = [
                "0.0\tstart\t-page probe-buttons-all -scheme light -backdrop refraction",
                "0.0\tlayer 1\tCALayer of MockView",
            ]
            # Change-only records: rest before 400 ms, displaced between 800 and 1900 ms, rest after 2500 ms.
            for t, dx in [(50.0, 0.0), (800.0, 30.0), (1900.0, 30.0), (2500.0, 0.0)]:
                lines.append("%.1f\tat 1\t%.3f 122 120 44 1 0 0 1 %.3f 0 1" % (t, 160 + dx, dx))
            lines += [
                "400.0\ttouch down\t160 122",
                "700.0\ttouch move\t200 122",
                "1000.0\ttouch move\t240 122",
                "1300.0\ttouch move\t200 122",
                "1800.0\ttouch move\t160 122",
                "2300.0\ttouch up\t160 122",
            ]
            with open(os.path.join(tmp, "motion-returning.log"), "w", encoding="utf-8") as fh:
                fh.write("\n".join(lines) + "\n")
            events = analyze_magnetic(tmp)[1]
            self.assertEqual(len(events), 1)
            self.assertEqual(events[0]["id"], "btn-glass")
            self.assertGreaterEqual(events[0]["finger_dist"], 75.0)
            self.assertGreaterEqual(events[0]["max_abs_dx"], 29.0)
            self.assertTrue(events[0]["magnetic"])

    def test_change_only_logs_keep_sparse_and_unchanged_controls(self):
        # Pure function: unchanged control with one sample before the window still yields metrics.
        rest = (160.0, 122.0, 120.0, 44.0, 1.0, 1.0, 0.0, 0.0)
        metrics = compute_pull_metrics([(50.0, [160, 122, 120, 44, 1, 0, 0, 1, 0, 0, 1])], 1000.0, 2000.0, rest)
        self.assertIsNotNone(metrics)
        self.assertEqual(metrics["max_abs_dx"], 0.0)
        self.assertEqual(metrics["max_scale_x"], 1.0)
        self.assertIsNotNone(metrics["release_settle_ms"])

        # End-to-end: sparse press/release jump (3 change samples total) + untouched layer both reported.
        with tempfile.TemporaryDirectory() as tmp:
            _write_boxes(
                tmp,
                "probe-buttons-all-light-refraction",
                [
                    {"id": "btn-swell", "frame": [100, 100, 120, 44], "scale": 1},
                    {"id": "btn-still", "frame": [100, 200, 120, 44], "scale": 1},
                ],
            )
            lines = [
                "0.0\tstart\t-page probe-buttons-all -scheme light -backdrop refraction",
                "0.0\tlayer 1\tCALayer of MockView",
                "0.0\tlayer 2\tCALayer of MockView",
                "50.0\tat 1\t160 122 120 44 1 0 0 1 0 0 1",
                "50.0\tat 2\t160 222 120 44 1 0 0 1 0 0 1",
                # Press at 1000 ms: instant scale+shift change at 1060 ms, revert at 1400 ms.
                "1060.0\tat 1\t184 122 138 50.6 1.15 0 0 1.15 0 0 1",
                "1400.0\tat 1\t160 122 120 44 1 0 0 1 0 0 1",
                "1000.0\ttouch down\t160 122",
                "1600.0\ttouch move\t240 122",
                "2000.0\ttouch up\t240 122",
                "3000.0\ttouch down\t160 222",
                "3600.0\ttouch move\t230 222",
                "3800.0\ttouch up\t230 222",
            ]
            with open(os.path.join(tmp, "motion-sparse.log"), "w", encoding="utf-8") as fh:
                fh.write("\n".join(lines) + "\n")
            events = analyze_magnetic(tmp)[1]
            by_id = {e["id"]: e for e in events}
            self.assertIn("btn-swell", by_id)
            self.assertIn("btn-still", by_id)
            self.assertAlmostEqual(by_id["btn-swell"]["max_scale_x"], 1.15, places=3)
            self.assertGreater(by_id["btn-swell"]["max_abs_dx"], 20.0)
            self.assertFalse(by_id["btn-still"]["magnetic"])
            self.assertFalse(by_id["btn-still"]["swell"])
            self.assertEqual(by_id["btn-still"]["pulls"] if "pulls" in by_id["btn-still"] else 1, 1)

    def test_context_box_metadata_matched_for_overlay_session(self):
        with tempfile.TemporaryDirectory() as tmp:
            # Standard page jsonl has underlying controls; boxes-*.jsonl adds open context menu rows.
            _write_boxes(
                tmp,
                "probe-overlays-all-light-refraction",
                [{"id": "list-row-1", "frame": [20, 40, 350, 44], "scale": 1}],
            )
            _write_boxes(
                tmp,
                "boxes-probe-overlays-all-light-refraction",
                [{"id": "context-copy", "frame": [90, 150, 180, 42], "scale": 1}],
            )
            lines = [
                "0.0\tstart\t-page probe-overlays-all -scheme light -backdrop refraction",
                "0.0\tlayer 7\tCALayer of ContextMenu",
                "50.0\tat 7\t180 171 180 42 1 0 0 1 0 0 1",
                "900.0\tat 7\t205 171 188 44 1.04 0 0 1.04 0 0 1",
                "1900.0\tat 7\t180 171 180 42 1 0 0 1 0 0 1",
                "400.0\ttouch down\t170 170",
                "1000.0\ttouch move\t250 170",
                "1600.0\ttouch move\t190 170",
                "2100.0\ttouch up\t170 170",
            ]
            with open(os.path.join(tmp, "motion-probe-overlays.log"), "w", encoding="utf-8") as fh:
                fh.write("\n".join(lines) + "\n")
            events = analyze_magnetic(tmp)[1]
            self.assertEqual(len(events), 1)
            self.assertEqual(events[0]["id"], "context-copy")

    def test_window_capped_before_next_gesture_down(self):
        # Gesture 1 is unchanged; a 1.1x scale jump occurs right at gesture 2's press (up1 + 1200 ms).
        with tempfile.TemporaryDirectory() as tmp:
            _write_boxes(
                tmp,
                "probe-buttons-all-light-refraction",
                [{"id": "btn-glass", "frame": [100, 100, 120, 44], "scale": 1}],
            )
            lines = [
                "0.0\tstart\t-page probe-buttons-all -scheme light -backdrop refraction",
                "0.0\tlayer 1\tCALayer of MockView",
                "50.0\tat 1\t160 122 120 44 1 0 0 1 0 0 1",
                # Next press at 3200 ms: scale jumps to 1.1 immediately.
                "3200.0\tat 1\t160 122 132 48.4 1.1 0 0 1.1 0 0 1",
                # Gesture 1: down 1000, up 2000 (window previously ran to 3500 ms).
                "1000.0\ttouch down\t160 122",
                "1400.0\ttouch move\t240 122",
                "2000.0\ttouch up\t240 122",
                # Gesture 2: down 3200, up 4400.
                "3200.0\ttouch down\t160 122",
                "3700.0\ttouch move\t240 122",
                "4400.0\ttouch up\t240 122",
            ]
            with open(os.path.join(tmp, "motion-next-down.log"), "w", encoding="utf-8") as fh:
                fh.write("\n".join(lines) + "\n")
            events = analyze_magnetic(tmp)[1]
            self.assertEqual(len(events), 2)
            self.assertEqual(events[0]["max_scale_x"], 1.0)
            self.assertFalse(events[0]["swell"])
            self.assertAlmostEqual(events[1]["max_scale_x"], 1.1, places=3)
            self.assertTrue(events[1]["swell"])

    def test_macos_overlay_marker_selects_overlay_boxes(self):
        with tempfile.TemporaryDirectory() as tmp:
            # Underlying page jsonl has open-alert trigger; overlay jsonl has alert-cancel row.
            _write_boxes(
                tmp,
                "overlays-light-refraction",
                [{"id": "open-alert", "frame": [100, 80, 120, 32], "scale": 1}],
            )
            _write_boxes(
                tmp,
                "overlays-alert-light-refraction",
                [{"id": "alert-cancel", "frame": [300, 380, 110, 30], "scale": 1}],
            )
            lines = [
                "0.0\tstart\t-out /tmp -page overlays -scheme light -backdrop refraction",
                "0.0\tlayer 9\tCALayer of AlertView",
                "50.0\tat 9\t355 395 110 30 1 0 0 1 0 0 1",
                "800.0\tat 9\t370 395 116 32 1.05 0 0 1.05 0 0 1",
                "1900.0\tat 9\t355 395 110 30 1 0 0 1 0 0 1",
                "500.0\toverlay\toverlays-alert-light-refraction",
                "600.0\ttouch down\t355 395",
                "1000.0\ttouch move\t420 395",
                "1700.0\ttouch up\t420 395",
            ]
            with open(os.path.join(tmp, "overlays-light-refraction.layers.log"), "w", encoding="utf-8") as fh:
                fh.write("\n".join(lines) + "\n")
            events = analyze_magnetic(tmp)[1]
            self.assertEqual(len(events), 1)
            self.assertEqual(events[0]["id"], "alert-cancel")
            self.assertTrue(events[0]["magnetic"])


if __name__ == "__main__":
    unittest.main()
