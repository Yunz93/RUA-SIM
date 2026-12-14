import loadMujoco from "@mujoco/mujoco";
export const dt = 0.002;
// Keep Three's right-handed axes (Y up). One display unit is 300 mm.
const M = 0.3;
const vec = (...v) => v.map((x) => x * M).join(" ");
const padRadius = 0.03;
export async function loadPhysics() {
  const options = {};
  if (typeof document !== "undefined") {
    const tag = document.getElementById("mujoco");
    options.locateFile = (name) => name;
    options.wasmBinary = Uint8Array.from(atob(tag.textContent), (c) =>
      c.charCodeAt(0),
    );
    tag.remove();
  }
  return await loadMujoco(options);
}
function staticBox(x, y, z, w, h, d) {
  return `<geom type="box" pos="${vec(x, y, z)}" size="${vec(w / 2, h / 2, d / 2)}"/>`;
}
function tray(o) {
  let xml = staticBox(o.x, 0.0295, o.z, o.w, 0.059, o.d);
  for (const sign of [-1, 1]) {
    xml += staticBox(
      o.x + (sign * (o.w - 0.054)) / 2,
      0.08,
      o.z,
      0.054,
      0.157,
      o.d,
    );
    xml += staticBox(
      o.x,
      0.08,
      o.z + (sign * (o.d - 0.054)) / 2,
      o.w,
      0.157,
      0.054,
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
  return `<body pos="${vec(o.x, o.h / 2, o.z)}"><freejoint/><geom ${shape} mass="${o.mass ?? 0.12}"/></body>`;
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
  return { bodies, actuators };
}
function makeXML(objects, bases, friction, group, whole) {
  let actuators = "";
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
  } else
    // Each jaw is independently servoed. There is no attachment to the grasped body.
    for (let i = 0; i < 2; i++) {
      bodies += '<body gravcomp="1">';
      ["1 0 0", "0 1 0", "0 0 1"].forEach((axis, j) => {
        const name = "pad" + i + "_" + j;
        bodies += `<joint name="${name}" type="slide" axis="${axis}"/>`;
        actuators += `<position joint="${name}" kp="4200" kv="41" forcerange="-35 35"/>`;
      });
      bodies += `<geom type="box" size="${vec(padRadius, 0.063, 0.0615)}" priority="2" friction="${friction} 0.003 0.0003" mass=".11"/></body>`;
    }
  bodies += objects
    .filter((o) => o.kind !== "tray")
    .map(freeObject)
    .join("");
  return `<mujoco><compiler angle="radian" balanceinertia="true"/><option timestep="${dt}" gravity="0 -9.81 0" cone="elliptic" impratio="10" integrator="implicitfast"/><default><geom solref=".005 1" solimp=".95 .99 .001" condim="4" friction=".65 .002 .0001"/></default><asset>${whole?.assets || ""}</asset><worldbody>${bodies}</worldbody><actuator>${actuators}</actuator></mujoco>`;
}
// Standalone Y-up MJCF with the initial station layout, before any perturbations.
export function stationXML(objects, group, friction) {
  const whole = group.driver(group, friction);
  const layout = objects.map((o) => ({ ...o, x: o.x0 ?? o.x, z: o.z0 ?? o.z }));
  const free = layout.filter((o) => o.kind !== "tray");
  const pose = whole.neutralPose.concat(
    free.flatMap((o) => [o.x * M, (o.h * M) / 2, o.z * M, 1, 0, 0, 0]),
  );
  const key = `<keyframe><key name="start" qpos="${pose.join(" ")}" ctrl="${whole.neutralPose.slice(7).join(" ")}"/></keyframe>`;
  return makeXML(layout, [], friction, group, whole)
    .replace("</mujoco>", key + "</mujoco>")
    .replaceAll("><", ">\n<");
}
export function dynamics(
  mj,
  objects,
  bases,
  friction,
  target,
  home,
  destination,
  group = null,
  continuous = false,
) {
  const whole = group?.driver?.(group, friction);
  const model = mj.MjModel.from_xml_string(
      makeXML(objects, bases, friction, group, whole),
    ),
    data = new mj.MjData(model);
  const free = objects.filter((o) => o.kind !== "tray"),
    index = free.indexOf(target);
  const offset = model.nq - 7 * free.length;
  const qi = offset + 7 * index,
    vi = model.nv - 6 * free.length + 6 * index;
  let peak = 0,
    stable = 0,
    bilateral = false,
    contacts = 0,
    fingerContacts = 0,
    retry = false,
    tick = 0,
    grasped = false;
  const objectStart = model.ngeom - free.length;
  const [jaw0, jaw1] = whole
    ? whole.index(objectStart)
    : [objectStart - 2, objectStart - 1];
  function drive(p, gap, q) {
    if (group) {
      data.ctrl.set(q);
      data.ctrl[offset - 2] = data.ctrl[offset - 1] = (gap * M) / 2;
      return;
    }
    const ctrl = data.ctrl;
    for (let i = 0; i < 2; i++) {
      ctrl[i * 3] = M * (p.x + (i ? 1 : -1) * (gap / 2 + padRadius));
      ctrl[i * 3 + 1] = M * p.y;
      ctrl[i * 3 + 2] = M * p.z;
    }
  }
  if (whole) data.qpos.set(whole.neutralPose);
  else {
    drive(home, group ? group.opening / M : 0.46, group?.initial);
    data.qpos.set(data.ctrl);
  }
  mj.mj_forward(model, data);
  function contact() {
    const c = data.contact;
    whole?.check(c, data.ncon, tick * dt, objectStart, 1, data.qpos);
    let mask = 0,
      pads = 0;
    for (let n = 0; n < data.ncon; n++) {
      const pair = c.get(n);
      const a = pair.geom1,
        b = pair.geom2;
      pair.delete();
      if (a === jaw0 || b === jaw0) pads |= 1;
      if (a === jaw1 || b === jaw1) pads |= 2;
      const id = objectStart + index;
      const pad = a === id ? b : b === id ? a : -1;
      if (pad === jaw0) mask |= 1;
      if (pad === jaw1) mask |= 2;
    }
    c.delete();
    fingerContacts = Number(!!(pads & 1)) + Number(!!(pads & 2));
    return mask;
  }
  function advance(until, command) {
    const count = Math.round(until / dt);
    while (tick < count) {
      const time = ++tick * dt;
      const cmd = command(time);
      if (whole)
        whole.drive(
          data,
          retry && !group.rig ? Math.max(1, time) : time,
          cmd.width,
          cmd.q,
        );
      else drive(cmd.p, cmd.width, cmd.q);
      mj.mj_step(model, data);
      const q = data.qpos;
      if (tick % 5 === 0) {
        const mask = contact();
        contacts = Number(!!(mask & 1)) + Number(!!(mask & 2));
        bilateral = contacts === 2;
        if (bilateral && (continuous || (time >= 4 && time <= 7.3)))
          grasped = true;
      }
      const y = q[qi + 1] - (target.h * M) / 2;
      peak = Math.max(peak, y);
      const v = data.qvel;
      if (
        (continuous || time > 7.85) &&
        Math.abs(q[qi] / M - destination.x) <
          (destination.w - target.w) / 2 - 0.05 &&
        Math.abs(q[qi + 2] / M - destination.z) <
          (destination.d - target.d) / 2 - 0.05 &&
        Math.abs(y / M - 0.059) < 0.006 &&
        contacts === 0 &&
        Math.hypot(v[vi], v[vi + 1], v[vi + 2]) < 0.01 &&
        Math.hypot(v[vi + 3], v[vi + 4], v[vi + 5]) < 0.15
      )
        stable += dt;
      else stable = 0;
    }
    const q = data.qpos;
    free.forEach((o, i) => {
      const j = offset + i * 7;
      o.x = q[j] / M;
      o.y = q[j + 1] / M - o.h / 2;
      o.z = q[j + 2] / M;
      o.rotation = [q[j + 4], q[j + 5], q[j + 6], q[j + 3]];
    });
    const g = data.geom_xpos,
      a = jaw0 * 3,
      b = jaw1 * 3;
    return {
      whole: whole?.feedback(q),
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
            x: (q[0] + q[3]) / (2 * M),
            y: (q[1] + q[4]) / (2 * M),
            z: (q[2] + q[5]) / (2 * M),
          },
      width: whole
        ? mj.mj_geomDistance(model, data, jaw0, jaw1, 1, null) / M
        : group
          ? (q[offset - 2] + q[offset - 1]) / M
          : (q[3] - q[0]) / M - 2 * padRadius,
      contacts,
      fingerContacts,
      peak,
      grasped,
      stable,
      height: target.y * M,
      speed: Math.hypot(data.qvel[vi], data.qvel[vi + 1], data.qvel[vi + 2]),
      angularSpeed: Math.hypot(
        data.qvel[vi + 3],
        data.qvel[vi + 4],
        data.qvel[vi + 5],
      ),
      time: tick * dt,
    };
  }
  return {
    advance,
    // Restart the skill clock only. Retain MuJoCo positions, velocities and dock.
    retry() {
      retry = true;
      tick = peak = stable = contacts = 0;
      bilateral = grasped = false;
    },
    moveTarget(o) {
      stable = 0;
      const q = data.qpos;
      q[qi] = o.x * M;
      q[qi + 2] = o.z * M;
      data.qvel.fill(0, vi, vi + 6);
      mj.mj_forward(model, data);
    },
    dispose() {
      data.delete();
      model.delete();
    },
  };
}
export const ends = [0, 1, 3.4, 4.2, 7.3, 8.7, 10.5];
const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => x * x * (3 - 2 * x);
function mix(a, b, u) {
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    z: a.z + (b.z - a.z) * u,
  };
}
export function carry(start, end, u, lift = 0.74) {
  const p = mix(start, end, smooth(u));
  p.y += lift * Math.sin(u * Math.PI) ** 2;
  return p;
}
export function trajectory(
  time,
  home,
  start,
  end,
  w,
  replan,
  open = 0.46,
  lift,
  reachFraction = 0.58,
) {
  let p = home,
    width = open;
  const closed = w - 0.012;
  if (time >= 1 && time < 3.4) {
    const u = clamp((time - (replan?.t ?? 1)) / (3.4 - (replan?.t ?? 1)));
    const from = replan?.p || home;
    p = mix(from, start, smooth(clamp(u / reachFraction)));
    p.y = from.y + (start.y - from.y) * smooth(clamp((u - 0.35) / 0.65));
  } else if (time >= 3.4 && time < 4.2) {
    p = start;
    width += (closed - width) * smooth(clamp((time - 3.4) / 0.72));
  } else if (time >= 4.2 && time < 7.3) {
    p = carry(start, end, (time - 4.2) / 3.1, lift);
    width = closed;
  } else if (time >= 7.3 && time < 8.7) {
    p = end;
    width = closed + (open - closed) * smooth(clamp((time - 7.3) / 0.55));
  } else if (time >= 8.7) {
    const u = clamp((time - 8.7) / 1.8);
    p = mix(end, home, smooth(clamp((u - 0.45) / 0.55)));
    p.y = end.y + (home.y - end.y) * smooth(clamp(u / 0.7));
  }
  return { p, width };
}
