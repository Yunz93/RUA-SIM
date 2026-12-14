import json
import math
import shutil
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np

from brain import decide
from field_station import state
from score import evaluate
from verify_camera import verify
from vision import Vision


class Acceptance(unittest.TestCase):
    def test_consistency_guard(self):
        from loop import guard

        seen = {10: {"tray": None}, 11: {"tray": None}, 12: {"tray": 20}}
        self.assertTrue(guard((10, 20), ("move", 10, 21), seen))
        self.assertTrue(guard((10, 20), ("move", 11, 21), seen))
        self.assertTrue(guard((10, 20), ("done",), seen))
        self.assertFalse(guard((10, 20), ("move", 12, 21), seen))
        seen[12]["tray"] = 21
        self.assertFalse(guard((10, 20), ("move", 10, 20), seen))
        seen[10]["tray"] = 20
        self.assertFalse(guard((10, 20), ("done",), seen))

    def test_gdk(self):
        s = SimpleNamespace(name=["a", "b"], position=[0.0, 0.1], error_code=[0, 0])
        self.assertEqual(state(s), {"a": 0.0, "b": 0.1})
        for k, v in [
            ("error_code", [1, 0]),
            ("position", [float("nan"), 0.1]),
            ("name", ["b", "b"]),
        ]:
            with patch.object(s, k, v), self.assertRaises(RuntimeError):
                state(s)

    def test_bad_scene(self):
        v = Vision(np.eye(3))
        with self.assertRaises(ValueError):
            v.read(np.zeros((240, 320, 3), np.uint8))

    def test_reject_invalid_reply(self):
        for raw in ['{"choice":"x","q":[1]}', '{"choice":"w"}', "invalid"]:
            response = SimpleNamespace(
                status_code=200,
                json=lambda: {"choices": [{"message": {"content": raw}}]},
            )
            with (
                patch.dict(
                    "os.environ", EL_MODEL="test", EL_CHAT_URL="http://localhost:1234"
                ),
                patch("requests.post", return_value=response),
                self.assertRaises(ValueError),
            ):
                decide("choose", None, None, {"x": "x"}, lambda *_: None)

    @unittest.skipUnless((Path(__file__).parent / "rua-results/scores.json").is_file(), "requires a local run")
    def test_recheck_saved_physics(self):
        folder = Path(__file__).parent / "rua-results"
        scores = json.loads((folder / "scores.json").read_text())
        for i, s in enumerate(scores):
            self.assertEqual(
                evaluate(folder / str(i), s["criterion"])["passed"], s["passed"]
            )

    @unittest.skipUnless((Path(__file__).parent / "rua-results/scores.json").is_file(), "requires a local run")
    def test_rgb_replay(self):
        root = Path(__file__).parent / "rua-results"
        scores = json.loads((root / "scores.json").read_text())
        i = next(
            i
            for i, s in enumerate(scores)
            if s["passed"] and s["criterion"] in ["blue", "orange"]
        )
        src = root / str(i)
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d)
            for f in src.glob("frame-*.png"):
                shutil.copy(f, folder)
            a = 400 / math.tan(math.radians(18))
            (folder / "calibration.json").write_text(
                json.dumps(
                    dict(
                        K=[[a, 0, 639.5], [0, a, 399.5], [0, 0, 1]],
                        distortion=[0] * 5,
                        fixed_base_y_m=json.loads((src / "plant.json").read_text())[
                            "layout"
                        ]["start"],
                    )
                )
            )
            (folder / "station.json").write_text(
                json.dumps(dict(source="replay", status="model_done"))
            )
            self.assertTrue(verify(folder, scores[i]["criterion"])["optical_goal"])
            with self.assertRaises(ValueError):
                verify(folder, "orange" if scores[i]["criterion"] == "blue" else "blue")
            shutil.copy(folder / "frame-00.png", sorted(folder.glob("frame-*.png"))[-1])
            with self.assertRaises(ValueError):
                verify(folder, scores[i]["criterion"])


if __name__ == "__main__":
    unittest.main()
