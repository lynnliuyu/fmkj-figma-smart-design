import json
import sys
from pathlib import Path

import fitz


def normalize(text):
    return "".join(text.split())


prefix, expected_pages = sys.argv[1:]
footer_label = normalize("施工交底 · 以现场复核为准")
expected_text = json.loads(Path(f"{prefix}.json").read_text(encoding="utf-8"))
page_text = []
geometry = []
failures = []

with fitz.open(f"{prefix}.pdf") as document:
    assert len(document) == int(expected_pages), f"Expected {expected_pages} PDF pages"
    for number, page in enumerate(document, 1):
        width, height = page.rect.width, page.rect.height
        assert abs(width - 842) < 2 and abs(height - 595) < 2, f"Page {number} is not A4 landscape"
        text = normalize(page.get_text())
        assert text, f"Page {number} is blank"
        page_text.append(text)
        spans = [
            span
            for block in page.get_text("dict")["blocks"]
            for line in block.get("lines", [])
            for span in line["spans"]
            if span["text"].strip()
        ]
        if number == 1:
            footer_top = height
            body = spans
        else:
            footers = [span for span in spans if normalize(span["text"]) == footer_label]
            assert len(footers) == 1, f"Page {number} expected exactly one footer"
            footer_top = footers[0]["bbox"][1]
            page_numbers = [
                span
                for span in spans
                if span["text"].strip() == f"{number:02}"
                and span["bbox"][0] > width * 0.9
                and abs(span["bbox"][1] - footer_top) < 1
            ]
            assert len(page_numbers) == 1, f"Page {number} is missing its footer number"
            body = [span for span in spans if span not in footers and span not in page_numbers]

        bottom = max(span["bbox"][3] for span in body)
        geometry.append({"page": number, "bodyBottom": bottom, "footerTop": footer_top})
        if bottom > footer_top:
            failures.append(f"Page {number} body ends at {bottom:.2f}pt below {footer_top:.2f}pt")
        if number in (4, 6) or normalize("水电预留与施工标准") in text:
            page.get_pixmap(matrix=fitz.Matrix(1.5, 1.5)).save(f"{prefix}-page-{number}.png")

for fragment in expected_text:
    if not any(normalize(fragment) in text for text in page_text):
        failures.append(f"Missing PDF text: {fragment}")

assert not any(token in "".join(page_text) for token in ("¥", "￥", "直接打印", "返回首页"))
Path(f"{prefix}-geometry.json").write_text(json.dumps(geometry, indent=2) + "\n", encoding="utf-8")
assert not failures, "\n".join(failures)
print(f"{prefix}: {len(geometry)} A4 pages fit, all {len(expected_text)} standard text blocks found")
