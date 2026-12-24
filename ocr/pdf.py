"""PDF through pypdfium2: info FILE | page FILE N WIDTH OUTPUT | text FILE N"""
import json
import sys

import pypdfium2 as pdfium

sys.stdout.reconfigure(encoding="utf-8")
cmd, path, *rest = sys.argv[1:]
pdf = pdfium.PdfDocument(path)
if cmd == "info":
    m = pdf.get_metadata_dict(skip_empty=True)
    print(json.dumps({"pages": len(pdf), "title": m.get("Title"), "author": m.get("Author")}, ensure_ascii=False))
elif cmd == "page":
    page = pdf[int(rest[0]) - 1]
    w, h = page.get_size()
    scale = min(int(rest[1]) / w, 4000 / h)
    page.render(scale=scale).to_pil().convert("RGB").save(rest[2], quality=88)
elif cmd == "text":
    page = pdf[int(rest[0]) - 1]
    w, h = page.get_size()
    tp = page.get_textpage()
    lines = []
    for i in range(tp.count_rects()):
        l, b, r, t = tp.get_rect(i)
        lines.append({"text": tp.get_text_bounded(l, b, r, t).strip(), "box": [l / w, 1 - t / h, r / w, 1 - b / h]})
    print(json.dumps([x for x in lines if x["text"]], ensure_ascii=False))
