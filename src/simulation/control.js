import * as T from "three";
import { solve } from "../robots/analytic.js";
import { robots } from "../robots/catalog.js";
export { openingCheck, planPick } from "./offline-motion.js";
export { compilePath } from "./trajectory.js";
export { PathError } from "./servo.js";
const V = T.Vector3,
  Q = T.Quaternion,
  scale = 0.3,
  clamp = T.MathUtils.clamp;
const at = (x, y, z) => ({ x, y, z });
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
  const profile = robots[type];
  if (profile.controller === "serial" && robot) return [robot];
  if (profile.controller !== "analytic")
    throw Error("缺少执行组 · " + profile.code);
  return profile.arms.map(({ base, id, home }) => ({
    base,
    id,
    home: at(...home),
    opening: profile.opening,
    names: Array.from({ length: robots[type].count }, (_, n) => "J" + (n + 1)),
    units: Array(robots[type].count).fill("rad"),
    reachable: (p) =>
      solve(type, base, p).valid &&
      Math.hypot(p.x - base[0], p.z - base[1]) > 0.48,
  }));
}
// Allow 3 mm clearance per finger. Compare in mm to match the UI.
