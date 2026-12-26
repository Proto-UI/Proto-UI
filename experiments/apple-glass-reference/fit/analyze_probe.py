#!/usr/bin/env python3
"""Quantitative analysis of the Apple full-spectrum probe suite (iOS, iPadOS and macOS).

Reads a directory of probe artifacts:
  - rest PNGs named `<page>-<scheme>-<backdrop>-rest.png` (`backdrop` = plain or refraction)
  - glow/press PNGs named `<page>-<scheme>-<backdrop>-<kind>-<control>.png`
    (`kind` = hover, glide, hold, pressed or dragged)
  - bounding-box JSONL (`<page>-<scheme>-<backdrop>.jsonl`, `<page>-<scheme>.jsonl`, or a rest `.jsonl`):
    one JSON object per line with `id` (or `label`/`text`), `frame` in screen points from top-left
    `[x, y, width, height]`, optional `scale` (pixels per point, default 1) or explicit `pixel_frame`.
  - layer logs named `motion-*.log` or `*.layers.log` with tab-separated lines:
    `<ms>\tlayer <n>\t<Class> of <Owner>`, `<ms>\tat <n>\t<midX midY w h a b c d tx ty opacity>`,
    `<ms>\ttouch down|move|up <x> <y>` and `<ms>\tstart\t<launch args>` separating app sessions.

Writes `probe-summary.json` and `probe-summary.md` (into `--out` or the input directory) and side-by-side
amplified diff heatmap PNGs under `heatmaps/`.

Classification rules:
  - translucent vs opaque: `opaque` when overall mean RGB abs diff < 2.0 and p95 max-channel diff < 5.0;
    `refractive-glass` when mean diff >= 6.0 and p95 >= 18.0; otherwise `translucent`.
  - magnetic pull: finger travelled >= 25 pt while the layer centre shifted by >= 3 pt (`abs_dx` / `abs_dy`).
    `swell` when peak affine scaleX or width ratio >= 1.03 relative to pre-press baseline.
"""

import json
import math
import os
import re
import statistics
import sys

import numpy as np
from PIL import Image

RGB_WEIGHTS = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)

REST_RE = re.compile(r"^(?P<page>.+)-(?P<scheme>light|dark)-(?P<backdrop>plain|refraction)-rest\.png$")
GLOW_RE = re.compile(
    r"^(?P<base>.+-(?:light|dark)-(?:plain|refraction))-(?P<kind>hover|glide|hold|pressed|dragged)-(?P<control>.+)\.png$"
)
BASE_META_RE = re.compile(r"^(?P<page>.+)-(?P<scheme>light|dark)-(?P<backdrop>plain|refraction)$")


def safe_id(value):
    return re.sub(r"[^A-Za-z0-9_.-]+", "_", str(value)).strip("_") or "control"


def _read_jsonl(path):
    rows = []
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    obj = json.loads(line)
                except ValueError:
                    continue
                if isinstance(obj, dict):
                    rows.append(obj)
    except OSError:
        pass
    return rows


def _candidate_jsonls(directory, page, scheme, backdrop=None):
    names = []
    if backdrop:
        names.extend(
            [
                "%s-%s-%s.jsonl" % (page, scheme, backdrop),
            ]
        )
    names.extend(["%s-%s.jsonl" % (page, scheme)])
    if backdrop:
        names.append("%s-%s-%s-rest.jsonl" % (page, scheme, backdrop))
    out = []
    for name in names:
        p = os.path.join(directory, name)
        if os.path.isfile(p) and p not in out:
            out.append(p)
    try:
        for name in sorted(os.listdir(directory)):
            if not name.endswith(".jsonl") or not name.startswith("%s-%s" % (page, scheme)):
                continue
            p = os.path.join(directory, name)
            if p not in out:
                out.append(p)
    except OSError:
        pass
    return out


def _normalise_box_rows(use, image_size=None):
    found = []
    for idx, entry in enumerate(use):
        frame = entry.get("frame")
        pixel = entry.get("pixel_frame")
        if not (isinstance(frame, list) and len(frame) == 4) and not (
            isinstance(pixel, list) and len(pixel) == 4
        ):
            continue
        if isinstance(frame, list) and len(frame) == 4:
            try:
                pf = [float(v) for v in frame]
            except (TypeError, ValueError):
                continue
        else:
            scale = float(entry.get("scale", 1.0) or 1.0)
            pf = [float(v) / scale for v in pixel]
        if pf[2] <= 2 or pf[3] <= 2 or any(abs(v) > 1e6 for v in pf):
            continue
        try:
            scale = float(entry.get("scale", 1.0))
        except (TypeError, ValueError):
            scale = 1.0
        if scale <= 0 or scale > 10:
            scale = 1.0
        if isinstance(pixel, list) and len(pixel) == 4:
            try:
                px = [float(v) for v in pixel]
            except (TypeError, ValueError):
                px = [pf[0] * scale, pf[1] * scale, pf[2] * scale, pf[3] * scale]
        else:
            px = [pf[0] * scale, pf[1] * scale, pf[2] * scale, pf[3] * scale]
        label = str(entry.get("label") or entry.get("text") or entry.get("title") or "")
        cid = entry.get("id") or entry.get("accessibilityIdentifier")
        if not cid:
            cid = label or entry.get("class") or "item-%d" % idx
        found.append({"id": str(cid), "label": label, "point_frame": pf, "pixel_frame": px})
    return found


def load_boxes(directory, page, scheme, backdrop=None, image_size=None):
    """Normalised control boxes: [{id, label, point_frame, pixel_frame}] in top-left screen coordinates."""
    rows = []
    chosen = False
    for path in _candidate_jsonls(directory, page, scheme, backdrop):
        parsed = _read_jsonl(path)
        # Prefer our explicit probe control entries over raw view-tree dumps.
        tagged = [r for r in parsed if r.get("probe") or "id" in r]
        found = _normalise_box_rows(tagged if tagged else parsed)
        if found:
            new_ids = {b["id"] for b in found if b["id"] not in {x["id"] for x in rows}}
            rows.extend([b for b in found if b["id"] in new_ids])
            if tagged:
                chosen = True
        if chosen and rows:
            break
    # Deduplicate by id (later entries with the same id are ignored) and drop screen-sized backgrounds.
    result = []
    seen = set()
    for b in rows:
        if b["id"] in seen:
            continue
        seen.add(b["id"])
        if image_size:
            w, h = image_size
            pw, ph = b["pixel_frame"][2], b["pixel_frame"][3]
            if pw * ph > 0.95 * max(w, 1) * max(h, 1):
                continue
        result.append(b)
    return result


def pixel_box(box, image_size):
    w, h = image_size
    px = box.get("pixel_frame") or [v * float(box.get("scale", 1.0)) for v in box["point_frame"]]
    x0, y0 = max(0, int(round(px[0]))), max(0, int(round(px[1])))
    x1, y1 = min(w, int(round(px[0] + px[2]))), min(h, int(round(px[1] + px[3])))
    return x0, y0, x1, y1


def _regions(x0, y0, x1, y1):
    """Boolean masks (interior, rim) inside a crop of shape (h, w)."""
    h, w = y1 - y0, x1 - x0
    ix = min(max(2, int(round(min(w, h) * 0.18))), max(1, (w - 2) // 2)) if w >= 6 else 0
    iy = min(max(2, int(round(min(w, h) * 0.18))), max(1, (h - 2) // 2)) if h >= 6 else 0
    mask = np.ones((h, w), dtype=bool)
    if ix > 0 and iy > 0 and (w - 2 * ix) >= 2 and (h - 2 * iy) >= 2:
        mask[iy : h - iy, ix : w - ix] = False
    interior = ~mask
    return interior, mask


def _load_rgb(path, size=None):
    im = Image.open(path).convert("RGB")
    if size is not None and im.size != size:
        im = im.resize(size, Image.Resampling.BILINEAR)
    return np.asarray(im, dtype=np.float32), im.size


def classify_translucency(mean_diff, p95_diff):
    if mean_diff < 2.0 and p95_diff < 5.0:
        return "opaque"
    if mean_diff >= 6.0 and p95_diff >= 18.0:
        return "refractive-glass"
    return "translucent"


def _iter_directories(root):
    dirs = []
    for current, _, _ in os.walk(root):
        dirs.append(current)
    return sorted(dirs)


def analyze_translucency(root):
    rows = []
    for directory in _iter_directories(root):
        try:
            names = os.listdir(directory)
        except OSError:
            continue
        rest = {}
        for name in names:
            m = REST_RE.match(name)
            if m:
                rest.setdefault((m.group("page"), m.group("scheme")), {})[m.group("backdrop")] = os.path.join(
                    directory, name
                )
        for (page, scheme), pair in sorted(rest.items()):
            if "plain" not in pair or "refraction" not in pair:
                continue
            plain_arr, size = _load_rgb(pair["plain"])
            ref_arr, _ = _load_rgb(pair["refraction"], size=size)
            boxes = load_boxes(directory, page, scheme, "refraction", image_size=size)
            for box in boxes:
                x0, y0, x1, y1 = pixel_box(box, size)
                if x1 - x0 < 4 or y1 - y0 < 4:
                    continue
                d = np.abs(ref_arr[y0:y1, x0:x1] - plain_arr[y0:y1, x0:x1])
                d_rgb = d.mean(axis=2)
                d_max = d.max(axis=2)
                interior_mask, rim_mask = _regions(x0, y0, x1, y1)
                mean_diff = float(d_rgb.mean())
                p95_diff = float(np.percentile(d_max, 95))
                rows.append(
                    {
                        "page": page,
                        "scheme": scheme,
                        "id": box["id"],
                        "label": box["label"],
                        "mean_diff": round(mean_diff, 3),
                        "interior_mean_diff": round(float(d_rgb[interior_mask].mean()), 3),
                        "rim_mean_diff": round(float(d_rgb[rim_mask].mean()) if rim_mask.any() else mean_diff, 3),
                        "p95_diff": round(p95_diff, 3),
                        "max_diff": round(float(d_max.max()), 3),
                        "interior_max_diff": round(float(d_max[interior_mask].max()), 3),
                        "class": classify_translucency(mean_diff, p95_diff),
                    }
                )
    return rows


def _lum(arr):
    return arr @ RGB_WEIGHTS


def _save_heatmap(rest_crop, variant_crop, out_path):
    diff = np.abs(variant_crop - rest_crop).max(axis=2)
    heat = np.zeros_like(rest_crop)
    heat[..., 0] = np.clip(diff * 5.0, 0, 255)
    heat[..., 1] = np.clip((diff - 25.0) * 3.5, 0, 255)
    heat[..., 2] = np.clip((diff - 80.0) * 3.0, 0, 255)
    sep = np.full((rest_crop.shape[0], 4, 3), 255, dtype=np.float32)
    combined = np.concatenate([rest_crop, sep, variant_crop, sep, heat], axis=1)
    Image.fromarray(np.clip(combined, 0, 255).astype(np.uint8)).save(out_path)
    return out_path


def analyze_glow(root, out_dir):
    heat_dir = os.path.join(out_dir, "heatmaps")
    os.makedirs(heat_dir, exist_ok=True)
    rows = []
    rest_cache = {}
    for directory in _iter_directories(root):
        try:
            names = sorted(os.listdir(directory))
        except OSError:
            continue
        for name in names:
            m = GLOW_RE.match(name)
            if not m:
                continue
            base, kind, control = m.group("base"), m.group("kind"), m.group("control")
            meta = BASE_META_RE.match(base)
            if not meta:
                continue
            page, scheme, backdrop = meta.group("page"), meta.group("scheme"), meta.group("backdrop")
            rest_path = os.path.join(directory, base + "-rest.png")
            if not os.path.isfile(rest_path):
                continue
            key = (rest_path,)
            if key not in rest_cache:
                rest_arr, size = _load_rgb(rest_path)
                rest_cache[key] = (rest_arr, size)
            else:
                rest_arr, size = rest_cache[key]
            glow_arr, _ = _load_rgb(os.path.join(directory, name), size=size)
            boxes = load_boxes(directory, page, scheme, backdrop, image_size=size)
            match = None
            for box in boxes:
                if safe_id(box["id"]) == control or safe_id(box["id"]).lower() == control.lower():
                    match = box
                    break
            if match is None:
                for box in boxes:
                    if safe_id(box.get("label", "")) == control:
                        match = box
                        break
            if match is not None:
                x0, y0, x1, y1 = pixel_box(match, size)
                label = match["id"]
            else:
                x0, y0, x1, y1 = 0, 0, size[0], size[1]
                label = control
            if x1 - x0 < 4 or y1 - y0 < 4:
                continue
            rest_crop = rest_arr[y0:y1, x0:x1]
            glow_crop = glow_arr[y0:y1, x0:x1]
            diff = np.abs(glow_crop - rest_crop)
            dl = _lum(glow_crop) - _lum(rest_crop)
            interior_mask, rim_mask = _regions(x0, y0, x1, y1)
            dL_in = float(dl[interior_mask].mean())
            dL_rim = float(dl[rim_mask].mean()) if rim_mask.any() else 0.0
            max_diff = float(diff.max())
            heatmap_rel = ""
            if max_diff > 0.5:
                heat_name = "%s-%s-%s.png" % (safe_id(base), kind, safe_id(control))
                heat_path = os.path.join(heat_dir, heat_name)
                rel = os.path.relpath(_save_heatmap(rest_crop, glow_crop, heat_path), out_dir)
                heatmap_rel = rel.replace(os.sep, "/")
            rows.append(
                {
                    "base": base,
                    "page": page,
                    "scheme": scheme,
                    "backdrop": backdrop,
                    "kind": kind,
                    "id": match["id"] if match else label,
                    "control": control,
                    "matched_box": match is not None,
                    "dL_interior": round(dL_in, 3),
                    "dL_rim": round(dL_rim, 3),
                    "max_diff": round(max_diff, 3),
                    "glow": bool(dL_in > 1.5 or dL_rim > 2.0 or max_diff > 18.0),
                    "heatmap": heatmap_rel,
                }
            )
    return rows


def _arg_value(args, flag, default=None):
    tokens = args.split()
    for i, tok in enumerate(tokens[:-1]):
        if tok == flag:
            return tokens[i + 1]
    return default


def parse_layer_logs(paths):
    """Splits layer logs into app sessions, each with layer ownership, `at` series and touch gestures."""
    sessions = []
    for path in sorted(set(paths)):
        session = None

        def fresh():
            return {
                "path": path,
                "dir": os.path.dirname(path),
                "args": "",
                "page": None,
                "scheme": None,
                "backdrop": None,
                "owners": {},
                "series": {},
                "gestures": [],
                "open_gesture": None,
                "overlay": None,
            }

        session = fresh()
        session["args"] = "filename"
        base = os.path.basename(path)
        m = BASE_META_RE.match(base)
        try:
            with open(path, "r", encoding="utf-8", errors="replace") as fh:
                for raw in fh:
                    parts = raw.rstrip("\n").split("\t")
                    if len(parts) < 3:
                        continue
                    try:
                        t = float(parts[0])
                    except ValueError:
                        continue
                    key, val = parts[1], parts[2]
                    if key == "start":
                        if session["series"] or session["gestures"] or session["args"] != "filename":
                            if session["open_gesture"] is not None:
                                session["open_gesture"]["up_t"] = session["open_gesture"]["moves"][-1][0] if session["open_gesture"]["moves"] else session["open_gesture"]["down_t"]
                                session["open_gesture"] = None
                            sessions.append(session)
                        session = fresh()
                        session["args"] = val
                        session["page"] = _arg_value(val, "-page")
                        session["scheme"] = _arg_value(val, "-scheme")
                        session["backdrop"] = _arg_value(val, "-backdrop")
                        if session["page"] and session["scheme"] and session["backdrop"]:
                            m2 = BASE_META_RE.match(
                                "%s-%s-%s" % (session["page"], session["scheme"], session["backdrop"])
                            )
                            session["meta"] = m2.groups() if m2 else None
                        continue
                    if key.startswith("layer "):
                        session["owners"][key[6:].strip()] = val
                    elif key.startswith("at "):
                        lid = key[3:].strip()
                        try:
                            nums = [float(v) for v in val.split()]
                        except ValueError:
                            continue
                        if len(nums) >= 10:
                            session["series"].setdefault(lid, []).append((t, nums))
                    elif key == "overlay":
                        session["overlay"] = val.strip() or None
                    elif key.startswith("touch "):
                        try:
                            xy = [float(v) for v in val.split()[:2]]
                        except ValueError:
                            continue
                        kind = key.split()[1] if len(key.split()) > 1 else ""
                        g = session["open_gesture"]
                        if kind == "down":
                            if g is not None and g.get("up_t") is None:
                                g["up_t"] = t
                            g = {
                                "down_t": t, "down_pos": xy, "moves": [], "up_t": None, "up_pos": xy,
                                "overlay": session.get("overlay"),
                            }
                            session["gestures"].append(g)
                            session["open_gesture"] = g
                        elif kind == "move" and g is not None:
                            g["moves"].append((t, xy))
                        elif kind in ("up", "cancel") and g is not None:
                            g["up_t"] = t
                            g["up_pos"] = xy
                            session["open_gesture"] = None
        except OSError:
            continue
        if session["open_gesture"] is not None:
            g = session["open_gesture"]
            g["up_t"] = g["moves"][-1][0] if g["moves"] else g["down_t"]
            session["open_gesture"] = None
        if session["series"] or session["gestures"]:
            sessions.append(session)
    # Fill metadata from filename when launch args were not logged.
    for s in sessions:
        if not s.get("page") or not s.get("scheme"):
            m = BASE_META_RE.match(os.path.basename(s["path"]))
            if m:
                s["page"], s["scheme"], s["backdrop"] = m.group("page"), m.group("scheme"), m.group("backdrop")
    return sessions


def compute_pull_metrics(samples, down_t, up_t, rest, next_down=None):
    """Pure metric extraction for one layer's samples [(t, nums11)] inside a pull gesture.

    rest = (midX0, midY0, w0, h0, a0, d0, tx0, ty0). Returns scale/pull/rise/settle metrics.
    `dx`, `dy` are the signed layer-centre displacements at peak absolute excursion (screen points).
    Layer logs are change-only (`Clock.note`/`LayerLog.note` write `at` only when values change), so
    carry the last known state into the window and hold it forward rather than dropping sparse records.
    """
    mid_x0, mid_y0, w0, h0, a0, d0, tx0, ty0 = rest
    if w0 <= 0 or h0 <= 0 or not samples:
        return None
    lo = down_t - 60.0
    hi = up_t + 1500.0
    if next_down is not None:
        # Stop before the next press begins so its response cannot contaminate this gesture.
        hi = max(up_t, min(hi, next_down - 5.0))
    ordered = sorted(samples, key=lambda item: item[0])

    def state_at(t):
        state = None
        for st, sv in ordered:
            if st <= t:
                state = sv
            else:
                break
        return state if state is not None else ordered[0][1]

    # Merge in-window change records with carried baseline, release point and window end hold.
    by_time = {}
    for t, v in [(lo, state_at(lo))] + [(t, v) for (t, v) in ordered if lo < t < hi] + [(up_t, state_at(up_t)), (hi, state_at(hi))]:
        by_time[round(t, 3)] = (t, v)
    window = [by_time[k] for k in sorted(by_time)]
    if not window:
        return None
    scales_x, scales_y, pos_dx, pos_dy, txs, tys, acts, ts = [], [], [], [], [], [], [], []
    for t, v in window:
        sx = (v[4] / a0) if abs(a0) > 0.2 else (v[2] / w0)
        sy = (v[7] / d0) if abs(d0) > 0.2 else (v[3] / h0)
        dx = v[0] - mid_x0
        dy = v[1] - mid_y0
        dtx = v[8] - tx0
        dty = v[9] - ty0
        scales_x.append(sx)
        scales_y.append(sy)
        pos_dx.append(dx)
        pos_dy.append(dy)
        txs.append(dtx)
        tys.append(dty)
        acts.append(math.hypot(dx, dy) + abs(sx - 1.0) * max(w0, 20.0))
        ts.append(t)

    peak_idx = max(range(len(window)), key=lambda i: acts[i])
    peak_act = acts[peak_idx]
    rise_ms = float(ts[peak_idx] - down_t)
    if peak_act > 0:
        for i, a in enumerate(acts):
            if a >= 0.8 * peak_act:
                rise_ms = float(ts[i] - down_t)
                break

    peak_dx_i = max(range(len(pos_dx)), key=lambda i: abs(pos_dx[i]))
    peak_dy_i = max(range(len(pos_dy)), key=lambda i: abs(pos_dy[i]))
    abs_dx = abs(pos_dx[peak_dx_i])
    abs_dy = abs(pos_dy[peak_dy_i])

    pos_tol = max(0.5, 0.1 * max(abs(pos_dx[peak_dx_i]), abs(pos_dy[peak_dy_i])))
    scale_tol = 0.012
    settle_ms = None
    after = [i for i, t in enumerate(ts) if t >= up_t]
    for count, i in enumerate(after):
        if abs(pos_dx[i]) <= pos_tol and abs(pos_dy[i]) <= pos_tol and abs(scales_x[i] - 1.0) <= scale_tol:
            t_i = ts[i]
            good = True
            for j in range(i, len(ts)):
                if ts[j] > t_i + 160.0:
                    break
                if abs(pos_dx[j]) > pos_tol or abs(pos_dy[j]) > pos_tol or abs(scales_x[j] - 1.0) > scale_tol:
                    good = False
                    break
            if good:
                settle_ms = max(0.0, float(t_i - up_t))
                break

    return {
        "max_scale_x": round(max(scales_x), 4),
        "min_scale_x": round(min(scales_x), 4),
        "max_scale_y": round(max(scales_y), 4),
        "max_width_ratio": round(max(v[2] for _, v in window) / w0, 4),
        "dx": round(pos_dx[peak_dx_i], 3),
        "dy": round(pos_dy[peak_dy_i], 3),
        "max_abs_dx": round(abs_dx, 3),
        "max_abs_dy": round(abs_dy, 3),
        "tx": round(max(txs, key=abs), 3),
        "ty": round(max(tys, key=abs), 3),
        "press_rise_ms": round(max(0.0, rise_ms), 1),
        "peak_ms": round(float(ts[peak_idx] - down_t), 1),
        "release_settle_ms": round(settle_ms, 1) if settle_ms is not None else None,
    }


def _match_layer_for_box(series, box_pts, t_ref):
    """Picks the main surface layer whose pre-press centre lies inside the control box."""
    bx, by, bw, bh = box_pts
    best = None
    for lid, samples in series.items():
        base = None
        for t, v in samples:
            if t <= t_ref - 20.0:
                base = v
            else:
                break
        if base is None:
            for t, v in samples:
                if t <= t_ref:
                    base = v
                else:
                    break
        if base is None:
            for t, v in samples:
                if t - t_ref < 120.0:
                    base = v
                    break
        if base is None:
            continue
        mx, my, w, h = base[0], base[1], base[2], base[3]
        if w < 4 or h < 4:
            continue
        if bx - 2 <= mx <= bx + bw + 2 and by - 2 <= my <= by + bh + 2:
            area = w * h
            if best is None or area > best[0]:
                best = (area, lid, (mx, my, w, h, base[4], base[7], base[8], base[9]))
    return best[1:] if best else None


def analyze_magnetic(root):
    log_paths = []
    for directory, _, files in os.walk(root):
        for name in files:
            if (name.startswith("motion-") and name.endswith(".log")) or name.endswith(".layers.log"):
                log_paths.append(os.path.join(directory, name))
    sessions = parse_layer_logs(log_paths)
    events = []
    boxes_cache = {}
    for s in sessions:
        if not s["series"] or not s["gestures"] or not s.get("page") or not s.get("scheme"):
            continue
        page, scheme, backdrop = s["page"], s["scheme"], s.get("backdrop")
        cache_key = (s["dir"], page, scheme, backdrop)
        if cache_key not in boxes_cache:
            boxes_cache[cache_key] = load_boxes(s["dir"], page, scheme, backdrop)
        base_boxes = boxes_cache[cache_key]
        if not base_boxes:
            continue
        gestures = s["gestures"]
        for gi, g in enumerate(gestures):
            down_t, up_t = g["down_t"], g["up_t"]
            if up_t is None or up_t - down_t < 150.0:
                continue
            # Overlay sessions write boxes-<page>-...jsonl (iOS context rows) and macOS writes
            # overlays-<group>-<scheme>-<backdrop>.jsonl plus an `overlay <stem>` log marker.
            overlay_stem = g.get("overlay")
            overlay_jsonl = (
                os.path.join(s["dir"], overlay_stem + ".jsonl")
                if overlay_stem and backdrop
                else None
            )
            if overlay_jsonl and os.path.isfile(overlay_jsonl):
                boxes = _normalise_box_rows(_read_jsonl(overlay_jsonl))
            else:
                boxes = list(base_boxes)
                if backdrop:
                    extra_path = os.path.join(s["dir"], "boxes-%s-%s-%s.jsonl" % (page, scheme, backdrop))
                    if os.path.isfile(extra_path):
                        extra_rows = _normalise_box_rows(_read_jsonl(extra_path))
                        known = {b["id"] for b in boxes}
                        boxes += [b for b in extra_rows if b["id"] not in known]
            next_down = gestures[gi + 1]["down_t"] if gi + 1 < len(gestures) else None
            dx_pt = g["down_pos"][0]
            dy_pt = g["down_pos"][1]
            containing = []
            for box in boxes:
                bx, by, bw, bh = box["point_frame"]
                # Ignore full-screen containers; prefer specific controls.
                if bw > 900 and bh > 700:
                    continue
                if bx - 2 <= dx_pt <= bx + bw + 2 and by - 2 <= dy_pt <= by + bh + 2:
                    containing.append(box)
            chosen_box = None
            if containing:
                chosen_box = min(containing, key=lambda b: b["point_frame"][2] * b["point_frame"][3])
            else:
                # Fallback: closest box centre within 60 pt.
                best_d = 60.0
                for box in boxes:
                    bx, by, bw, bh = box["point_frame"]
                    dist = math.hypot(bx + bw / 2 - dx_pt, by + bh / 2 - dy_pt)
                    if dist < best_d:
                        best_d = dist
                        chosen_box = box
            if chosen_box is None:
                continue
            matched = _match_layer_for_box(s["series"], chosen_box["point_frame"], down_t)
            # Returning pulls (-back) end back at the press point, so measure the peak finger
            # excursion from the touch-down position across moves and release rather than last move.
            best_dist, fx, fy = 0.0, 0.0, 0.0
            candidates = [mxy for (mt, mxy) in g["moves"] if down_t <= mt <= (up_t if up_t is not None else mt)]
            if up_t is not None:
                candidates.append(g["up_pos"])
            for mxy in candidates:
                ox, oy = mxy[0] - dx_pt, mxy[1] - dy_pt
                d = math.hypot(ox, oy)
                if d > best_dist:
                    best_dist, fx, fy = d, ox, oy
            finger_dist = best_dist
            if matched is None:
                continue
            lid, rest = matched
            metrics = compute_pull_metrics(s["series"][lid], down_t, up_t, rest, next_down=next_down)
            if metrics is None:
                continue
            magnetic = finger_dist >= 25.0 and (metrics["max_abs_dx"] >= 3.0 or metrics["max_abs_dy"] >= 3.0)
            swell = metrics["max_scale_x"] >= 1.03 or metrics["max_width_ratio"] >= 1.03
            events.append(
                dict(
                    {
                        "id": chosen_box["id"],
                        "log": os.path.basename(s["path"]),
                        "page": page,
                        "scheme": scheme,
                        "backdrop": backdrop,
                        "layer": lid,
                        "layer_owner": s["owners"].get(lid, ""),
                        "finger_dx": round(fx, 1),
                        "finger_dy": round(fy, 1),
                        "finger_dist": round(finger_dist, 1),
                        "magnetic": bool(magnetic),
                        "swell": bool(swell),
                    },
                    **metrics,
                )
            )

    by_id = {}
    for ev in events:
        by_id.setdefault(ev["id"], []).append(ev)
    controls = []
    for cid in sorted(by_id):
        items = by_id[cid]
        rise = [x["press_rise_ms"] for x in items]
        settle = [x["release_settle_ms"] for x in items if x["release_settle_ms"] is not None]
        controls.append(
            {
                "id": cid,
                "pulls": len(items),
                "max_scale_x": round(max(x["max_scale_x"] for x in items), 4),
                "max_scale_y": round(max(x["max_scale_y"] for x in items), 4),
                "dx": max(items, key=lambda x: abs(x["dx"]))["dx"],
                "dy": max(items, key=lambda x: abs(x["dy"]))["dy"],
                "max_abs_dx": round(max(x["max_abs_dx"] for x in items), 3),
                "max_abs_dy": round(max(x["max_abs_dy"] for x in items), 3),
                "tx": max(items, key=lambda x: abs(x["tx"]))["tx"],
                "ty": max(items, key=lambda x: abs(x["ty"]))["ty"],
                "press_rise_ms": round(statistics.median(rise), 1) if rise else None,
                "release_settle_ms": round(statistics.median(settle), 1) if settle else None,
                "magnetic": any(x["magnetic"] for x in items),
                "swell": any(x["swell"] for x in items),
            }
        )
    return controls, events


def _fmt(value, digits=2):
    if value is None:
        return "—"
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, float):
        return ("%." + str(digits) + "f") % value
    return str(value)


def write_reports(summary, out_dir):
    json_path = os.path.join(out_dir, "probe-summary.json")
    md_path = os.path.join(out_dir, "probe-summary.md")
    with open(json_path, "w", encoding="utf-8") as fh:
        json.dump(summary, fh, indent=2, ensure_ascii=False, sort_keys=True)
        fh.write("\n")

    lines = [
        "# Apple Full-Spectrum Probe Summary",
        "",
        "Generated by `fit/analyze_probe.py` from rest/hover/glide/press/drag PNGs, bounding-box JSONL and `at` layer logs.",
        "",
        "- Controls in rest boxes: %d; translucency rows: %d; glow rows: %d; magnetic pull events: %d." % (
            summary["stats"]["box_controls"],
            len(summary["translucency"]),
            len(summary["glow"]),
            summary["stats"]["magnetic_events"],
        ),
        "- Translucency classes compare `refraction` vs `plain` rest pixels: `opaque` (mean Δ < 2, p95 < 5), "
        "`refractive-glass` (mean Δ >= 6, p95 >= 18), otherwise `translucent`.",
        "- Glow reports interior and rim Rec.709 luminance change versus `-rest.png` and writes side-by-side heatmaps under `heatmaps/`.",
        "",
        "## Translucency (refraction vs plain)",
        "",
        "| Page | Scheme | Control | Interior mean Δ | Rim mean Δ | P95 Δ | Max Δ | Class |",
        "| --- | --- | --- | ---: | ---: | ---: | ---: | --- |",
    ]
    for r in summary["translucency"]:
        lines.append(
            "| %s | %s | %s | %s | %s | %s | %s | %s |" % (
                r["page"], r["scheme"], r["id"], _fmt(r["interior_mean_diff"]), _fmt(r["rim_mean_diff"]),
                _fmt(r["p95_diff"]), _fmt(r["max_diff"]), r["class"],
            )
        )
    lines += [
        "",
        "## Hover / Finger-Glide / Press Glow",
        "",
        "| Base | Kind | Control | dL interior | dL rim | Max diff | Glow | Heatmap |",
        "| --- | --- | --- | ---: | ---: | ---: | --- | --- |",
    ]
    for r in summary["glow"]:
        heat = r["heatmap"] or "—"
        lines.append(
            "| %s | %s | %s | %s | %s | %s | %s | %s |" % (
                r["base"], r["kind"], r["id"], _fmt(r["dL_interior"]), _fmt(r["dL_rim"]),
                _fmt(r["max_diff"]), _fmt(r["glow"]), heat,
            )
        )
    lines += [
        "",
        "## Magnetic Pull & Swell (per control, across layer logs)",
        "",
        "`dx`/`dy` are peak signed layer-centre shifts in points; `tx`/`ty` are peak affine transform translations. `—` means no matched pull event.",
        "",
        "| Control | Pulls | Max scaleX | Max scaleY | dx | dy | Max tx | Max ty | Rise ms (median) | Settle ms (median) | Magnetic | Swell |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |",
    ]
    measured = {r["id"] for r in summary["magnetic"]}
    for r in summary["magnetic"]:
        lines.append(
            "| %s | %d | %s | %s | %s | %s | %s | %s | %s | %s | %s | %s |" % (
                r["id"], r["pulls"], _fmt(r["max_scale_x"]), _fmt(r["max_scale_y"]), _fmt(r["dx"]),
                _fmt(r["dy"]), _fmt(r["tx"]), _fmt(r["ty"]), _fmt(r["press_rise_ms"], 1),
                _fmt(r["release_settle_ms"], 1), _fmt(r["magnetic"]), _fmt(r["swell"]),
            )
        )
    for cid in summary["all_control_ids"]:
        if cid not in measured:
            lines.append("| %s | 0 | — | — | — | — | — | — | — | — | — | — |" % cid)
    lines.append("")
    with open(md_path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines))
    return json_path, md_path


def analyze(root, out_dir=None):
    out_dir = out_dir or root
    os.makedirs(out_dir, exist_ok=True)
    translucency = analyze_translucency(root)
    glow = analyze_glow(root, out_dir)
    magnetic, events = analyze_magnetic(root)
    all_ids = set()
    for directory in _iter_directories(root):
        try:
            names = os.listdir(directory)
        except OSError:
            continue
        for name in names:
            m = BASE_META_RE.match(name[:-6]) if name.endswith(".jsonl") else None
            if m and not name.endswith("-rest.jsonl"):
                for b in load_boxes(directory, m.group("page"), m.group("scheme"), m.group("backdrop")):
                    all_ids.add(b["id"])
    all_ids.update(r["id"] for r in translucency)
    all_ids.update(r["id"] for r in events)
    summary = {
        "translucency": translucency,
        "glow": glow,
        "magnetic": magnetic,
        "magnetic_events": events,
        "all_control_ids": sorted(all_ids),
        "stats": {
            "translucency_rows": len(translucency),
            "glow_rows": len(glow),
            "magnetic_controls": len(magnetic),
            "magnetic_events": len(events),
            "box_controls": len(all_ids),
            "heatmaps": len([1 for g in glow if g.get("heatmap")]),
        },
    }
    write_reports(summary, out_dir)
    return summary


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0 if argv else 2
    root = argv[0]
    out = root
    if "--out" in argv:
        i = argv.index("--out")
        out = argv[i + 1]
    summary = analyze(root, out)
    print(
        "analyze_probe: %d translucency rows, %d glow rows, %d magnetic controls (%d events)" % (
            len(summary["translucency"]), len(summary["glow"]), len(summary["magnetic"]),
            summary["stats"]["magnetic_events"],
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
