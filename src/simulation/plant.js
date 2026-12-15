import { collisionChecker } from "./collision-check.js";
import {
  available,
  releasePhysics,
  runBatch,
  sessionID,
  startPhysicsWorker,
} from "../runtime/physics-client.ts";
import { servoPacket } from "../runtime/servo.ts";
import { pairs } from "../runtime/physics-batch.ts";
import loadMujoco from "@mujoco/mujoco";
import { dt, validateSetpoint } from "./servo.js";
// Keep Three's right-handed axes (Y up). One display unit is 300 mm.
const M = 0.3;
const vec = (...v) => v.map((x) => x * M).join(" ");
const padRadius = 0.03;
const trayFloor = 0.059;
const trayWall = 0.054;
// Derive the planner's support and rim dimensions from the collision model.
export const traySurface = Object.freeze({
  support_z_m: +(trayFloor * M).toFixed(5),
  wall_thickness_m: +(trayWall * M).toFixed(5),
});
function decodeBase64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export async function loadPhysics() {
  const options = {};
  if (typeof document !== "undefined") {
    const tag = document.getElementById("mujoco");
    const encoded = tag?.textContent?.trim();
    options.locateFile = (name) => name;
    if (encoded) {
      options.wasmBinary = decodeBase64(encoded);
      tag.remove();
    } else {
      const res = await fetch("mujoco.wasm");
      if (!res.ok) throw Error("无法加载 MuJoCo WASM (" + res.status + ")");
      options.wasmBinary = new Uint8Array(await res.arrayBuffer());
    }
    startPhysicsWorker(options.wasmBinary);
  }
  return await loadMujoco(options);
}
function staticBox(x, y, z, w, h, d) {
  return `<geom type="box" pos="${vec(x, y, z)}" size="${vec(w / 2, h / 2, d / 2)}"/>`;
}
function tray(o) {
  let xml = staticBox(o.x, trayFloor / 2, o.z, o.w, trayFloor, o.d);
  for (const sign of [-1, 1]) {
    xml += staticBox(
      o.x + (sign * (o.w - trayWall)) / 2,
      0.08,
      o.z,
      trayWall,
      0.157,
      o.d,
    );
    xml += staticBox(
      o.x,
      0.08,
      o.z + (sign * (o.d - trayWall)) / 2,
      o.w,
      0.157,
      trayWall,
    );
  }
  return xml;
}
function freeObject(o) {
  const shape =
    o.kind === "ball"
      ? `type="sphere" size="${vec(o.w / 2)}"`
      : o.kind === "can"
        ? `type="cylinder" size="${vec(o.w / 2, o.h / 2)}" zaxis="0 1 0"`
        : `type="box" size="${vec(o.w / 2, o.h / 2, o.d / 2)}"`;
  return `<body pos="${vec(o.x, o.h / 2, o.z)}" axisangle="0 1 0 ${((o.yaw_deg ?? 0) * Math.PI) / 180}"><freejoint/><geom ${shape} mass="${o.mass ?? 0.12}"/></body>`;
}
// A serial arm with gravity compensation and calibrated, symmetric sliding pads.
// Visual meshes and joint names from the file never enter the XML.
function serialArm(group, friction) {
  const { base, tcp, opening } = group.config;
  let bodies =
      '<body pos="' +
      [base[0], 0, -base[1]].join(" ") +
      '" quat=".707106781  -.707106781 0 0">',
    actuators = "",
    i = 0;
  for (const j of group.chain) {
    const { x, y, z, w } = j.rotation;
    bodies +=
      '<body gravcomp="1" pos="' +
      j.offset.toArray().join(" ") +
      '" quat="' +
      [w, x, y, z].join(" ") +
      '">';
    const link = j.physics;
    if (link?.body) {
      const { mass, com, inertia } = link.body;
      bodies += `<inertial pos="${com.join(" ")}" mass="${mass}" fullinertia="${inertia.join(" ")}"/>`;
    } else if (j.type !== "fixed") {
      bodies +=
        '<inertial pos="0 0 0" mass=".12" diaginertia=".001 .001 .001"/>';
    }
    for (const c of link?.collisions || []) {
      bodies += `<geom type="${c.type}" size="${c.size.join(" ")}" pos="${c.pos.join(" ")}" quat="${c.quat.join(" ")}" contype="2" conaffinity="1" mass="0"/>`;
    }
    if (j.type === "fixed") continue;
    const name = "arm" + i++,
      slide = j.type === "prismatic";
    bodies +=
      '<joint name="' +
      name +
      '" type="' +
      (slide ? "slide" : "hinge") +
      '" axis="' +
      j.axis.toArray().join(" ") +
      '" range="' +
      j.min +
      " " +
      j.max +
      '" armature=".045"/>';
    actuators +=
      '<position joint="' +
      name +
      '" kp="3500" kv="49" forcerange="' +
      [-j.effort, j.effort].join(" ") +
      '"/>';
  }
  for (const sign of [-1, 1]) {
    const name = sign > 0 ? "right" : "left";
    bodies +=
      '<body gravcomp="1" pos="' +
      [tcp[0] + 0.009 * sign, tcp[1], tcp[2]].join(" ") +
      '"><joint name="' +
      name +
      '" type="slide" axis="' +
      sign +
      ' 0 0" range="0 ' +
      opening / 2 +
      '"/><geom type="box" size=".009 .01845 .0189" priority="2" friction="' +
      friction +
      ' .003 .0003" mass=".11"/></body>';
    actuators +=
      '<position joint="' + name + '" kp="4200" kv="41" forcerange="-35 35"/>';
  }
  bodies += "</body>".repeat(group.chain.length + 1);
  const equality = group.coupledJaws
    ? '<joint joint1="right" joint2="left" polycoef="0 1 0 0 0" solref=".006 1"/>'
    : "";
  return { bodies, actuators, equality };
}
function makeXML(objects, bases, friction, group, whole) {
  let actuators = "";
  let equality = "";
  let bodies = staticBox(0, -0.065, 0, 4.3, 0.13, 2.78);
  if (whole)
    bodies += '<geom type="plane" pos="0 -.86 0" zaxis="0 1 0" size="3 3 .1"/>';
  else
    for (const [x, z] of bases)
      bodies += staticBox(x, 0.17, z, 0.78, 0.34, 0.78);
  for (const o of objects) if (o.kind === "tray") bodies += tray(o);
  if (group) {
    const arm = whole || serialArm(group, friction);
    bodies += arm.bodies;
    actuators = arm.actuators;
    equality = arm.equality ?? "";
  } else
    // Each jaw is independently servoed. There is no attachment to the grasped body.
    for (let i = 0; i < 2; i++) {
      bodies += '<body gravcomp="1">';
      ["1 0 0", "0 1 0", "0 0 1"].forEach((axis, j) => {
        const name = "pad" + i + "_" + j;
        bodies += `<joint name="${name}" type="slide" axis="${axis}"/>`;
        actuators += `<position joint="${name}" kp="4200" kv="41" forcerange="-35 35"/>`;
      });
      bodies += `<joint name="yaw${i}" type="hinge" axis="0 1 0" armature=".002"/>`;
      actuators += `<position joint="yaw${i}" kp="35" kv=".5"/>`;
      bodies += `<geom type="box" size="${vec(padRadius, 0.063, 0.0615)}" priority="2" friction="${friction} 0.003 0.0003" mass=".11"/></body>`;
    }
  bodies += objects
    .filter((o) => o.kind !== "tray")
    .map(freeObject)
    .join("");
  return `<mujoco><compiler angle="radian" balanceinertia="true"/><option timestep="${dt}" gravity="0 -9.81 0" cone="elliptic" impratio="10" integrator="implicitfast"/><default><geom solref=".005 1" solimp=".95 .99 .001" condim="4" friction=".65 .002 .0001"/></default><asset>${whole?.assets || ""}</asset><worldbody>${bodies}</worldbody><actuator>${actuators}</actuator>${equality ? `<equality>${equality}</equality>` : ""}</mujoco>`;
}
// Standalone Y-up MJCF with the initial station layout, before any perturbations.
export function stationXML(objects, group, friction) {
  const whole = group.driver(group, friction);
  const layout = objects.map((o) => ({ ...o, x: o.x0 ?? o.x, z: o.z0 ?? o.z }));
  const free = layout.filter((o) => o.kind !== "tray");
  const pose = whole.neutralPose.concat(
    free.flatMap((o) => [
      o.x * M,
      (o.h * M) / 2,
      o.z * M,
      Math.cos(((o.yaw_deg ?? 0) * Math.PI) / 360),
      0,
      Math.sin(((o.yaw_deg ?? 0) * Math.PI) / 360),
      0,
    ]),
  );
  const key = `<keyframe><key name="start" qpos="${pose.join(" ")}" ctrl="${whole.neutralPose.slice(7).join(" ")}"/></keyframe>`;
  return makeXML(layout, [], friction, group, whole)
    .replace("</mujoco>", key + "</mujoco>")
    .replaceAll("><", ">\n<");
}
// The optional monitor is local telemetry only. It never supplies actuator commands.
export function createPlant(
  mj,
  { objects, bases = [], friction = 1, home, group = null, monitor, backend },
) {
  const whole = group?.driver?.(group, friction);
  const id = sessionID();
  const xml = makeXML(objects, bases, friction, group, whole);
  const model = mj.MjModel.from_xml_string(xml),
    data = new mj.MjData(model);
  const free = objects.filter((o) => o.kind !== "tray");
  const offset = model.nq - 7 * free.length;
  let fault = "",
    tick = 0,
    fingerContacts = 0,
    bothPadTicks = 0,
    active = group;
  const masks = new Uint8Array(free.length);
  function body(object) {
    const i =
      typeof object === "string"
        ? free.findIndex((o) => o.id === object)
        : free.indexOf(object);
    if (i < 0) return null;
    const pos = offset + 7 * i,
      v = model.nv - 6 * free.length + 6 * i,
      q = data.qpos,
      vel = data.qvel;
    return {
      x: q[pos],
      y: q[pos + 1],
      z: q[pos + 2],
      speed: Math.hypot(vel[v], vel[v + 1], vel[v + 2]),
      angularSpeed: Math.hypot(vel[v + 3], vel[v + 4], vel[v + 5]),
      contacts: Number(!!(masks[i] & 1)) + Number(!!(masks[i] & 2)),
    };
  }
  const objectStart = model.ngeom - free.length;
  let checker;
  const hands =
    group?.onGrip || group?.dual
      ? ["l", "r"].map((side) => ({
          fingers: whole.index(objectStart, side),
          contacts: new Uint8Array(free.length),
        }))
      : null;
  let [jaw0, jaw1] = whole
    ? whole.index(objectStart)
    : [objectStart - 2, objectStart - 1];
  function drive(p, gap, q, ctrl = data.ctrl, rot) {
    if (group) {
      ctrl.set(q);
      ctrl[offset - 2] = ctrl[offset - 1] = (gap * M) / 2;
      return;
    }
    const yaw = rot ? 2 * Math.atan2(rot[2], rot[3]) : 0;
    for (let i = 0; i < 2; i++) {
      const offset = (i ? 1 : -1) * (gap / 2 + padRadius);
      ctrl[i * 4] = M * (p.x + Math.cos(yaw) * offset);
      ctrl[i * 4 + 1] = M * p.y;
      ctrl[i * 4 + 2] = M * (p.z - Math.sin(yaw) * offset);
      const current = data.qpos[i * 4 + 3];
      ctrl[i * 4 + 3] =
        yaw + 2 * Math.PI * Math.round((current - yaw) / (2 * Math.PI));
    }
  }
  if (whole) data.qpos.set(whole.neutralPose);
  else {
    drive(home, group ? group.opening / M : 0.46, group?.initial);
    data.qpos.set(data.ctrl);
  }
  mj.mj_forward(model, data);
  function contact(contactPairs) {
    const ncon = contactPairs.length / 2;
    let pads = 0;
    if (monitor) masks.fill(0);
    if (hands) for (const hand of hands) hand.contacts.fill(0);
    for (let n = 0; n < ncon; n++) {
      const a = contactPairs[2 * n],
        b = contactPairs[2 * n + 1];
      if (a === jaw0 || b === jaw0) pads |= 1;
      if (a === jaw1 || b === jaw1) pads |= 2;
      if (hands && (a >= objectStart || b >= objectStart)) {
        const object = Math.max(a, b) - objectStart;
        const tip = Math.min(a, b);
        for (const { fingers, contacts } of hands) {
          if (tip === fingers[0]) contacts[object] |= 1;
          if (tip === fingers[1]) contacts[object] |= 2;
        }
      }
      if (monitor) {
        const i = (a >= objectStart ? a : b) - objectStart;
        if (i >= 0) {
          if (a === jaw0 || b === jaw0) masks[i] |= 1;
          if (a === jaw1 || b === jaw1) masks[i] |= 2;
        }
      }
    }
    hands?.forEach(({ fingers, contacts }, i) => {
      hands[i].count = contacts.includes(3)
        ? 2
        : contacts.some(Boolean)
          ? 1
          : 0;
      if (!group.onGrip) return;
      const gap = mj.mj_geomDistance(
        model,
        data,
        fingers[0],
        fingers[1],
        1,
        null,
      );
      group.onGrip(
        i,
        gap,
        contacts.includes(3) ? 2 : contacts.some(Boolean) ? 1 : 0,
        data.qpos,
      );
    });
    if (whole) {
      const problem = whole.checkPairs(
        contactPairs,
        ncon,
        tick * dt,
        objectStart,
        1,
        data.qpos,
      );
      if (problem) fault = problem;
    }
    fingerContacts = Number(!!(pads & 1)) + Number(!!(pads & 2));
  }
  function selectArm(next) {
    if (whole) {
      whole.select(next);
      active = group.dual ? { ...next, dual: group.dual } : next;
      [jaw0, jaw1] = whole.index(objectStart);
    }
  }
  // Compute control samples without mutating the live model. Only a matching
  // owner may commit the response. Manual steps can always start from data.
  let batch,
    distance,
    generation = 0;
  async function prepare(until, command) {
    const count = Math.round(until / dt) - tick;
    if (
      (!backend && !available()) ||
      count <= 0 ||
      count > 150 ||
      fault ||
      group?.manual
    )
      return;
    const version = generation;
    const program = whole?.program;
    const packed = program && servoPacket(program, count);
    const controls = packed?.packet ?? new Float64Array(model.nu * count);
    for (let i = 0; i < count; i++) {
      const time = (tick + i + 1) * dt;
      const cmd = command(time);
      validateSetpoint(active, cmd, time);
      if (program)
        program.sample(
          cmd.driveTime ?? time,
          cmd.q,
          cmd.width,
          packed.row(i),
          cmd.arms,
        );
      else
        drive(
          cmd.p,
          cmd.width,
          cmd.q,
          controls.subarray(i * model.nu, (i + 1) * model.nu),
          cmd.rot,
        );
    }
    const result = await (backend ?? runBatch)({
      id,
      xml,
      count,
      tick,
      whole: !!whole,
      program: !!program,
      controls,
      jaws: [jaw0, jaw1],
      time: data.time,
      q: data.qpos.slice(),
      v: data.qvel.slice(),
      warm: data.qacc_warmstart.slice(),
      bias: whole ? data.qfrc_bias.slice() : new Float64Array(),
    });
    if (!result) return;
    return () => {
      if (version !== generation || result.tick !== tick) return false;
      batch = result;
      return true;
    };
  }
  function consume() {
    const i = tick - batch.tick;
    data.qpos.set(batch.poses.subarray(i * model.nq, (i + 1) * model.nq));
    data.qvel.set(batch.velocities.subarray(i * model.nv, (i + 1) * model.nv));
    tick++;
    if (tick % 5 === 0)
      contact(
        batch.contacts[Math.floor(tick / 5) - Math.floor(batch.tick / 5) - 1],
      );
    if (i === batch.count - 1 || tick % 25 === 0) {
      const g = data.geom_xpos;
      g.set(batch.jaws.subarray(i * 7, i * 7 + 3), jaw0 * 3);
      g.set(batch.jaws.subarray(i * 7 + 3, i * 7 + 6), jaw1 * 3);
      distance = batch.jaws[i * 7 + 6];
    }
    if (i === batch.count - 1) {
      data.time = batch.time;
      data.ctrl.set(batch.ctrl);
      data.qfrc_applied.set(batch.applied);
      data.qacc_warmstart.set(batch.warm);
      if (whole) data.qfrc_bias.set(batch.bias);
      batch = undefined;
    }
  }
  function advance(until, command) {
    if (!Number.isFinite(until) || until < 0) throw Error("仿真时间无效");
    const count = Math.round(until / dt);
    while (!fault && tick < count) {
      const time = (tick + 1) * dt;
      if (batch) consume();
      else {
        distance = undefined;
        const cmd = command(time);
        validateSetpoint(active, cmd, time);
        if (whole)
          whole.drive(data, cmd.driveTime ?? time, cmd.width, cmd.q, cmd.arms);
        else drive(cmd.p, cmd.width, cmd.q, data.ctrl, cmd.rot);
        mj.mj_step(model, data);
        tick++;
        if (tick % 5 === 0) contact(pairs(data));
      }
      if (fingerContacts === 2) bothPadTicks++;
      monitor?.sample(time, dt, body, fingerContacts);
    }
    const q = data.qpos;
    free.forEach((o, i) => {
      const j = offset + i * 7;
      o.x = q[j] / M;
      o.y = q[j + 1] / M - o.h / 2;
      o.z = q[j + 2] / M;
      o.rotation = [q[j + 4], q[j + 5], q[j + 6], q[j + 3]];
    });
    if (group?.dual && distance !== undefined) mj.mj_fwdPosition(model, data);
    const g = data.geom_xpos,
      a = jaw0 * 3,
      b = jaw1 * 3;
    return {
      whole: whole?.feedback(q),
      arms: group?.dual
        ? hands.map(({ count, fingers }, i) => ({
            joints: group.dual[i].indices.map((index) => q[7 + index]),
            contacts: count ?? 0,
            gap_mm: Math.round(
              1000 *
                mj.mj_geomDistance(
                  model,
                  data,
                  fingers[0],
                  fingers[1],
                  1,
                  null,
                ),
            ),
          }))
        : undefined,
      q: whole
        ? whole.armIndices.map((i) => q[7 + i])
        : group
          ? Array.from(q.slice(0, offset))
          : undefined,
      p: group
        ? {
            x: (g[a] + g[b]) / (2 * M),
            y: (g[a + 1] + g[b + 1]) / (2 * M),
            z: (g[a + 2] + g[b + 2]) / (2 * M),
          }
        : {
            x: (q[0] + q[4]) / (2 * M),
            y: (q[1] + q[5]) / (2 * M),
            z: (q[2] + q[6]) / (2 * M),
          },
      width: whole
        ? (distance ?? mj.mj_geomDistance(model, data, jaw0, jaw1, 1, null)) / M
        : group
          ? (q[offset - 2] + q[offset - 1]) / M
          : Math.hypot(q[4] - q[0], q[6] - q[2]) / M - 2 * padRadius,
      yaw_deg: !group ? ((q[3] + q[7]) * 90) / Math.PI : undefined,
      fingerContacts,
      fault,
      bothPadsMs: Math.round(bothPadTicks * dt * 1000),
      time: tick * dt,
    };
  }
  return {
    advance,
    prepare,
    selectArm,
    body,
    preflight(plan, drive, start) {
      checker ??= collisionChecker(
        mj,
        model,
        data,
        whole,
        free,
        objectStart,
        objects.filter((o) => o.kind === "tray"),
      );
      checker.inspect(plan, drive, start);
    },
    snapshot() {
      const state = { tick, time: data.time };
      for (const key of [
        "qpos",
        "qvel",
        "qacc_warmstart",
        "qfrc_bias",
        "ctrl",
        "qfrc_applied",
      ])
        state[key] = Array.from(data[key]);
      return state;
    },
    restore(state) {
      tick = state.tick;
      data.time = state.time;
      data.qpos.set(state.qpos);
      data.qvel.set(state.qvel);
      mj.mj_forward(model, data);
      for (const key of ["qacc_warmstart", "qfrc_bias", "ctrl", "qfrc_applied"])
        data[key].set(state[key]);
    },
    resetClock() {
      generation++;
      tick = bothPadTicks = fingerContacts = 0;
      masks.fill(0);
    },
    moveTarget(o) {
      generation++;
      distance = undefined;
      const i = free.indexOf(o);
      if (i < 0) return;
      const pos = offset + 7 * i,
        velocity = model.nv - 6 * free.length + 6 * i;
      const q = data.qpos;
      q[pos] = o.x * M;
      q[pos + 2] = o.z * M;
      data.qvel.fill(0, velocity, velocity + 6);
      mj.mj_forward(model, data);
    },
    dispose() {
      generation++;
      releasePhysics(id);
      checker?.dispose();
      data.delete();
      model.delete();
    },
  };
}
