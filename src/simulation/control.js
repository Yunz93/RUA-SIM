import { inverse } from "../runtime/kernel.ts";
export { inverse };
import * as T from "three";
import { solve } from "../robots/analytic.js";
import { robots } from "../robots/catalog.js";
export { openingCheck, planPick } from "./offline-motion.js";
export { compilePath } from "./trajectory.js";
export { PathError } from "./servo.js";
const V = T.Vector3,
  Q = T.Quaternion,
  scale = 0.3;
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
    !active.some((j) => j.mimic),
    "末端运动链暂不支持 mimic 关节，请将末端设在联动夹爪之前",
  );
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
    "请选择两个不同的指关节或使用虚拟夹爪",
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
  const follower = fingers.findIndex(({ j }) => j.driver);
  if (follower >= 0) {
    const dependent = fingers[follower];
    const driver = fingers[1 - follower];
    const joint = dependent.j.driver;
    requireValue(
      joint.joint === driver.j &&
        [0, opening].every(
          (width) =>
            Math.abs(
              dependent.map(width) -
                (driver.map(width) * joint.ratio + joint.offset),
            ) <= 1e-6,
        ),
      "mimic 限制与平行夹爪行程不匹配，请检查倍率、偏移及左右指",
    );
  }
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
  const yawOnly = active.length < 6;
  const solvePose = (p, q, rot) =>
    inverse(
      chain,
      active,
      offset,
      new V(...xyz(p)).sub(new V(...base, 0)),
      q,
      rot ?? (yawOnly ? [0, 0, 0, 1] : undefined),
      yawOnly,
    );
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
    coupledJaws: follower >= 0,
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
    orientation_control: active.every((j) => j.type === "prismatic")
      ? "fixed"
      : yawOnly
        ? "yaw"
        : "full",
    measuredRotation: (q) => fk(chain, offset, q).rot,
    feedback(q) {
      const a = q || [...initial, opening / 2, opening / 2];
      active.forEach((j, i) => j.set(a[i]));
      const values = a.slice(0, active.length);
      if (follower >= 0) {
        const index = 1 - follower;
        fingers[index].j.set(fingers[index].map(2 * a[active.length + index]));
        return [...values, ...fingers.map(({ j }) => j.value)];
      }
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
    orientation_control: "yaw",
    opening: profile.opening,
    names: Array.from({ length: robots[type].count }, (_, n) => "J" + (n + 1)),
    units: Array(robots[type].count).fill("rad"),
    reachable: (p) =>
      solve(type, base, p).valid &&
      Math.hypot(p.x - base[0], p.z - base[1]) > 0.48,
  }));
}
// Allow 3 mm clearance per finger. Compare in mm to match the UI.
