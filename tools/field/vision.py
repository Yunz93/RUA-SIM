import cv2 as cv
import numpy as np

DICT = cv.aruco.getPredefinedDictionary(cv.aruco.DICT_4X4_50)
REFS = {1: (-0.49, -0.22), 2: (0.49, -0.22), 3: (0.49, 0.29), 4: (-0.49, 0.29)}
TAGS = {10: "blue", 11: "orange", 12: "green"}
TRAYS = {20: "gray", 21: "buffer"}


class Vision:
    """All positions estimated solely from RGB and calibration, never a physics handle."""

    def __init__(self, K, dist=None):
        self.K = np.asarray(K, float)
        self.dist = np.asarray(dist if dist is not None else [0.0] * 5, float)
        p = cv.aruco.DetectorParameters()
        p.cornerRefinementMethod = cv.aruco.CORNER_REFINE_SUBPIX
        self.detector = cv.aruco.ArucoDetector(DICT, p)

    def read(self, rgb):
        corners, ids, _ = self.detector.detectMarkers(
            cv.cvtColor(rgb, cv.COLOR_RGB2GRAY)
        )
        if ids is None or len(set(ids.flatten())) != len(ids):
            raise ValueError("missing or duplicate tags")
        xy = {int(k): v[0].mean(0) for k, v in zip(ids.flatten(), corners)}
        if not (REFS.keys() | TRAYS.keys() | TAGS.keys()) == xy.keys():
            raise ValueError(f"incomplete workcell: {sorted(xy)}")
        world = np.array([[x, y, 0.0005] for x, y in REFS.values()])
        points = np.array([xy[i] for i in REFS], float)
        ok, r, t = cv.solvePnP(
            world, points, self.K, self.dist, flags=cv.SOLVEPNP_ITERATIVE
        )
        R = cv.Rodrigues(r)[0].T
        origin = -R @ t.ravel()
        rms = np.sqrt(
            np.mean(
                (
                    cv.projectPoints(world, r, t, self.K, self.dist)[0].reshape(-1, 2)
                    - points
                )
                ** 2
            )
        )
        if not (ok and 0.65 < origin[2] < 2.2 and rms < 1.5):
            raise ValueError("bad calibration")

        def project(i, h):
            ray = (
                R
                @ np.r_[
                    cv.undistortPoints(
                        xy[i].reshape(1, 1, 2), self.K, self.dist
                    ).ravel(),
                    1,
                ]
            )
            return (origin + ray * ((h - origin[2]) / ray[2]))[:2]

        trays = {i: project(i, 0.0005) + [0, 0.13] for i in TRAYS}
        objects = {}
        for i in TAGS:
            hit = [
                k
                for k, v in trays.items()
                if np.linalg.norm(project(i, 0.0902) - v) < 0.065
            ]
            if len(hit) > 1:
                raise ValueError("tray association ambiguous")
            z = 0.0177 if hit else 0.0
            pos = project(i, 0.0725 + z)
            if np.max(np.abs(pos)) > 0.49:
                raise ValueError("outside workcell")
            objects[i] = dict(xy=pos, z=z, tray=hit[0] if hit else None)
        return objects, trays
