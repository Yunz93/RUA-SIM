import { directServo } from "../runtime/servo.ts";
import { robots } from "../robots/catalog.js";
// Kinematic tree derived from AgiBot's G2 crs / Omnipicker Xacro (see assets/g2/NOTICE.md).
import model from "../../assets/g2/model.json" with { type: "json" };
import * as T from "three";
import { fk, inverse, chainTo } from "./control.js";
import { planPick } from "./offline-motion.js";
import { PathError } from "./servo.js";
const V = T.Vector3,
  Q = T.Quaternion;
const around = (axis, angle) => new Q().setFromAxisAngle(new V(...axis), angle);
export const dock = 0.825,
  level = -0.82,
  approach = 0.155;
export const rootRotation = around([0, 0, 1], -Math.PI / 2);
export const tree = model.joints.map((j) => ({
  ...j,
  offset: new V(...j.pos),
  rotation: new Q(...j.quat),
  axis: new V(...(j.axis || [0, 0, 0])),
  min: j.lower,
  max: j.upper,
}));
export const links = model.links,
  g2Source = model.source,
  collisionMeshes = model.meshes;
export const wheelRadius =
  links.chassis_lwheel_front_link2.collisions[0].size[0];
const assets = collisionMeshes
  .map(
    ({ id, vertices }) => `<mesh name="${id}" vertex="${vertices.join(" ")}"/>`,
  )
  .join("");
const posture = [-0.32, 0.7, -0.38, 0, 0];
export function makeGroup(side, sign, seed, pose = posture) {
  const handed = side === "l" ? 1 : -1;
  const baseChain = chainTo(
    { root: "base_link", joints: tree },
    "gripper_" + side + "_base_link",
  );
  const chain = [
    { type: "fixed", offset: new V(0, dock, level), rotation: rootRotation },
    ...baseChain.map((j) =>
      j.name.includes("body_joint")
        ? {
            ...j,
            type: "fixed",
            rotation: j.rotation
              .clone()
              .multiply(
                around(j.axis.toArray(), pose[Number(j.name.at(-1)) - 1]),
              ),
          }
        : j,
    ),
  ];
  // A frame aligned with the world axes at the upright grasp pose.
  const toolRotation = new Q().setFromRotationMatrix(
    new T.Matrix4().makeBasis(
      new V(0, sign, 0),
      new V(sign, 0, 0),
      new V(0, 0, -1),
    ),
  );
  chain.push({
    type: "fixed",
    offset: new V(0, 0, 0.139),
    rotation: toolRotation.clone().invert(),
  });
  const active = chain.filter((j) => j.type !== "fixed");
  const solvePose = (p, q, rot) =>
    inverse(
      chain,
      active,
      new V(),
      new V(p.x * 0.3, -p.z * 0.3, p.y * 0.3),
      q,
      rot,
    );
  const home = { x: (handed * 0.34) / 0.3, y: 0.21 / 0.3, z: -0.29 / 0.3 };
  // Preserve the parked joint angles while moving the torso during docking.
  const initial = pose === posture ? solvePose(home, seed) : seed;
  if (pose !== posture) {
    const { pos } = fk(chain, new V(), initial);
    home.x = pos.x / 0.3;
    home.y = pos.z / 0.3;
    home.z = -pos.y / 0.3;
  }
  return {
    posture: pose,
    // Peak derivative of cubic smoothstep is 1.5.
    minDock:
      Math.ceil(
        150 *
          Math.max(
            ...pose.map(
              (v, i) =>
                Math.abs(v - neutral[i]) /
                tree.find((j) => j.name.endsWith("body_joint" + (i + 1)))
                  .velocity,
            ),
            ...tree
              .filter(
                (j) => j.child.startsWith("chassis") && j.child.endsWith("2"),
              )
              .map((j) => approach / wheelRadius / j.velocity),
            0.44 / tree.find((j) => j.child === "head_link3").velocity,
            0.23 / tree.find((j) => j.child === "head_link1").velocity,
          ),
      ) / 100,
    gapSpeed:
      0.144 *
      tree.find((j) => j.name.endsWith("gripper_" + side + "_inner_joint1"))
        .velocity,
    orientation_control: "full",
    measuredRotation(body) {
      const q = baseChain
        .filter((j) => j.type !== "fixed")
        .map((j) => body[7 + jointNames.indexOf(j.name)]);
      return around([1, 0, 0], Math.PI / 2)
        .multiply(new Q(body[4], body[5], body[6], body[3]))
        .multiply(fk(baseChain, new V(), q).rot)
        .multiply(toolRotation.clone().invert());
    },
    measure(body) {
      const q = baseChain
        .filter((j) => j.type !== "fixed")
        .map((j) => body[7 + jointNames.indexOf(j.name)]);
      const { pos } = fk(baseChain, new V(0, 0, 0.139), q);
      pos.applyQuaternion(new Q(body[4], body[5], body[6], body[3]));
      return [body[0] + pos.x, -body[2] - pos.z, body[1] + pos.y].map(
        (x) => +x.toFixed(6),
      );
    },
    id: side === "l" ? "left_arm" : "right_arm",
    side,
    sign,
    base: [handed * 0.81, -2.4],
    opening: 0.094,
    chain,
    active,
    home,
    initial,
    solvePose,
    indices: active.map((j) => jointNames.indexOf(j.name)),
    names: active.map((j) => j.name),
    units: active.map(() => "rad"),
  };
}
export function g2Groups() {
  return [1, -1].map((h) => {
    const g = makeGroup(h > 0 ? "l" : "r", h, [
      -0.49 * h,
      -0.52,
      0.71 * h,
      -1.731,
      -0.39 * h,
      0.537,
      -1.22 * h,
    ]);
    if (!g.initial) throw Error("G2 待机姿态不可达");
    return {
      ...g,
      whole: true,
      driver: wholeDynamics,
      resources: robots.g2.resources,
      requires: robots.g2.requires,
    };
  });
}
export function forwardGroups(groups) {
  const forward = [-0.31, 0.75, -0.44, 0, 0];
  return groups.map((g) => ({
    ...g,
    ...makeGroup(g.side, g.sign, g.initial, forward),
  }));
}
// Only change torso posture before docking. Subsequent plans use the same groups.
export function planStation(groups, objects, target, tray) {
  try {
    return { groups, plan: planPick(groups, objects, target, tray) };
  } catch (original) {
    if (!(original instanceof PathError)) throw original;
    const adjusted = forwardGroups(groups);
    try {
      return {
        groups: adjusted,
        plan: planPick(adjusted, objects, target, tray),
      };
    } catch (e) {
      if (!(e instanceof PathError)) throw e;
      throw original;
    }
  }
}
const quat = ([x, y, z, w]) => [w, x, y, z].join(" ");
const rootQ = around([1, 0, 0], -Math.PI / 2).multiply(rootRotation);
export const startPosition = [0, level, -dock - approach, ...rootQ.toArray()];
export const startQ = [
  ...startPosition.slice(0, 3),
  rootQ.w,
  rootQ.x,
  rootQ.y,
  rootQ.z,
];
const smooth = (u) => u * u * (3 - 2 * u);
const neutral = posture.map((x, i) => (i === 1 ? 0.125 : x * 0.175));
const clip = (x) => Math.min(1, Math.max(0, x));

const kind = (j) =>
  j.child.startsWith("chassis")
    ? j.child.endsWith("2")
      ? "drive"
      : "steer"
    : j.child.split("_")[0];
const ordered = [];
function visit(parent) {
  for (const j of tree.filter((j) => j.parent === parent)) {
    if (j.type !== "fixed") ordered.push(j);
    visit(j.child);
  }
}
visit("base_link");
export const jointNames = ordered.map((j) => j.name);
const KIND_OTHER = 0,
  KIND_BODY = 1,
  KIND_DRIVE = 2,
  KIND_STEER = 3,
  KIND_HEAD = 4,
  KIND_ARM = 5,
  KIND_GRIPPER = 6;
const orderedMeta = ordered.map((j) => {
  const k = kind(j);
  const code =
    k === "body"
      ? KIND_BODY
      : k === "drive"
        ? KIND_DRIVE
        : k === "steer"
          ? KIND_STEER
          : k === "head"
            ? KIND_HEAD
            : k === "arm"
              ? KIND_ARM
              : k === "gripper"
                ? KIND_GRIPPER
                : KIND_OTHER;
  return {
    code,
    subIndex: Number(j.child.at(-1)) - 1,
    gripperSide: j.child.startsWith("gripper_l")
      ? "l"
      : j.child.startsWith("gripper_r")
        ? "r"
        : "",
    ratio: j.ratio ?? 1,
    mimicOffset: j.mimicOffset ?? 0,
    name: j.name,
  };
});
const params = {
  drive: [85, 4, 0.002],
  steer: [700, 15, 0.015],
  head: [320, 8, 0.02],
  body: [21000, 880, 0.15],
  arm: [5100, 95, 0.055],
  gripper: [34, 0.76, 0.004],
};
export function bodyProgram(group, other) {
  const lookup = Object.fromEntries(
    [group, other].flatMap((g) =>
      g.names.map((name, i) => [name, g.initial[i]]),
    ),
  );
  const armIndices = group.names.map((name) => jointNames.indexOf(name));
  const armDefaults = orderedMeta.map((m) => lookup[m.name] ?? 0);
  const side = group.side;
  const dual = group.dual;
  const channels = dual?.flatMap((g) => g.names);
  // Each actuator reads a named input channel, with affine calibration.
  // Encode the map only when binding a new arm or posture.
  const mapping = Float64Array.from(
    orderedMeta.flatMap((m, idx) => {
      const k = armIndices.indexOf(idx);
      if (dual && m.code === KIND_ARM)
        return [6 + channels.indexOf(m.name), 1, 0];
      if (dual && m.code === KIND_GRIPPER)
        return [m.gripperSide === "l" ? 4 : 5, -m.ratio, m.mimicOffset];
      if (k >= 0) return [5 + k, 1, 0];
      switch (m.code) {
        case KIND_BODY:
          return [
            0,
            group.posture[m.subIndex] - neutral[m.subIndex],
            neutral[m.subIndex],
          ];
        case KIND_DRIVE:
          return [1, 1, 0];
        case KIND_HEAD:
          return m.subIndex === 0
            ? [2, 1, 0]
            : m.subIndex === 2
              ? [3, 1, 0]
              : [0, 0, 0];
        case KIND_GRIPPER:
          return m.gripperSide === side
            ? [4, -m.ratio, m.mimicOffset]
            : [0, 0, m.mimicOffset - (0.094 / 0.144) * m.ratio];
        case KIND_ARM:
          return [0, 0, armDefaults[idx]];
        default:
          return [0, 0, 0];
      }
    }),
  );
  function sample(t, q, width, out, arms) {
    if (q?.length !== armIndices.length)
      throw new PathError("整机伺服指令无效", t);
    const rig = group.rig;
    const gaze = rig?.gazeAt?.(t) ?? rig?.gaze;
    const withdrawing = rig?.withdraw !== undefined && t >= rig.withdraw;
    const u = withdrawing
        ? 1 - clip((t - rig.withdraw) / rig.reverseSeconds)
        : rig?.atHome
          ? 0
          : clip(
              (t - (rig?.dockStart ?? 0)) /
                (rig?.dockSeconds ?? group.dockSeconds ?? 1),
            ),
      v = smooth(u),
      head = group.sign;
    const hand = Math.min(0.77, Math.max(0, (width * 0.3) / 0.144));
    const headPan = gaze
      ? gaze.pan * (withdrawing ? v : 1)
      : head *
        0.23 *
        (group.dockSeconds ? 1 : 1 - smooth(clip((t - 4.2) / 3.1))) *
        v;
    const headTilt = gaze ? gaze.tilt * (withdrawing ? v : 1) : 0.44 * v;
    const driveVal = (v * approach) / wheelRadius;
    out.set([v, driveVal, headPan, headTilt, hand]);
    if (dual) {
      for (const [i, g] of dual.entries()) {
        const target = arms?.[i];
        out[4 + i] = target
          ? Math.min(0.77, (target.width * 0.3) / 0.144)
          : g.opening / 0.144;
        out.set(target?.q ?? g.initial, 6 + 7 * i);
      }
    } else out.set(q, 5);
  }
  const program = {
    inputs: dual ? 20 : 5 + armIndices.length,
    mapping,
    sample,
  };
  return { command: directServo(program), armIndices, program };
}
export function wholeDynamics(group, friction) {
  let other = g2Groups().find((g) => g.side !== group.side);
  let { command, armIndices, program } = bodyProgram(group, other);
  let active = group;
  const servos = [],
    wheels = [],
    tips = { l: [], r: [] },
    armGeoms = [],
    geomNames = [];
  let geom = 0;
  function body(name, j) {
    const link = links[name];
    const local = j ? j.pos.join(" ") : startQ.slice(0, 3).join(" ");
    let xml =
      '<body name="' +
      name +
      '" pos="' +
      local +
      '" quat="' +
      quat(j ? j.quat : rootQ.toArray()) +
      '">';
    if (!j) xml += "<freejoint/>";
    if (link.mass)
      xml +=
        '<inertial pos="' +
        link.com.join(" ") +
        '" mass="' +
        link.mass +
        '" fullinertia="' +
        link.inertia.join(" ") +
        '"/>';
    if (j && j.type !== "fixed") {
      const [kp, kv, armature] = params[kind(j)];
      xml +=
        '<joint name="' +
        j.name +
        '" axis="' +
        j.axis.toArray().join(" ") +
        '" armature="' +
        armature +
        '" ' +
        (j.type === "continuous" ? "" : 'range="' + j.min + " " + j.max + '"') +
        "/>";
      servos.push(
        '<position joint="' +
          j.name +
          '" kp="' +
          kp +
          '" kv="' +
          kv +
          '" forcerange="-' +
          j.effort +
          " " +
          j.effort +
          '"/>',
      );
    }
    function shape(spec, collision = 'contype="2" conaffinity="1"') {
      xml += "<geom " + spec + " " + collision + "/>";
      geomNames.push(name);
      return geom++;
    }
    for (const c of link.collisions) {
      const wheel = j && kind(j) === "drive",
        arm = name.startsWith("arm_"),
        finger = name.startsWith("gripper_") && name.endsWith("link4");
      const geometry =
        c.type === "mesh" ? `mesh="${c.mesh}"` : `size="${c.size.join(" ")}"`;
      const contact = wheel
        ? 'friction="1.35 .002 .0001" condim="3" solref=".012 1" solimp=".85 .95 .001" priority="3"'
        : finger
          ? `priority="2" friction="${friction} .003 .0003"`
          : "";
      const id = shape(
        `type="${c.type}" ${geometry} pos="${c.pos.join(" ")}" quat="${quat(c.quat)}" ${contact}`,
        !arm
          ? undefined
          : name.startsWith("arm_l_")
            ? 'contype="4" conaffinity="9"'
            : 'contype="8" conaffinity="5"',
      );
      if (wheel) wheels.push(id);
      if (arm) armGeoms.push(id);
      if (finger) tips[name.startsWith("gripper_l") ? "l" : "r"].push(id);
    }
    for (const next of tree.filter((k) => k.parent === name))
      xml += body(next.child, next);
    return xml + "</body>";
  }
  const bodies = body("base_link");
  const wheelSet = new Set(wheels);
  const armGeomSet = new Set(armGeoms);
  const rootQInv = rootQ.clone().invert();
  const identityQ = new Q();
  const scratchQ = new Q();
  const hitWheels = new Set();
  const init = Array.from(command(0, group.initial, group.opening / 0.3));

  const neutralPose = [...startQ, ...init];
  function drive(data, t, gap, q, arms) {
    const cmd = group.manual ? group.manual(t) : command(t, q, gap, arms),
      u = data.ctrl,
      bias = data.qfrc_bias;
    if (cmd.length !== ordered.length)
      throw new PathError("整机伺服指令无效", t);
    for (let i = 0; i < cmd.length; i++) {
      if (!Number.isFinite(cmd[i])) throw new PathError("整机伺服指令无效", t);
    }
    u.set(cmd);
    data.qfrc_applied.set(bias.subarray(6, 6 + cmd.length), 6);
  }
  const baseIndex = (n) => n - geom;
  const steeringIndex = ordered.findIndex((j) => kind(j) === "steer");
  let supportLossSamples = 0;
  let wheelCount = 0,
    minWheels = 4,
    dockError = 0,
    peakTilt = 0,
    armCollision = false,
    limitExcess = 0;
  function orientationTilt(q) {
    return scratchQ
      .set(q[4], q[5], q[6], q[3])
      .multiply(rootQInv)
      .angleTo(identityQ);
  }
  function feedback(q) {
    const body = Array.from(q.slice(0, 7 + ordered.length));
    const tilt = orientationTilt(q);
    const err = Math.hypot(body[0], -body[2] - dock);
    return {
      body,
      base_xyz_m: [body[0], -body[2], body[1]],
      docking_error_m: err,
      orientation_error_rad: tilt,
      wheels: wheelCount,
      minWheels,
      dockError,
      peakTilt,
      armCollision,
      limitExcess,
    };
  }
  function evaluateContacts(t, q) {
    wheelCount = hitWheels.size;
    // During manual steering the contact solver can drop wheel contacts
    // for 1–3 samples. Preserve the raw reading and latch a persistent loss.
    const steering = group.manual && Math.abs(q[7 + steeringIndex]) > 0.01;
    supportLossSamples = t > 0.1 && wheelCount < 3 ? supportLossSamples + 1 : 0;
    if (t > 0.1 && (!steering || supportLossSamples >= 4 || wheelCount >= 3))
      minWheels = Math.min(minWheels, wheelCount);
    const bodyLen = 7 + ordered.length;
    for (let i = 0; i < bodyLen; i++) {
      if (!Number.isFinite(q[i])) return "整机反馈缺失";
    }
    const tilt = orientationTilt(q);
    const err = Math.hypot(q[0], -q[2] - dock);
    peakTilt = Math.max(peakTilt, tilt);
    if (
      !group.manual &&
      !group.rig?.atHome &&
      !(group.rig?.withdraw <= t) &&
      t >=
        (group.rig?.dockStart ?? 0) +
          (group.rig?.dockSeconds
            ? group.rig.dockSeconds + 0.4
            : group.dockSeconds
              ? group.dockSeconds + 0.4
              : 2.8)
    )
      dockError = Math.max(dockError, err);
    for (let i = 0; i < ordered.length; i++) {
      const j = ordered[i];
      if (j.type !== "continuous") {
        const v = q[i + 7];
        if (v - j.max > limitExcess) limitExcess = v - j.max;
        if (j.min - v > limitExcess) limitExcess = j.min - v;
      }
    }
    if (peakTilt > 0.035 || minWheels < 3) return "底盘姿态或支撑轮异常";
    if (dockError > 0.005) return "停靠误差超过 5 mm";
    if (armCollision) return "臂身碰撞";
    if (limitExcess > 0.001) return "关节限位超差";
    return "";
  }
  return {
    bodies,
    assets,
    geomCount: geom,
    geomNames,
    actuators: servos.join(""),
    neutralPose,
    drive,
    get program() {
      return group.manual ? null : program;
    },
    get armIndices() {
      return armIndices;
    },
    select(next) {
      if (active.id === next.id && active.posture === next.posture) return;
      if (active.side !== next.side) other = active;
      active = {
        ...next,
        dual: group.dual,
        rig: group.rig,
        dockSeconds: group.dockSeconds,
      };
      ({ command, armIndices, program } = bodyProgram(active, other));
    },
    feedback,
    index(n, side = active.side) {
      return tips[side].map((id) => baseIndex(n) + id);
    },
    checkPairs(pairs, n, t, baseId, floorId, q) {
      const base = baseIndex(baseId);
      hitWheels.clear();
      for (let i = 0; i < n; i++) {
        const a = pairs[i * 2],
          b = pairs[i * 2 + 1];
        const id = (a === floorId ? b : b === floorId ? a : -1) - base;
        if (wheelSet.has(id)) hitWheels.add(id);
        if (armGeomSet.has(a - base) || armGeomSet.has(b - base))
          armCollision = true;
      }
      return evaluateContacts(t, q);
    },
    check(c, n, t, baseId, floorId, q) {
      const base = baseIndex(baseId);
      hitWheels.clear();
      for (let i = 0; i < n; i++) {
        const p = c.get(i);
        let a, b;
        try {
          a = p.geom1;
          b = p.geom2;
        } finally {
          p.delete();
        }
        const id = (a === floorId ? b : b === floorId ? a : -1) - base;
        if (wheelSet.has(id)) hitWheels.add(id);
        if (armGeomSet.has(a - base) || armGeomSet.has(b - base))
          armCollision = true;
      }
      return evaluateContacts(t, q);
    },
  };
}
export const controlled = ordered.filter(
  (j) => !j.mimic && !j.child.startsWith("chassis"),
);
export function parked(gs) {
  return [
    ...startQ,
    ...bodyProgram(gs[0], gs[1]).command(0, gs[0].initial, gs[0].opening / 0.3),
  ];
}
export function wholeError(s) {
  if (!s || !s.body.every(Number.isFinite)) return "整机反馈缺失";
  if (s.peakTilt > 0.035 || s.minWheels < 3) return "底盘姿态或支撑轮异常";
  if (s.dockError > 0.005) return "停靠误差超过 5 mm";
  if (s.armCollision) return "臂身碰撞";
  if (s.limitExcess > 0.001) return "关节限位超差";
  return "";
}
// Manual jog uses the same floating-base MuJoCo model as the task runner.
export function jogControls(gs) {
  const initial = parked(gs).slice(7),
    controls = controlled.map((j) => ({
      id: j.name,
      label: j.name
        .replace(/^idx\d+_/, "")
        .replace("gripper_l_inner_joint1", "左夹爪")
        .replace("gripper_r_inner_joint1", "右夹爪"),
      min: j.min,
      max: j.max,
      value: initial[jointNames.indexOf(j.name)],
    }));
  controls.unshift(
    { id: "drive", label: "车轮行程", min: -0.2, max: 0.155, value: 0 },
    { id: "steer", label: "四轮转向", min: -1.57, max: 1.57, value: 0 },
  );
  const targets = Object.fromEntries(controls.map((c) => [c.id, c]));
  const last = initial.slice();
  return {
    controls,
    command() {
      for (const [i, j] of ordered.entries()) {
        const k = kind(j);
        const value =
          k === "drive"
            ? targets.drive.value / wheelRadius
            : k === "steer"
              ? targets.steer.value
              : targets[j.mimic || j.name].value * (j.ratio ?? 1) +
                (j.mimicOffset ?? 0);
        const rate =
          0.002 *
          Math.min(
            j.velocity,
            k === "drive" ? 2.8 : k === "steer" ? 1.7 : 0.55,
          );
        last[i] += Math.max(-rate, Math.min(rate, value - last[i]));
      }
      return last;
    },
  };
}

export function gazePose(q, gaze) {
  const body = q.slice();
  for (const [name, angle] of [
    [robots.g2.camera.joints.pan, gaze.pan],
    [robots.g2.camera.joints.tilt, gaze.tilt],
  ])
    body[7 + jointNames.indexOf(name)] = angle;
  return body;
}
export function homeErrors(body, initial) {
  const position = Math.hypot(
    ...body.slice(0, 3).map((v, i) => v - initial[i]),
  );
  const rotation = new Q(body[4], body[5], body[6], body[3]).angleTo(
    new Q(initial[4], initial[5], initial[6], initial[3]),
  );
  const joint = Math.max(
    ...ordered.map((j, i) => Math.abs(body[7 + i] - initial[7 + i])),
  );
  return { position, rotation, joint };
}
