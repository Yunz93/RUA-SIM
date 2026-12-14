"""Print-at-100% tags and checkerboard + camera intrinsics estimation."""

import argparse
import json
from pathlib import Path

import cv2 as cv
import numpy as np

from vision import DICT, REFS, TAGS, TRAYS


def pdf(out):
    from reportlab.lib.units import mm
    from reportlab.pdfgen.canvas import Canvas

    c = Canvas(str(out), pagesize=(210 * mm, 297 * mm))
    c.setTitle("RUA SIM / G2 workcell calibration")
    for page, ids in enumerate([[1, 2, 3, 4, 20, 21], [10, 11, 12]]):
        c.setFont("Helvetica-Bold", 15)
        c.drawString(
            20 * mm,
            278 * mm,
            "RUA SIM     /     G2   +   "
            + ("Station references" if page == 0 else "Workpiece tags"),
        )
        for i, k in enumerate(ids):
            x = 21 + i % 2 * 95
            y = 191 - i // 2 * 82
            a = cv.aruco.generateImageMarker(DICT, k, 6)
            c.setFont("Helvetica", 10)
            c.drawString(
                x * mm,
                (y + 71) * mm,
                "ID %02d    /    " % k + str({**REFS, **TAGS, **TRAYS}[k]),
            )
            c.setDash(1, 3)
            c.setLineWidth(0.25)
            c.rect(x * mm, y * mm, 68 * mm, 68 * mm)
            c.setDash()
            w = 68 * 180 / 228 / 6
            for row, col in zip(*np.where(a == 0)):
                c.rect(
                    (x + 34 + (col - 3) * w) * mm,
                    (y + 34 + (2 - row) * w) * mm,
                    (w + 0.003) * mm,
                    (w + 0.003) * mm,
                    stroke=0,
                    fill=1,
                )
        c.setFont("Helvetica", 9)
        c.drawString(
            20 * mm,
            13 * mm,
            "A4   /   Actual size   /   No fit to page                         100 mm",
        )
        c.line(90 * mm, 10 * mm, 190 * mm, 10 * mm)
        c.showPage()
    for r in range(10):
        for j in range(7):
            if (r + j) % 2 == 0:
                c.rect(
                    (21 + j * 24) * mm,
                    (28 + r * 24) * mm,
                    24 * mm,
                    24 * mm,
                    stroke=0,
                    fill=1,
                )
    c.drawString(
        21 * mm,
        13 * mm,
        "Camera intrinsics   /   6 x 9 internal corners    /   24 mm pitch",
    )
    c.showPage()
    c.save()


def calibrate(folder, out):
    obj = np.zeros((54, 3), np.float32)
    obj[:, :2] = np.mgrid[0:6, 0:9].T.reshape(-1, 2) * 0.024
    pts = []
    size = None
    for f in sorted(folder.iterdir()):
        g = cv.imread(str(f), cv.IMREAD_GRAYSCALE)
        if g is None:
            continue
        if size and size != g.shape[::-1]:
            raise ValueError("mixed resolution")
        size = g.shape[::-1]
        ok, c = cv.findChessboardCornersSB(g, (6, 9))
        if ok:
            pts.append(c)
    if len(pts) < 12:
        raise ValueError("need at least 12 successful distinct poses")
    rms, K, d, _, _ = cv.calibrateCamera([obj] * len(pts), pts, size, None, None)
    if not np.isfinite(rms) or rms > 0.6:
        raise ValueError("calibration RMS above 0.6 px")
    out.write_text(
        json.dumps(
            dict(
                device=0,
                resolution=size,
                K=K.tolist(),
                distortion=d.flatten().tolist(),
                rms_px=rms,
                fixed_base_y_m=None,
                arm_joint_names=[],
            ),
            indent=2,
        )
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--calibrate", type=Path)
    p.add_argument("--out", type=Path, required=True)
    a = p.parse_args()
    if a.calibrate:
        calibrate(a.calibrate, a.out)
    else:
        pdf(a.out)
