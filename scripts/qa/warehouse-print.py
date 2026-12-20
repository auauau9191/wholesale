"""Independent digital print check for the Chromium warehouse fixtures."""

from pathlib import Path
import re

import pymupdf
from PIL import Image
import zxingcpp

ROOT = Path(__file__).resolve().parents[2] / "qa-report" / "field"


def verify(name, counts, size_mm):
    seen = []
    with pymupdf.open(ROOT / f"{name}.pdf") as document:
        assert len(document) == len(counts), f"{name} page count"
        for page, count in zip(document, counts):
            for points, mm in zip((page.rect.width, page.rect.height), size_mm):
                assert abs(points * 25.4 / 72 - mm) < 0.5, f"{name} paper size"
            text = page.get_text()
            assert "Opening investment" not in text and "Staging" not in text
            codes = re.findall(r"96\d{2} \d{4} \d{4} \d{4}", text)
            assert len(codes) == count, f"{name} missing label text"
            expected = sorted(code.replace(" ", "") for code in codes)
            for dpi in (203, 300):
                pixmap = page.get_pixmap(dpi=dpi)
                image = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
                decoded = zxingcpp.read_barcodes(image, formats=zxingcpp.BarcodeFormat.Code128)
                assert sorted(item.text for item in decoded) == expected, (
                    f"{name} page {page.number + 1} at {dpi} dpi"
                )
            seen.extend(expected)
    assert len(set(seen)) == sum(counts), f"{name} duplicate label"
    print(f"PASS {name} · {sum(counts)} labels decoded at 203 and 300 dpi")
    return sorted(seen)


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run Python with assertions enabled")
    sheet = verify("labels-a4", [3], (210, 297))
    roll = verify("labels-roll", [1, 1, 1], (62, 40))
    assert sheet == roll, "Paper selection changed the identifiers"
    verify("labels-19", [18, 1], (210, 297))
