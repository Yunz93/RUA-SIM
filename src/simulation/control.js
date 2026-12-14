import { pickBinding } from "./resources.js";
import * as T from "three";
import { solve, bases, robots } from "../ui/world.js";
import { trajectory, ends } from "./physics.js";
const V = T.Vector3,
  Q = T.Quaternion,
  scale = 0.3,
  clamp = T.MathUtils.clamp;
const at = (x, y, z) => ({ x, y, z });
const finalTime = ends.at(-1);
const xyz = (p) => [p.x * scale, -p.z * scale, p.y * scale];
const requireValue = (v, why) => {
  if (!v) throw Error(why);
};
export function chainTo(meta, tip) {
  const list = [];
  while (tip !== meta.root) {
    const j = meta.joints.find((j) => j.child === tip);
    requireValue(j, "末端连杆不存在");
    list.unshift(j);
    tip = j.parent;
  }
  return list;
}
// In robot coordinates. Jacobian rows use metres and 0.18 m per radian.
export function fk(chain, tcp, q) {
  const pos = new V(),
    rot = new Q(),
    axes = [];
  for (const j of chain) {
    pos.add(j.offset.clone().applyQuaternion(rot));
    rot.multiply(j.rotation);
    if (j.type === "fixed") continue;
    const slide = j.type === "prismatic",
      axis = j.axis.clone().applyQuaternion(rot);
    axes.push({ axis, slide, pivot: pos.clone() });
    const u = q[axes.length - 1];
    if (slide) pos.addScaledVector(axis, u);
    else rot.multiply(new Q().setFromAxisAngle(j.axis, u));
  }
  pos.add(tcp.clone().applyQuaternion(rot));
  return { pos, rot, axes };
}
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
// Gaussian elimination of the damped normal equations (6 x 6).
function increment(columns, err) {
  const rows = err.map((_, r) => columns.map((c) => c[r]));
  const a = rows.map((u, i) => [
    ...rows.map((v, j) => dot(u, v) + (i === j ? 0.00004 : 0)),
    err[i],
  ]);
  for (let i = 0; i < 6; i++) {
    const pivot = a[i][i];
    for (let j = i; j <= 6; j++) a[i][j] /= pivot;
    for (let k = 0; k < 6; k++)
      if (k !== i) {
        const f = a[k][i];
        for (let j = i; j <= 6; j++) a[k][j] -= a[i][j] * f;
      }
  }
  return columns.map((c) =>
    dot(
      c,
      a.map((row) => row[6]),
    ),
  );
}
export function inverse(chain, active, tcp, goal, seed) {
  let q = seed.slice();
  for (let n = 0; n < 65; n++) {
    const { pos, rot, axes } = fk(chain, tcp, q);
    const dp = goal.clone().sub(pos);
    const angle = rot.angleTo(new Q());
    if (dp.length() < 0.000035 && angle < 0.0003) return q;
    const w = new V(rot.x, rot.y, rot.z)
      .normalize()
      .multiplyScalar((rot.w < 0 ? 1 : -1) * angle * 0.18);
    const columns = axes.map(({ axis, slide, pivot }) =>
      slide
        ? [...axis.toArray(), 0, 0, 0]
        : [
            ...axis.clone().cross(pos.clone().sub(pivot)).toArray(),
            ...axis.multiplyScalar(0.18).toArray(),
          ],
    );
    const dq = increment(columns, [...dp.toArray(), ...w.toArray()]);
    q = active.map((j, i) =>
      clamp(q[i] + clamp(dq[i], -0.25, 0.25), j.min, j.max),
    );
  }
  return null;
}
function vector(a, n, max) {
  requireValue(
    Array.isArray(a) &&
      a.length === n &&
      a.every((x) => Number.isFinite(x) && Math.abs(x) <= max),
    "基座或 TCP 坐标无效",
  );
  return a;
}
export function bindRobot(meta, root, config) {
  const { tip, tcp, base, jaws, opening, order, seed } = config;
  vector(base, 2, 0.645);
  vector(tcp, 3, 1);
  requireValue(
    Math.abs(base[0]) <= 0.525 && Math.abs(base[1]) <= 0.3,
    "基座超出桌面",
  );
  requireValue(
    Number.isFinite(opening) && opening >= 0.01 && opening <= 0.3,
    "夹爪最大开度应为 10～300 mm",
  );
  const chain = chainTo(meta, tip),
    active = chain.filter((j) => j.type !== "fixed");
  requireValue(
    active.length >= 3 && active.length <= 16,
    "请选择含 3～16 个活动关节的末端链",
  );
  requireValue(
    Array.isArray(order) &&
      order.length === active.length &&
      active.every((j, i) => j.name === order[i]),
    "关节映射不匹配，请重新选择末端",
  );
  vector(seed, active.length, 100);
  requireValue(
    active.every(
      (j, i) =>
        j.effort > 0 &&
        j.velocity > 0 &&
        j.min < j.max &&
        j.min <= seed[i] &&
        seed[i] <= j.max,
    ),
    "关节限位或初始值无效",
  );
  requireValue(
    Array.isArray(jaws) &&
      (jaws.length === 0 || (jaws.length === 2 && jaws[0] !== jaws[1])),
    "请选择两个独立指关节或使用虚拟夹爪",
  );
  const offset = new V(...tcp);
  const fingers = jaws.map((name, i) => {
    const j = meta.joints.find((j) => j.name === name),
      sign = i ? 1 : -1;
    requireValue(
      j?.type === "prismatic" && j.parent === tip,
      "指关节必须是末端直接连接的移动关节",
    );
    const dir = j.axis.clone().applyQuaternion(j.rotation).x;
    requireValue(Math.abs(dir) > 0.999, "平行夹爪必须沿末端 X 轴移动");
    const neutral = j.offset.clone().sub(offset);
    requireValue(
      Math.hypot(neutral.y, neutral.z) < 0.001,
      "指关节中心和 TCP 的 Y、Z 偏移不一致",
    );
    const map = (width) => (sign * (width / 2 + 0.009) - neutral.x) / dir;
    requireValue(
      [0, opening].every(
        (w) => map(w) >= j.min - 1e-6 && map(w) <= j.max + 1e-6,
      ),
      "开度超出指关节行程，请检查左右指、TCP 或最大开度",
    );
    return { j, map };
  });
  const tipNode = meta.links.get(tip);
  const pads = fingers.length
    ? []
    : [-1, 1].map((sign) => {
        const mesh = new T.Mesh(
          new T.BoxGeometry(0.018, 0.037, 0.038),
          new T.MeshStandardMaterial({ color: 0x40423e }),
        );
        tipNode.add(mesh);
        return { mesh, sign };
      });
  root.userData.id = "robot";
  root.scale.setScalar(1 / scale);
  root.position.set(base[0] / scale, 0, -base[1] / scale);
  root.rotation.x = -Math.PI / 2;
  root.traverse((m) => {
    if (m.isMesh) m.castShadow = m.receiveShadow = true;
  });
  const solvePose = (p, q) =>
    inverse(chain, active, offset, new V(...xyz(p)).sub(new V(...base, 0)), q);
  const home = { x: 0.41, y: 1.05, z: 0.39 };
  const initial = solvePose(home, seed);
  requireValue(
    initial,
    "初始位不可达，请检查基座、关节初值与末端姿态（需与世界坐标系同向）",
  );
  const obj = {
    id: "arm",
    base: [base[0] / scale, -base[1] / scale],
    opening,
    home,
    root,
    config,
    gapSpeed: fingers.length
      ? Math.min(...fingers.map(({ j }) => 2 * j.velocity))
      : undefined,
    active,
    chain,
    initial,
    names: [...order, ...(jaws.length ? jaws : ["pad_L", "pad_R"])],
    units: [
      ...active.map((j) => (j.type === "prismatic" ? "m" : "rad")),
      "m",
      "m",
    ],
    solvePose,
    feedback(q) {
      const a = q || [...initial, opening / 2, opening / 2];
      active.forEach((j, i) => j.set(a[i]));
      const values = a.slice(0, active.length);
      for (let i = 0; i < 2; i++) {
        const u = a[active.length + i];
        if (fingers.length) {
          const value = fingers[i].map(2 * u);
          fingers[i].j.set(value);
          values.push(value);
        } else {
          pads[i].mesh.position.copy(offset);
          pads[i].mesh.position.x += pads[i].sign * (0.009 + u);
          values.push(u);
        }
      }
      return values;
    },
  };
  obj.feedback();
  return obj;
}
export function groups(type, robot) {
  if (type === "custom") return [robot];
  return bases(type).map((base, i) => ({
    base,
    id:
      type === "2"
        ? ["left_arm", "right_arm"][i]
        : type === "7"
          ? "manipulator"
          : "arm",
    home: type === "2" ? at(i ? 0.65 : -0.65, 0.8, -0.2) : at(0.41, 1.05, 0.39),
    opening: 0.138,
    names: Array.from({ length: robots[type].count }, (_, n) => "J" + (n + 1)),
    units: Array(robots[type].count).fill("rad"),
    reachable: (p) =>
      solve(type, base, p).valid &&
      Math.hypot(p.x - base[0], p.z - base[1]) > 0.48,
  }));
}
// Allow 3 mm clearance per finger. Compare in mm to match the UI.
export function openingCheck(groups, width) {
  const available = Math.max(0, ...groups.map((g) => g.opening * 1000));
  const required = width * scale * 1000 + 6;
  return {
    fits: required <= available + 1e-9,
    required: Math.ceil(required - 1e-9),
    available: Math.floor(available + 1e-9),
  };
}

export class PathError extends Error {
  constructor(message, time) {
    super(message);
    this.time = time;
  }
}

// System 1 receives capabilities, not a robot type. Replanning keeps the locked group.
export function planPick(
  groups,
  objects,
  target,
  dest,
  locked,
  from = 0,
  replan = null,
  prevQ = null,
  lift = undefined,
  reachFraction = undefined,
) {
  requireValue(target && dest, "请选择抓取目标和放置托盘");
  requireValue(
    !groups.some(({ base: [x, z] }) =>
      [target, dest].some(
        (o) =>
          Math.abs(o.x - x) < 0.39 + o.w / 2 &&
          Math.abs(o.z - z) < 0.39 + o.d / 2,
      ),
    ),
    "目标或托盘与底座重叠",
  );
  requireValue(
    !objects.some(
      (o) =>
        o !== target &&
        o !== dest &&
        Math.abs(o.x - dest.x) < (o.w + target.w) / 2 &&
        Math.abs(o.z - dest.z) < (o.d + target.d) / 2,
    ),
    "托盘中心已被占用",
  );
  const start = at(target.x, target.h / 2, target.z);
  const end = at(dest.x, target.h / 2 + 0.144, dest.z);
  const cost = ({ base: [x, z] }) =>
    Math.hypot(x - target.x, z - target.z) + Math.hypot(x - dest.x, z - dest.z);
  const available = groups
    .filter((g) => !locked || locked === g.id)
    .sort((a, b) => cost(a) - cost(b));
  requireValue(available.length, "CAPABILITY_MISSING · 没有可用的执行组");
  const { required, available: maximum } = openingCheck(available, target.w);
  const failures = [];
  for (const group of available) {
    if (!openingCheck([group], target.w).fits) continue;
    const motion = (t) =>
      trajectory(
        t,
        group.home,
        start,
        end,
        target.w,
        replan,
        group.opening / scale,
        lift,
        reachFraction,
      );
    try {
      const command = compilePath(group, from, motion, prevQ, finalTime, {
        firstFault: true,
      });
      return {
        group,
        arm: groups.indexOf(group),
        command,
        binding: pickBinding(groups, group),
      };
    } catch (e) {
      failures.push(e);
    }
  }
  if (!failures.length)
    throw Error(
      `CAPABILITY_MISSING · 夹爪最大开度 ${maximum} mm，需 ${required} mm（含 6 mm 余量）`,
    );
  const other = failures.find((e) => !(e instanceof PathError));
  if (other) throw other;
  // Report the arm that got furthest, retaining the nearer arm on ties.
  throw failures.reduce((best, next) => (next.time > best.time ? next : best));
}
// System 0 compiles named, bounded joint samples. Never extrapolate past the last knot.
export function compilePath(
  group,
  from,
  motion,
  prevQ,
  until,
  { firstFault = false } = {},
) {
  const n = Math.max(8, Math.ceil((until - from) / 0.02)),
    dt = (until - from) / n;
  if (!Number.isFinite(dt) || dt <= 0)
    throw new PathError("无效的轨迹时长", from);
  let worst = null;
  const knots = [];
  let seed = prevQ || group.initial;
  for (let i = 0; i <= n; i++) {
    const time = from + i * dt,
      { p } = motion(time);
    const q = group.solvePose ? group.solvePose(p, seed) : group.reachable(p);
    if (!q)
      throw new PathError(
        "UNREACHABLE · " +
          time.toFixed(2) +
          " 秒处路径不可达，请调整布局或末端",
        time,
      );
    if (group.active) {
      if (i)
        group.active.forEach((j, k) => {
          const delta = Math.abs(q[k] - seed[k]);
          if (!(delta <= j.velocity * dt + (firstFault ? 0.0002 : 1e-9))) {
            // Offline previews report the first failure. A model can use the
            // worst ratio across a reachable segment to choose its new duration.
            if (firstFault)
              throw new PathError(
                "速度超限 · " + j.name + " @ " + time.toFixed(2) + " s",
                time,
              );
            const ratio = delta / dt / j.velocity;
            if (!worst || ratio > worst.ratio)
              worst = {
                ratio,
                time,
                joint: j.name,
                required_velocity: delta / dt,
                max_velocity: j.velocity,
                unit: j.type === "prismatic" ? "m/s" : "rad/s",
              };
          }
        });
      knots.push(q);
      seed = q;
    }
  }
  if (worst) {
    const e = new PathError(
      "速度超限 · " + worst.joint + " @ " + worst.time.toFixed(2) + " s",
      worst.time,
    );
    e.detail = {
      ...worst,
      duration_s: until - from,
      suggested_duration_s: Math.ceil((until - from) * worst.ratio * 105) / 100,
    };
    throw e;
  }
  if (!group.active) return motion;
  return (t) => {
    const f = clamp((t - from) / dt, 0, n),
      i = Math.min(n - 1, Math.floor(f));
    return {
      ...motion(t),
      q: knots[i].map((x, k) => x + (knots[i + 1][k] - x) * (f - i)),
    };
  };
}
