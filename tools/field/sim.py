"""G2 lab plant. SI units, Y-up MuJoCo, work frame (X,-Z,Y)."""

import json
import math
import os
from pathlib import Path

os.environ.setdefault("MUJOCO_GL", "egl")
os.environ.setdefault("MESA_SHADER_CACHE_DISABLE", "true")
import cv2 as cv
import mujoco as mj
import numpy as np

from vision import DICT, REFS, TAGS

G = json.loads(Path(__file__).with_name("g2.json").read_text())


def box(x, y, h, w, d, t, color):
    return f'<geom type="box" pos="{x} {h} {-y}" size="{w / 2} {t / 2} {d / 2}" rgba="{color} 1"/>'


def station(seed, occupied=True):
    rng = np.random.default_rng(seed)
    a, b = rng.permutation([10, 11]).tolist()
    loc = {
        a: (rng.uniform(-0.323, -0.312), rng.uniform(0.178, 0.214)),
        b: (rng.uniform(0.312, 0.323), rng.uniform(0.268, 0.3)),
    }
    if rng.integers(2):
        loc = {k: (-x, y) for k, (x, y) in loc.items()}
    trays = {
        20: (rng.uniform(-0.037, -0.029), rng.uniform(0.23, 0.265)),
        21: (rng.uniform(0.156, 0.163), rng.uniform(0.223, 0.25)),
    }
    if occupied:
        loc[12] = trays[20]
    else:
        loc[12] = trays[21]
    return dict(start=rng.uniform(0.925, 1.02), cubes=loc, trays=trays)


class Plant:
    def __init__(self, seed, occupied=True):
        self.layout = layout = station(seed, occupied)
        assets = {}
        materials = ""

        def tag(n, x, y, z, w):
            nonlocal materials
            a = cv.aruco.generateImageMarker(DICT, n, 180)
            assets[f"m{n}.png"] = cv.imencode(
                ".png",
                cv.cvtColor(
                    cv.copyMakeBorder(a, 24, 24, 24, 24, cv.BORDER_CONSTANT, value=255),
                    cv.COLOR_GRAY2RGB,
                ),
            )[1].tobytes()
            materials += f'<texture type="2d" name="t{n}" file="m{n}.png"/><material name="m{n}" texture="t{n}" emission=".7" specular="0"/>'
            return f'<geom contype="0" conaffinity="0" mass="0" type="box" material="m{n}" pos="{x} {z} {-y}" quat="0.70710678 -0.70710678 0 0" size="{w / 2} {w / 2} .0002"/>'

        world = (
            box(0, 0, -0.065, 1.29, 0.834, 0.13, ".68 .69 .67")
            + '<geom type="plane" pos="0 -.86 0" zaxis="0 1 0" size="3 3 .1"/>'
        )
        for i, (x, y) in REFS.items():
            world += tag(i, x, y, 0.0003, 0.068)
        for i, (x, y) in layout["trays"].items():
            world += box(x, y, 0.00885, 0.168, 0.168, 0.0177, ".35 .36 .37")
            for j in [-1, 1]:
                world += box(
                    x + j * 0.079, y, 0.031, 0.01, 0.168, 0.062, ".46 .48 .5"
                ) + box(x, y + j * 0.079, 0.031, 0.148, 0.01, 0.062, ".46 .48 .5")
            world += tag(i, x, y - 0.13, 0.0003, 0.068)
        world += G["bodies"]
        for i, (x, y) in layout["cubes"].items():
            h = 0.036 + (0.0177 if i == 12 else 0)
            color = {10: ".12 .4 .8", 11: "1 .36 .06", 12: ".08 .68 .36"}[i]
            world += (
                f'<body name="object{i}" pos="{x} {h} {-y}"><freejoint/><geom type="box" mass=".12" size=".036 .036 .036" rgba="{color} 1"/>'
                + tag(i, 0, 0, 0.0363, 0.068)
                + "</body>"
            )
        xml = f"""<mujoco><compiler angle="radian" balanceinertia="true"/><option timestep=".002" gravity="0 -9.81 0" cone="elliptic" impratio="10" integrator="implicitfast"/><default><geom solref=".005 1" solimp=".95 .99 .001" condim="4" friction=".65 .002 .0001"/></default><visual><global offwidth="1280" offheight="800"/><quality offsamples="2"/></visual><asset>{materials}{G["assets"]}</asset><worldbody><camera name="top" pos="0 1.35 .57" xyaxes="1 0 0 0 .46 -.888" fovy="36"/><light pos="0 1.6 0" dir="0 -1 0"/>{world}</worldbody><actuator>{G["actuators"]}</actuator></mujoco>"""
        self.m = m = mj.MjModel.from_xml_string(xml, assets)
        self.d = d = mj.MjData(m)
        d.qpos[:53] = G["neutral"]
        d.qpos[2] = -layout["start"]
        d.ctrl[:] = G["neutral"][7:]
        mj.mj_forward(m, d)
        self.render = mj.Renderer(m, 800, 1280)
        f = 400 / math.tan(math.radians(18))
        self.K = np.array([[f, 0, 639.5], [0, f, 399.5], [0, 0, 1.0]])

    def frame(self):
        if (
            getattr(self, "disturb", False)
            and self.tick == 0
            and getattr(self, "seen", 0) == 2
        ):
            self.phase = "external_push"
            body = self.m.body("object10").id
            self.d.xfrc_applied[body, 0] = 1.6 * np.sign(
                self.d.body("object10").xpos[0]
            )
            self.pause(0.058)
            self.d.xfrc_applied[body, 0] = 0
            self.pause(0.6)
        self.seen = getattr(self, "seen", 0) + 1
        self.render.update_scene(self.d, camera="top")
        return self.render.render()

    def close(self):
        self.render.close()

    def base(self):
        return -float(self.d.qpos[2])

    def configure(self, out, miss=False):
        self.out = out
        self.miss = miss
        self.seq = 0
        self.log = (out / "telemetry.jsonl").open("w")
        self.tick = 0
        self.vlim = np.array(G["speed"])
        self.fingers = {}
        self.wheels = set()
        self.arms = set()
        for k, v in enumerate(self.m.geom_bodyid):
            name = self.m.body(v).name
            if name.startswith("gripper_"):
                self.fingers[k] = name[8]
            if name.startswith("arm_"):
                self.arms.add(k)
            if name.startswith("chassis") and name.endswith("2"):
                self.wheels.add(k)
        self.dock = None
        self.side = ""
        self.evidence = []
        self.phase = "idle"
        self.both = 0

    def step(self, u):
        m, d = self.m, self.d
        if (
            not np.isfinite(u).all()
            or np.max(np.abs(u - d.ctrl) / (self.vlim * 0.002)) > 1.01
        ):
            raise RuntimeError(f"invalid command or speed {self.phase}")
        d.ctrl[:] = u
        d.qfrc_applied[6:52] = d.qfrc_bias[6:52]
        mj.mj_step(m, d)
        self.tick += 1
        if self.tick % 5:
            return
        hits = set()
        tips = set()
        held = set()
        for c in d.contact:
            pair = {c.geom1, c.geom2}
            if pair & self.arms:
                raise RuntimeError("arm collision")
            if 1 in pair:
                hits |= self.wheels & pair
            for k in pair & self.fingers.keys():
                other = (pair - {k}).pop()
                if self.fingers[k] == self.side and m.body(
                    m.geom_bodyid[other]
                ).name.startswith("object"):
                    if not m.body(m.geom_bodyid[k]).name.endswith("link4"):
                        raise RuntimeError("unexpected non-tip contact")
                    tips.add(k)
                    held.add(int(m.geom_bodyid[other]))
                else:
                    raise RuntimeError(
                        f"unexpected gripper contact {self.phase} {other}"
                    )
        if len(held) > 1:
            raise RuntimeError("multiple grasp targets")
        q = d.qpos[:53]
        if (
            not np.isfinite(q).all()
            or (d.time > 0.1 and len(hits) < 3)
            or abs(q[0]) > 0.005
            or abs(q[3:7] @ G["neutral"][3:7]) < math.cos(0.035 / 2)
        ):
            raise RuntimeError("unstable base")
        if self.dock is not None and abs(self.base() - self.dock) > 0.005:
            raise RuntimeError("dock drift")
        limits = m.jnt_range[1:47]
        limited = m.jnt_limited[1:47].astype(bool)
        if np.any(
            ((q[7:] < limits[:, 0] - 0.001) | (q[7:] > limits[:, 1] + 0.001)) & limited
        ):
            raise RuntimeError("joint limit")
        self.both = self.both + 1 if len(tips) == 2 else 0
        if self.tick % 25 == 0:
            rec = dict(
                t=round(d.time, 3),
                move=self.seq,
                phase=self.phase,
                wheels=len(hits),
                pads=len(tips),
                pose=q.tolist(),
                cmd=u.tolist(),
                truth={str(i): d.body("object" + str(i)).xpos.tolist() for i in TAGS},
            )
            self.log.write(json.dumps(rec, separators=(",", ":")) + "\n")

    def ramp(self, phase, idx, path, seconds):
        self.phase = phase
        N = int(np.ceil(seconds / 0.002))
        u = self.d.ctrl.copy()
        for k in range(1, N + 1):
            r = k / N
            w = (r * r * (3 - 2 * r)) * (len(path) - 1)
            j = min(int(w), len(path) - 2)
            u[idx] = path[j] + (path[j + 1] - path[j]) * (w - j)
            self.step(u)

    def move(self, phase, idx, end, minimum=0.3):
        a = self.d.ctrl[idx].copy()
        b = np.asarray(end)
        sec = max(minimum, 2 * np.max(abs(b - a) / self.vlim[idx]))
        self.ramp(phase, idx, np.array([a, b]), sec)

    def pause(self, sec):
        u = self.d.ctrl.copy()
        for _ in range(round(sec / 0.002)):
            self.step(u)

    def transfer(self, src, dst):
        from motion import plan

        self.seq += 1
        side, dock, idx, path = plan(self.m, G, src, dst, self.base())
        self.side = side
        self.both = 0
        self.dock = None
        self.evidence.append(
            dict(
                move=self.seq,
                side=side,
                base_m=self.base(),
                dock_m=dock,
                source_m=src["xy"].tolist(),
                dest_m=dst.tolist(),
                phases=[],
            )
        )
        wheel = np.arange(39, 46, 2)
        u = np.array(G["parked"])
        u[wheel] = self.d.ctrl[wheel] + (self.base() - dock) / G["wheelRadius"]
        u[35] = 0.18 if side == "l" else -0.18
        self.move("dock", slice(None), u, max(1.0, abs(self.base() - dock) / 0.075))
        self.pause(0.28)
        self.dock = dock
        hand = np.arange(idx[-1] + 1, idx[-1] + 9)
        opened = u[hand].copy()
        done = "transported"
        for phase, q, sec in path:
            self.evidence[-1]["phases"].append([phase, round(self.d.time, 3)])
            self.ramp(phase, idx, q, sec)
            if phase == "lower":
                self.pause(0.2)
                if self.miss:
                    self.miss = False
                    self.evidence[-1]["fault"] = "inhibited_closure"
                else:
                    self.move("close", hand, opened * (0.0684 / 0.094), 0.52)
                self.pause(0.24)
                if self.both < 10:
                    self.move("open", hand, opened, 0.46)
                    for p, qr, s in reversed(path[:2]):
                        self.ramp("withdraw", idx, qr[::-1], s)
                    self.move("reset_arm", idx, u[idx], 1.0)
                    done = "no_grip"
                    break
            if phase == "lift" and self.both < 5:
                raise RuntimeError("lost grip")
            if phase == "place":
                self.pause(0.15)
                self.move("open", hand, opened, 0.52)
                self.pause(0.35)
        self.phase = "settle"
        self.pause(1.2)
        self.log.flush()
        self.evidence[-1].update(status=done, end_s=round(self.d.time, 3))
        return done
