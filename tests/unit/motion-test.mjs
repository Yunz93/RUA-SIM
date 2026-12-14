import assert from "node:assert/strict";
import {
  g2Groups,
  homeErrors,
  parked,
  wholeError,
} from "../../src/simulation/g2.js";
import {
  compileMotion,
  measuredTCP,
  returnPath,
} from "../../src/simulation/motion.js";
import { loadPhysics, dynamics } from "../../src/simulation/physics.js";
const mj = await loadPhysics();
for (const dir of [1, -1]) {
  const target = {
    kind: "box",
    x: dir * 0.93,
    z: -0.86,
    w: 0.24,
    h: 0.24,
    d: 0.24,
  };
  const tray = { kind: "tray", x: 0, z: -0.83, w: 1.04, h: 0.16, d: 0.89 };
  const groups = g2Groups(),
    g = groups[dir === 1 ? 0 : 1];
  const rig = { gaze: { pan: dir * 0.2, tilt: 0.4 } };
  let time = 0,
    previous,
    sim;
  function propose(points) {
    return compileMotion(
      groups,
      { arm: g.id, points, dock_s: 1.4 },
      {
        time,
        previous,
        references: {
          target: [dir * 0.279, 0.258, 0.036],
          destination: [0, 0.249, 0.0792],
        },
        docked: !!sim,
      },
    );
  }
  function advance(points) {
    const path = propose(points);
    sim ??= dynamics(
      mj,
      [target, tray],
      [],
      1,
      target,
      g.home,
      tray,
      { ...g, dockSeconds: path.dockSeconds, rig },
      true,
    );
    time = path.until;
    const result = sim.advance(time, path.command);
    previous = path.command(time);
    console.log(
      time,
      measuredTCP(g, result),
      result.contacts,
      result.height,
      result.stable,
      wholeError(result.whole),
      result.whole.dockError,
    );
    return result;
  }
  assert.throws(
    () => propose([{ ref: "target", duration_s: 0.12 }]),
    (e) => e.detail?.suggested_duration_s > 0.12,
  );
  assert.throws(() => propose([{ width_mm: 110, duration_s: 1 }]), /行程/);
  assert.throws(
    () => propose([{ xyz_m: [1.5, 0.2, 0.2], duration_s: 2 }]),
    /不可达/,
  );
  advance([
    { ref: "target", offset_m: [0, 0, 0.09], duration_s: 3.8 },
    { ref: "target", speed_m_s: 0.07 },
  ]);
  assert.equal(advance([{ width_mm: 68, duration_s: 0.86 }]).contacts, 2);
  advance([{ ref: "destination", arc_m: 0.2, duration_s: 4.4 }]);
  const result = advance([
    { width_mm: 94, duration_s: 0.75 },
    { duration_s: 1.6 },
  ]);
  assert.ok(result.stable >= 1 && result.grasped && result.peak > 0.08);
  assert.equal(wholeError(result.whole), "");
  const exit = returnPath(g, time, previous, rig);
  const end = sim.advance(exit.until, exit.command);
  assert.equal(wholeError(end.whole), "");
  assert.ok(end.stable > result.stable);
  const error = homeErrors(end.whole.body, parked(groups));
  assert.ok(
    error.position < 0.005 && error.rotation < 0.01 && error.joint < 0.035,
  );
  sim.dispose();
}

// A custom path can insert an offset, change speed, then wait at the same
// setpoint. Timing after a replan stays absolute on the original clock.
const [left] = g2Groups();
const state = {
  time: 65.4,
  docked: true,
  previous: { p: left.home, width: left.opening / 0.3, q: left.initial },
};
const build = (points) =>
  compileMotion([left], { arm: left.id, points }, state);
const path = build([
  { xyz_m: [0.32, 0.29, 0.21], speed_m_s: 0.04 },
  { duration_s: 0.76 },
]);
assert.ok(Math.abs(path.until - 66.66) < 0.003);
assert.deepEqual(path.command(65.4).q, left.initial);
assert.ok(Math.abs(path.command(path.until).p.x * 0.3 - 0.32) < 1e-6);
assert.throws(() => build([{ width_mm: 20, duration_s: 0.01 }]), /夹爪速度/);
assert.throws(
  () => build([{ duration_s: 1 }, { ref: "nowhere", duration_s: 1 }]),
  (e) => e.detail.point_index === 1,
);
assert.throws(
  () => build([{ duration_s: 0.01, arc_m: 0.2 }]),
  /速度超限|不可达/,
);
assert.throws(() => build([{ duration_s: 1, speed_m_s: 0.1 }]), /每个点/);
assert.throws(() => build([{ duration_s: 61 }]), /60 秒/);
assert.throws(() => build([{ duration_s: 1, width_mm: {} }]), /夹爪开度/);
console.log(
  "PASS dynamic timing, pose, speed feedback, gripper and waypoint checks",
);
