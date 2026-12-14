"""Independent optical outcome check. Never sends input to the planner."""

import argparse
import json
from pathlib import Path

import cv2 as cv
import numpy as np

from vision import Vision


def verify(out, criterion):
    station = json.loads((out / "station.json").read_text())
    cfg = json.loads((out / "calibration.json").read_text())
    if station["status"] != "model_done" or station["source"] not in (
        "gdk",
        "assisted",
        "replay",
    ):
        raise ValueError("no complete run")
    frames = sorted(out.glob("frame-*.png"))
    if len(frames) < 4:
        raise ValueError("insufficient evidence")
    camera = Vision(cfg["K"], cfg["distortion"])
    scenes = [
        camera.read(cv.cvtColor(cv.imread(str(f)), cv.COLOR_BGR2RGB)) for f in frames
    ]
    initial, trays = scenes[0]
    dist = {
        k: float(np.linalg.norm(initial[k]["xy"] - [0, cfg["fixed_base_y_m"]]))
        for k in (10, 11)
    }
    if criterion in ("near", "far") and abs(dist[10] - dist[11]) < 0.012:
        raise ValueError("ambiguous distance")
    k = {
        "blue": 10,
        "orange": 11,
        "near": min(dist, key=dist.get),
        "far": max(dist, key=dist.get),
    }[criterion]
    if any(initial[j]["tray"] is not None for j in [10, 11]):
        raise ValueError("expected two table candidates")
    other = 21 - k
    for o, t in scenes:
        if any(np.linalg.norm(t[j] - trays[j]) > 0.004 for j in t):
            raise ValueError("tray moved")
        if np.linalg.norm(initial[other]["xy"] - o[other]["xy"]) > 0.005:
            raise ValueError("other workpiece moved")
    for o, t in scenes[-2:]:
        for j, d in [(k, 20), (12, 21)]:
            if o[j]["tray"] != d or np.linalg.norm(o[j]["xy"] - t[d]) > 0.026:
                raise ValueError("final camera observations do not match task")
    if station["source"] == "gdk":
        states = [
            json.loads(line) for line in (out / "gdk.jsonl").read_text().splitlines()
        ]
        if not station["operations"] or len(states) < 10:
            raise ValueError("no robot evidence")
        for op in station["operations"]:
            q = np.array(
                [
                    [s["position"][n] for n in cfg["arm_joint_names"]]
                    for s in states
                    if op["start"] <= s["t"] <= op["end"]
                ]
            )
            if (
                len(q) < 10
                or not np.isfinite(q).all()
                or np.max(np.ptp(q, axis=0)) < 0.025
            ):
                raise ValueError("joint motion not confirmed")
    return dict(
        mode=station["source"],
        optical_goal=True,
        frames=len(frames),
        target=k,
        base_distance_m=dist,
        automatic_motion=False,
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("out", type=Path)
    p.add_argument("criterion", choices=["far", "near", "blue", "orange"])
    args = p.parse_args()
    print(json.dumps(verify(args.out, args.criterion), indent=2))
