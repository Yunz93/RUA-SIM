import fs from "node:fs";
import assert from "node:assert/strict";
import {
  g2Groups,
  g2Source,
  wholeDynamics,
  tree,
  jointNames,
  wholeError,
  jogControls,
  parked,
} from "./src/g2.js";
import { resourceMap, bindResources } from "./src/resources.js";
import { planPick } from "./src/control.js";
import { loadPhysics, dynamics } from "./src/physics.js";
const mj = await loadPhysics(),
  groups = g2Groups();
assert.equal(tree.length, 55);
assert.equal(wholeDynamics(groups[0], 1).geomCount, 74);
assert.equal(g2Source.collision_count, 74);
assert.equal(g2Source.collision_meshes, 17);
assert.equal(jointNames.length, 46);
assert.equal(new Set(jointNames).size, 46);
for (const kind of ["DexterousHand", "LeggedBase"]) {
  const r = {
    kind,
    id: "extra",
    actions: [kind === "LeggedBase" ? "stance" : "hand_pose"],
  };
  assert.equal(bindResources([r], [["extra", r.actions[0]]]).length, 1);
  assert.throws(
    () => bindResources([r], [["extra", "set_width"]]),
    /CAPABILITY/,
  );
}
assert.throws(
  () =>
    bindResources(
      resourceMap(groups).map((r) => ({ ...r, busy: true })),
      [["chassis", "dock"]],
    ),
  /BUSY/,
);
const results = [];
for (const h of [1, -1])
  for (const trial of ["standard", "disturbance", "slip"]) {
    const a = { kind: "box", x: h * 0.93, z: -0.86, h: 0.24, w: 0.24, d: 0.24 },
      b = { kind: "tray", x: 0, z: -0.83, w: 1.04, h: 0.16, d: 0.89 },
      other = { ...a, x: -a.x },
      objects = [a, b, other];
    let { group, command } = planPick(groups, objects, a, b);
    assert.equal(group.id, h === 1 ? "left_arm" : "right_arm");
    const sim = dynamics(
      mj,
      objects,
      [],
      trial === "slip" ? 0.02 : 1,
      a,
      group.home,
      b,
      group,
    );
    let r,
      passiveError = 0,
      worstRatio = 0,
      fastest = "",
      last = parked(groups);
    const parkedSide = h === 1 ? "arm_r_" : "arm_l_";
    const byName = new Map(tree.map((j) => [j.name, j]));
    for (let k = 1; k <= 525; k++) {
      const t = k * 0.02;
      r = sim.advance(t, command);
      assert.ok(Number.isFinite(r.width) && r.width > 0 && r.width < 0.5);
      if (k === 75 && trial === "disturbance") {
        a.x -= h / 6;
        sim.moveTarget(a);
        command = planPick(
          groups,
          objects,
          a,
          b,
          group.id,
          t,
          { p: r.p, t },
          command(t).q,
        ).command;
      }
      for (const [i, name] of jointNames.entries()) {
        if (name.includes(parkedSide))
          passiveError = Math.max(
            passiveError,
            Math.abs(groupOther()[name] - r.whole.body[i + 7]),
          );
        const ratio =
          Math.abs(r.whole.body[i + 7] - last[i + 7]) /
          0.02 /
          byName.get(name).velocity;
        if (ratio > worstRatio) {
          worstRatio = ratio;
          fastest = name;
        }
      }
      last = r.whole.body;
    }
    function groupOther() {
      const other = groups.find((g) => g.id !== group.id);
      return Object.fromEntries(
        other.names.map((n, i) => [n, other.initial[i]]),
      );
    }
    const s = r.whole;
    const pass = r.stable >= 1 && r.peak > 0.08 && r.grasped && !wholeError(s);
    const stats = {
      group: group.id,
      trial,
      pass,
      peak_mm: r.peak * 1000,
      stable_ms: r.stable * 1000,
      travel_mm: (0.98 - s.base_xyz_m[1]) * 1000,
      dock_peak_mm: s.dockError * 1000,
      min_wheels: s.minWheels,
      angle_error_rad: s.peakTilt,
      max_position_limit_violation_rad: s.limitExcess,
      max_idle_arm_error_rad: passiveError,
      arm_collision: s.armCollision,
      peak_speed_ratio_20ms: worstRatio,
      fastest,
    };
    console.log(
      group.id,
      trial,
      pass,
      r.peak.toFixed(4),
      wholeError(s),
      worstRatio.toFixed(3),
      fastest,
    );
    results.push(stats);
    assert.equal(pass, trial !== "slip");
    assert.ok(worstRatio <= 1);
    assert.equal(wholeError(s), "");
    assert.ok(s.dockError < 0.005 && s.minWheels >= 3 && passiveError < 0.01);
    assert.ok(Math.abs(other.x + h * 0.93) < 0.001);
    sim.dispose();
  }
const control = jogControls(groups);
const g = { ...groups[0], manual: control.command };
const a = { kind: "box", x: 0.93, z: -0.86, h: 0.24, w: 0.24, d: 0.24 },
  b = { kind: "tray", x: 0, z: -0.83, w: 1.04, h: 0.16, d: 0.89 };
const sim = dynamics(mj, [a, b], [], 1, a, g.home, b, g);
const set = (id, x) => (control.controls.find((c) => c.id === id).value = x);
set("steer", 1.25);
set("idx11_head_joint1", 0.3);
set("idx01_body_joint1", -0.14);
const step = (time) => sim.advance(time, () => ({ width: 0.3, q: [] })).whole;
step(1.35);
set("drive", 0.12);
const s = step(3);
console.log("转向后移动", s.base_xyz_m);
assert.ok(s.base_xyz_m[0] > 0.09);
assert.ok(
  Math.abs(s.body[7 + jointNames.indexOf("idx11_head_joint1")] - 0.3) < 0.01,
);
sim.dispose();
assert.throws(
  () => planPick(groups, [a, b], { ...a, w: 0.39 }, b),
  /CAPABILITY/,
);
assert.throws(
  () => planPick(groups, [a, b], { ...a, z: 1.2 }, b),
  /不可达|速度超限/,
);
if (process.argv.includes("--save"))
  fs.writeFileSync(
    "G2-validation.json",
    JSON.stringify(
      {
        model: "g2_crs_omnipicker",
        source:
          "AgibotTech/genie_sim_robot_model@fb6de335f6a293605204a17608cf0b22b1fef6de",
        urdf: g2Source,
        dt_s: 0.002,
        asset_joints: tree.length,
        moving_joints: jointNames.length,
        resources: resourceMap(groups),
        runs: results,
        jog: { steering_rad: 1.25, travel_m: 0.12, final: s.base_xyz_m },
      },
      null,
      2,
    ),
  );
