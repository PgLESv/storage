"""Reads Japanese text from an image with NDLOCR-Lite. One JSON request per input line, one answer per output line."""
import json
import os
import re
import sys
import tempfile
import xml.etree.ElementTree as ET
from types import SimpleNamespace

root = os.path.abspath(sys.argv[1])  # src/ folder of NDLOCR-Lite
sys.path.insert(0, root)
out, sys.stdout = sys.stdout, sys.stderr  # the library prints notices to stdout
out.reconfigure(encoding="utf-8")
sys.stdin.reconfigure(encoding="utf-8")

import numpy as np
from PIL import Image, ImageOps
from model_download import MODELS
import ocr as ndl

Image.MAX_IMAGE_PIXELS = 300_000_000
w = {k: os.path.join(root, "model", v[0]) for k, v in MODELS.items()}
args = SimpleNamespace(
    device="cpu", det_weights=w["det_weights"], det_classes=os.path.join(root, "config", "ndl.yaml"),
    det_score_threshold=0.2, det_conf_threshold=0.25, det_iou_threshold=0.2, det_overlap_threshold=0.9,
    rec_classes=os.path.join(root, "config", "NDLmoji.yaml"), rec_weights=w["rec_weights"],
)
detector = ndl.get_detector(args)
readers = [ndl.get_recognizer(args, w[k]) for k in ("rec_weights30", "rec_weights50", "rec_weights")]
japanese = re.compile(r"[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]")


def order(line):
    try:
        return float(line.get("ORDER"))
    except (TypeError, ValueError):
        return 1e9


def box(l):
    return [int(l.get(k)) for k in ("X", "Y", "WIDTH", "HEIGHT")]


def split(lines):
    """Splits paragraphs the detector merged: a gap wider than 1.3 lines, and wider than the usual gap there, starts a new block."""
    def gap(a, b):
        (px, py, pw, ph), (x, y, w, h) = box(a), box(b)
        return max(px - (x + w), x - (px + pw)) if h > w else max(y - (py + ph), py - (y + h))

    usual = min(map(gap, lines, lines[1:]), default=0)
    parts = [lines[:1]] if lines else []
    for a, b in zip(lines, lines[1:]):
        if gap(a, b) > max(1.3 * min(box(b)[2:]), 1.6 * usual):
            parts.append([])
        parts[-1].append(b)
    return parts


def trim(img, x, y, w, h):
    """Trims the empty ends of a line: the detector sometimes marks the whole column for two characters."""
    tall = h > w
    cut = img[max(0, y) : y + h, max(0, x) : x + w].mean(axis=2)
    if not cut.size:
        return x, y, w, h
    ink = np.ptp(cut, axis=1 if tall else 0)
    used = np.flatnonzero(ink > 0.35 * ink.max())
    if not len(used):
        return x, y, w, h
    a, b = int(used[0]), int(used[-1]) + 1
    return (x, max(0, y) + a, w, b - a) if tall else (max(0, x) + a, y, b - a, h)


def blocks(img, place):
    with tempfile.TemporaryDirectory() as tmp:
        r = ndl._run_ocr_on_image_array(detector, *readers, "p.jpg", img, tmp)
    page, groups, seen = ET.fromstring(r["page_xml"]), [], set()
    for tb in page.iter("TEXTBLOCK"):
        lines = list(tb.iter("LINE"))
        seen.update(map(id, lines))
        groups.append(lines)
    groups += [[l] for l in page.iter("LINE") if id(l) not in seen]
    res = []
    groups = [part for g in groups for part in split(sorted((l for l in g if (l.get("STRING") or "").strip()), key=order))]
    for g in groups:
        if not any(japanese.search(l.get("STRING")) for l in g):
            continue
        res.append((min(map(order, g)), [{"text": l.get("STRING").strip(), "box": place(*trim(img, *box(l)))} for l in g]))
    return [r for _, r in sorted(res, key=lambda i: i[0])]


print("pronto", file=out, flush=True)
for line in sys.stdin:
    req = json.loads(line)
    try:
        img = ImageOps.exif_transpose(Image.open(req["path"])).convert("RGB")
        W, H = img.size
        left, top, k, pad = 0, 0, 1, 0
        if req.get("area"):
            x0, y0, x1, y1 = req["area"]
            left, top, pad = int(x0 * W), int(y0 * H), 120
            img = img.crop((int(x0 * img.width), int(y0 * img.height), int(x1 * img.width), int(y1 * img.height)))
            # the detector expects a page: white margins and text of a reasonable size
            k = max(1, min(4, 900 / max(img.size)))
            img = ImageOps.expand(img.resize((int(img.width * k), int(img.height * k))), pad, "white")

        def place(x, y, w, h):  # from the crop back to the page, as fractions
            f = lambda v, start, size: min(1, max(0, ((v - pad) / k + start) / size))
            return [f(x, left, W), f(y, top, H), f(x + w, left, W), f(y + h, top, H)]

        ans = {"blocks": blocks(np.array(img), place)}
    except Exception as e:  # one bad page does not bring the reader down
        ans = {"error": f"{type(e).__name__}: {e}"}
    print(json.dumps({"id": req["id"], **ans}, ensure_ascii=False), file=out, flush=True)
