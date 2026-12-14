"""Compile a new, limit-checked joint path from measured pick and place poses."""

import mujoco as mj
import numpy as np

from loop import Infeasible as Unreachable


def solve(m, data, body, indices, rot, xyz):
    jap = np.empty((3, m.nv))
    jar = np.empty_like(jap)
    for _ in range(50):
        mj.mj_kinematics(m, data)
        mj.mj_comPos(m, data)
        cur = data.xmat[body].reshape(3, 3)
        pt = data.xpos[body] + 0.139 * cur[:, 2]
        e = np.r_[xyz - pt, np.cross(cur.T, rot.T).sum(axis=0) * 0.5]
        if np.linalg.norm(e) < 0.00008:
            return data.qpos[indices + 7].copy()
        mj.mj_jac(m, data, jap, jar, pt, body)
        J = np.vstack((jap, jar))[:, indices + 6]
        dq = J.T @ np.linalg.solve(J @ J.T + 0.00012 * np.eye(6), e)
        j = m.jnt_range[indices + 1]
        data.qpos[indices + 7] = np.clip(
            data.qpos[indices + 7] + dq / max(1, np.max(abs(dq)) / 0.1),
            j[:, 0] + 0.002,
            j[:, 1] - 0.002,
        )
    raise Unreachable(str(xyz))


def compile_path(m, G, source, dest, base, side):
    idx = np.arange(5, 12) if side == "l" else np.arange(20, 27)
    d = mj.MjData(m)
    d.qpos[:7] = G["neutral"][:7]
    d.qpos[2] = -base
    d.qpos[7:53] = G["parked"]
    mj.mj_forward(m, d)
    body = m.body("gripper_" + side + "_base_link").id
    rot = d.xmat[body].reshape(3, 3).copy()
    home = d.xpos[body] + 0.139 * rot[:, 2]
    a = np.array([source["xy"][0], 0.036 + source["z"], -source["xy"][1]])
    b = np.array([dest[0], 0.036 + 0.0177 + 0.008, -dest[1]])
    via = lambda p: np.array([p[0], 0.194, p[2]])
    steps = []
    q0 = d.qpos[idx + 7].copy()
    prev = home
    for phase, end in [
        ("align", via(a)),
        ("lower", a),
        ("lift", via(a)),
        ("carry", via(b)),
        ("place", b),
        ("clear", via(b)),
        ("return", home),
    ]:
        n = max(3, int(np.ceil(np.linalg.norm(prev - end) / 0.01)))
        q = np.array(
            [q0]
            + [
                solve(m, d, body, idx, rot, p)
                for p in np.linspace(prev, end, n + 1)[1:]
            ]
        )
        seconds = max(
            0.28,
            np.linalg.norm(prev - end)
            / (0.09 if phase in ("place", "lower") else 0.15),
            1.6
            * n
            * np.max(abs(np.diff(q, axis=0)) / np.array(G["speed"])[idx])
            / 0.62,
        )
        if seconds > 6:
            raise Unreachable("speed bound")
        steps.append((phase, q, seconds))
        prev = end
        q0 = q[-1]
    # Return redundant arm to its reference with a bounded joint-space move.
    home_q = np.array(G["parked"])[idx]
    steps.append(
        (
            "rest",
            np.array([q0, home_q]),
            max(0.4, 3 * np.max(abs(q0 - home_q) / np.array(G["speed"])[idx])),
        )
    )
    return idx, steps


def plan(m, G, source, dest, base):
    preferred = np.mean([source["xy"][1], dest[1]]) + 0.57
    options = np.arange(0.746, 0.871, 0.012)
    for dock in sorted(options, key=lambda b: abs(preferred - b) + 0.2 * abs(base - b)):
        for side in ["l", "r"] if source["xy"][0] + dest[0] > 0 else ["r", "l"]:
            try:
                idx, steps = compile_path(m, G, source, dest, dock, side)
                return side, dock, idx, steps
            except Unreachable:
                pass
    raise Unreachable("no feasible arm / docking pose")
