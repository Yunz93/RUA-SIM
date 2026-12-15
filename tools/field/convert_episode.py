"""Convert a RUA SIM episode to HDF5. Install h5py in the converter environment."""
import argparse
import base64
import json
from pathlib import Path

import h5py
import numpy as np


def convert(source, output):
    episode = json.loads(source.read_text(encoding="utf-8"))
    if episode.get("schema") != "rua.episode/1" or not episode.get("steps"):
        raise ValueError("Expected a nonempty rua.episode/1 recording")
    steps = episode["steps"]
    frames = episode.get("frames_jpeg", [])
    ids = [o["id"] for o in steps[0]["obs"]["objects"]]
    with h5py.File(output, "x") as f:
        f.attrs["schema"] = episode["schema"]
        f.attrs["meta"] = json.dumps(episode["meta"], ensure_ascii=False)
        f.attrs["object_ids"] = json.dumps(ids)
        f["t_s"] = [s["t_s"] for s in steps]
        for section in ["action", "obs"]:
            for field in steps[0][section]:
                if field != "objects":
                    f[f"{section}/{field}"] = [s[section][field] for s in steps]
        for field in ["xyz_m", "quat"]:
            f[f"obs/objects/{field}"] = [
                [o[field] for o in s["obs"]["objects"]] for s in steps
            ]
        inputs = episode.get("inputs_100hz") or [s["input"] for s in steps]
        for side in ["left", "right"]:
            for field in ["motion", "closed","turn"]:
                f[f"inputs_100hz/{side}/{field}"] = [s[side][field] for s in inputs]
        if frames:
            f["camera/frame_index"] = [v["frame_index"] for v in frames]
            f["camera/calibration"] = [json.dumps(v["calibration"]) for v in frames]
            images = f.create_dataset("camera/jpeg", (len(frames),), dtype=h5py.vlen_dtype(np.dtype("uint8")))
            for i, frame in enumerate(frames):
                raw = base64.b64decode(frame["image"].split(",", 1)[1], validate=True)
                images[i] = np.frombuffer(raw, dtype=np.uint8)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path, nargs="?")
    args = parser.parse_args()
    convert(args.source, args.output or args.source.with_suffix(".h5"))
