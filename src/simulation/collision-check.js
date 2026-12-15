import { bodyProgram, dock, startQ } from "./g2.js";
import { PathError } from "./servo.js";

// Closest points of two finite axes, including parallel and collapsed segments.
function clearance(a, b, c, d) {
  const diff = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const u = diff(b, a),
    v = diff(d, c),
    w = diff(a, c);
  const A = dot(u, u),
    B = dot(u, v),
    C = dot(v, v),
    D = dot(u, w),
    E = dot(v, w);
  const det = A * C - B * B;
  let s = det > 1e-12 ? clamp((B * E - C * D) / det) : 0;
  const t = C ? clamp((B * s + E) / C) : 0;
  s = A ? clamp((B * t - D) / A) : 0;
  const p = a.map((x, i) => x + u[i] * s),
    q = c.map((x, i) => x + v[i] * t);
  return {
    distance: Math.hypot(...diff(p, q)),
    point: p.map((x, i) => (x + q[i]) / 2),
  };
}

// Model and collision filters are shared read-only. All kinematics and
// contacts below belong to the shadow data, never to a live or worker tick.
export function collisionChecker(
  mj,
  model,
  data,
  whole,
  free,
  objectStart,
  trays,
) {
  const shadow = new mj.MjData(model);
  const base = objectStart - whole.geomCount;
  const names = whole.geomNames;
  const name = (i) =>
    names[i - base] ?? (i >= objectStart ? "object" : i < 2 ? "table" : "tray");
  const side = names.map((n) => n.match(/^(?:arm|gripper)_([lr])_/)?.[1]);
  const tips = new Set(["l", "r"].flatMap((s) => whole.index(objectStart, s)));
  const link = (n) => 3 * model.geom_bodyid[base + names.indexOf(n)];
  const arms = ["l", "r"].map((s) => [
    link("arm_" + s + "_link4"),
    link("arm_" + s + "_link7"),
  ]);
  const torso = link("body_link5");
  // Some same-robot pairs are masked out by the dynamics contact filters.
  // Use bounding spheres before querying their actual mesh distances.
  const extraPairs = [];
  const radius = model.geom_rbound.slice();
  for (const [i, n] of names.entries()) {
    if (!side[i]) continue;
    for (const [j, m] of names.entries()) {
      const opposite =
        side[i] === "l" &&
        side[j] === "r" &&
        (n.startsWith("gripper") || m.startsWith("gripper"));
      const body =
        /^(body|head)/.test(m) && /^(gripper|arm_._link[4-7])/.test(n);
      if (opposite || body)
        extraPairs.push([
          base + i,
          base + j,
          (radius[base + i] + radius[base + j]) ** 2,
        ]);
    }
  }
  function inspect(plan, drive, start) {
    const { command } = bodyProgram(
      drive,
      drive.dual.find((g) => g.side !== drive.side),
    );
    const q = shadow.qpos;
    const gripping = [null, null];
    const objectBase = model.nq - 7 * free.length;
    const station = free.map((o, i) => ({ ...o, index: objectBase + i * 7 }));
    const heading = (t) => (t.rot ? 2 * Math.atan2(t.rot[2], t.rot[3]) : 0);
    const pads = ["l", "r"].map((s) => whole.index(objectStart, s));
    // A closed-loop grip is load limited. The actuator angle is not the
    // physical pad spacing. Solve for first contact rather than forcing a
    // commanded closed jaw through a solid body in the static model.
    function contactWidth(i, target, o) {
      const [x, y, z, w] = o.rotation ?? [
        0,
        Math.sin(((o.yaw_deg ?? 0) * Math.PI) / 360),
        0,
        Math.cos(((o.yaw_deg ?? 0) * Math.PI) / 360),
      ];
      const yaw = Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + z * z));
      const angle = heading(target) - yaw;
      const span =
        0.3 *
        (o.kind === "box"
          ? Math.abs(Math.cos(angle)) * o.w + Math.abs(Math.sin(angle)) * o.d
          : o.w);
      const [a, b] = pads[i];
      let lo = 0,
        hi = drive.dual[i].opening / 0.3;
      const arms = drive.dual.map((g) => ({
        q: g.initial,
        width: g.opening / 0.3,
      }));
      for (let k = 0; k < 9; k++) {
        arms[i].width = (lo + hi) / 2;
        q.set(command(begin, arms[0].q, arms[0].width, arms), 7);
        mj.mj_fwdKinematics(model, shadow);
        if (mj.mj_geomDistance(model, shadow, a, b, 1, null) < span)
          lo = arms[i].width;
        else hi = arms[i].width;
      }
      return hi;
    }
    q.set(data.qpos);
    q.set(startQ);
    const end = plan.until;
    const begin = start + plan.dockSeconds;
    const samples = Math.ceil((end - start) / 0.05);
    const times = new Set([start, end, begin]);
    for (let k = 1; k < samples; k++) times.add(start + k * 0.05);
    for (const segments of Object.values(plan.segmentsByArm))
      for (const segment of segments ?? []) times.add(segment.until);
    let last = -Infinity;
    for (const time of [...times].sort((a, b) => a - b)) {
      const { arms: targets, q: angles, width } = plan.command(time);
      const bounded = targets.map((target, i) => {
        const p = target.p;
        if (!gripping[i] && target.width * 0.3 < drive.dual[i].opening - 1e-5) {
          const o = station.find(
            (o) =>
              Math.hypot(o.x - p.x, o.z - p.z) < 0.045 &&
              Math.abs((o.y ?? 0) + o.h / 2 - p.y) < 0.09,
          );
          if (o)
            gripping[i] = {
              o,
              width: contactWidth(i, target, o),
              yaw: heading(target),
              rotation: Array.from(q.subarray(o.index + 3, o.index + 7)),
            };
        }
        const held = gripping[i];
        if (!held) return target;
        // Move the shadow object only while the fingers would pinch it.
        // A released object rests on its support instead of floating at
        // its old world pose and blocking withdrawal.
        const o = held.o;
        if (target.width <= held.width + 1e-6) {
          held.closed = true;
          o.x = p.x;
          o.z = p.z;
          o.y = p.y - o.h / 2;
          const theta = (heading(target) - held.yaw) / 2,
            c = Math.cos(theta),
            s = Math.sin(theta);
          const [w, x, y, z] = held.rotation;
          q.set(
            [
              p.x * 0.3,
              p.y * 0.3,
              p.z * 0.3,
              c * w - s * y,
              c * x + s * z,
              c * y + s * w,
              c * z - s * x,
            ],
            o.index,
          );
        } else if (
          held.closed ||
          target.width >= drive.dual[i].opening / 0.3 - 1e-5
        ) {
          if (held.closed) {
            const tray = trays.find(
              (t) =>
                Math.abs(t.x - o.x) < t.w / 2 && Math.abs(t.z - o.z) < t.d / 2,
            );
            o.y = tray?.support_z_m / 0.3 || (tray?.h ? 0.059 : 0);
            q[o.index + 1] = 0.3 * (o.y + o.h / 2);
          }
          gripping[i] = null;
        }
        return { ...target, width: Math.max(target.width, held.width) };
      });
      const joints = command(time, angles, width, bounded);
      q.set(joints, 7);
      q[2] = drive.rig.atHome ? startQ[2] : -dock;
      if (drive.rig.withdraw !== undefined && time >= drive.rig.withdraw) {
        const t = Math.min(
          1,
          (time - drive.rig.withdraw) / drive.rig.reverseSeconds,
        );
        q[2] = -dock + (startQ[2] + dock) * t * t * (3 - 2 * t);
      }
      if (time < begin) {
        const t = (time - start) / plan.dockSeconds;
        q[2] = startQ[2] + (-dock - startQ[2]) * t * t * (3 - 2 * t);
      }
      mj.mj_fwdKinematics(model, shadow);
      const pos = shadow.xpos;
      const vec = (i) => [pos[i], pos[i + 1], pos[i + 2]];
      const chains = arms.map(([elbow, wrist], i) => {
        const { x, y, z } = targets[i].p;
        return [vec(elbow), vec(wrist), [0.3 * x, 0.3 * y, 0.3 * z]];
      });
      function reject(index, a, b, p, depth) {
        const arm = drive.dual[index].id;
        const segments = plan.segmentsByArm[arm];
        const point_index =
          segments?.findIndex((s) => time <= s.until + 1e-7) ?? -1;
        const seg = segments?.[point_index];
        const error = new PathError(
          "COLLISION_RISK · " + a + " / " + b + " @ " + time.toFixed(2) + " s",
          time,
        );
        error.detail = {
          collision: true,
          arm,
          point_index,
          part_a: a,
          part_b: b,
          time_s: +time.toFixed(4),
          at_xyz_m: [p[0], -p[2], p[1]].map((x) => +x.toFixed(5)),
          penetration_mm: +(depth * 1000).toFixed(2),
          endpoint:
            !seg || time <= seg.begin + 1e-7 || time >= seg.until - 1e-7,
        };
        throw error;
      }
      const chest = vec(torso);
      for (const [i, chain] of chains.entries()) {
        for (const p of chain.slice(0, 2)) {
          if (p[1] < 0) reject(i, "arm", "table", p, -p[1]);
          const radius = Math.hypot(p[0] - chest[0], p[2] - chest[2]);
          if (Math.abs(p[1] - chest[1]) < 0.24 && radius < 0.105)
            reject(i, "arm", "torso", p, 0.105 - radius);
        }
        const tcp = chain[2];
        if (tcp[1] < 0) reject(i, "tcp", "table", tcp, -tcp[1]);
      }
      for (let l = 0; l < 2; l++)
        for (let r = 0; r < 2; r++) {
          const { distance, point } = clearance(
            chains[0][l],
            chains[0][l + 1],
            chains[1][r],
            chains[1][r + 1],
          );
          const min = (l ? 0.043 : 0.047) + (r ? 0.043 : 0.047) + 0.015;
          if (distance < min)
            reject(plan.arm, "left_arm", "right_arm", point, min - distance);
        }
      if (
        time - last < 0.099999 &&
        time < end &&
        !Object.values(plan.segmentsByArm).some((ss) =>
          ss?.some((s) => s.until === time),
        )
      )
        continue;
      last = time;
      const centers = shadow.geom_xpos;
      for (const [a, b, bound] of extraPairs) {
        const i = 3 * a,
          j = 3 * b;
        if (
          (centers[i] - centers[j]) ** 2 +
            (centers[i + 1] - centers[j + 1]) ** 2 +
            (centers[i + 2] - centers[j + 2]) ** 2 >
          bound
        )
          continue;
        const dist = mj.mj_geomDistance(model, shadow, a, b, 0.01, null);
        if (dist < -0.002)
          reject(
            side[a - base] === "l" ? 0 : 1,
            name(a),
            name(b),
            [0, 1, 2].map((k) => (centers[i + k] + centers[j + k]) / 2),
            -dist,
          );
      }
      mj.mj_collision(model, shadow);
      if (!shadow.ncon) continue;
      const contacts = shadow.contact;
      try {
        for (let j = 0; j < shadow.ncon; j++) {
          const c = contacts.get(j);
          try {
            if (c.dist >= -0.002) continue;
            let a = c.geom1,
              b = c.geom2;
            if (!side[a - base]) [a, b] = [b, a];
            if (!side[a - base]) continue;
            const index = side[a - base] === "l" ? 0 : 1;
            if (tips.has(a) && b >= objectStart) {
              // Only the object between the closing pads may touch them.
              const o = station[b - objectStart];
              if (gripping[index]?.o === o && gripping[index].closed) continue;
            }
            reject(index, name(a), name(b), Array.from(c.pos), -c.dist);
          } finally {
            c.delete();
          }
        }
      } finally {
        contacts.delete();
      }
    }
  }
  return { inspect, dispose: () => shadow.delete() };
}
