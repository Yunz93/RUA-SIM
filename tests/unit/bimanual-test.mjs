import assert from "node:assert/strict";
import { createController } from "../../src/robots/controller.js";
import { MotionExecutor, atHome } from "../../src/simulation/executor.js";
import { createPlant, loadPhysics } from "../../src/simulation/plant.js";
import { integrate } from "../../src/runtime/physics-batch.ts";
import { taskDecision } from "../../src/planning/actions.js";
import { robotObservation } from "../../src/planning/visual-observation.js";

const mj = await loadPhysics();
const controller = createController("g2");
const robot = controller.capabilities(null, true);
assert.equal(robot.orientation_control, "full");
assert.ok(robot.can_bimanual && robot.actions.includes("move_dual"));
const scene = (objects, backend) =>
  new MotionExecutor(controller, (o) =>
    createPlant(mj, { ...o, objects, backend }),
  );
const point = (x, y, z, duration_s = 2) => ({ xyz_m: [x, y, z], duration_s });
function pick(x, rotation = {}) {
  return {
    points: [
      { ...point(x, 0.258, 0.146, 3.8), ...rotation },
      point(x, 0.258, 0.036, 1.5),
      { width_mm: 68, duration_s: 0.85 },
      point(x, 0.258, 0.16, 1.6),
    ],
  };
}
const box = (side) => ({
  kind: "box",
  id: side === 1 ? "a" : "c",
  x: side * 0.93,
  z: -0.86,
  w: 0.24,
  h: 0.24,
  d: 0.24,
});
function run(s, intent) {
  const { plan } = s.submit({ allow_slowdown: true, ...intent });
  s.advance(plan.until);
  return s.checkpoint();
}
const both = {
  action: "move_dual",
  left_arm: pick(0.279),
  right_arm: pick(-0.279),
};
assert.throws(
  () => taskDecision({ ...both, left_arm: {} }, { robot }),
  /left_arm/,
);
assert.throws(() =>
  taskDecision(both, { robot: { ...robot, can_bimanual: false } }),
);
{
  const objects = [box(1), box(-1)];
  let model, data;
  const s = scene(objects, (b) => {
    assert.equal(b.controls[0], 20);
    if (!model) {
      model = mj.MjModel.from_xml_string(b.xml);
      data = new mj.MjData(model);
    }
    return integrate(mj, model, data, b);
  });
  try {
    const { plan } = s.submit(taskDecision(both, { robot }));
    while (s.time < plan.until - 0.0001) {
      const end = Math.min(s.time + 0.2, plan.until);
      assert.ok((await s.prepare(end))());
      s.advance(end);
    }
    s.checkpoint();
    for (const o of objects) assert.ok(o.y * 0.3 > 0.1);
    const feedback = robotObservation(s.feedback());
    for (const arm of Object.values(feedback.sensors.arms))
      assert.equal(arm.contacts, 2);
    run(s, {
      action: "move_tcp",
      arm: "right_arm",
      points: [{ offset_m: [0, 0, 0.02], duration_s: 1 }],
    });
    assert.ok(
      Math.abs(s.feedback().sensors.arms.left_arm.tcp_xyz_m[2] - 0.16) < 0.001,
    );
    assert.ok(atHome(run(s, { action: "return_home" }).deviation));
  } finally {
    s.dispose();
    data?.delete();
    model?.delete();
  }
}
{
  const o = { ...box(-1), yaw_deg: 45, d: 0.34 };
  const s = scene([
    o,
    { kind: "tray", x: 0, z: -0.83, w: 1.04, h: 0.16, d: 0.89 },
  ]);
  try {
    const move = (points) =>
      run(s, { action: "move_tcp", arm: "right_arm", points });
    assert.throws(
      () => move([{ rpy_deg: [0, 0, 1], yaw_deg: 1, duration_s: 1 }]),
      /yaw_deg/,
    );
    move(pick(-0.279, { yaw_deg: 45 }).points);
    assert.equal(s.feedback().sensors.contacts, 2);
    assert.ok(Math.abs(s.feedback().sensors.tcp_rpy_deg[2] - 45) < 0.2);
    move([
      { ...point(-0.21, 0.258, 0.16), rpy_deg: [0, 0, 0] },
      point(0, 0.249, 0.16, 3),
      point(0, 0.249, 0.06, 1.2),
      { width_mm: 94, duration_s: 0.8 },
    ]);
    assert.ok(atHome(run(s, { action: "return_home" }).deviation));
    assert.ok(Math.hypot(o.x, o.z + 0.83, o.y - 0.059) * 0.3 < 0.002);
    assert.ok(Math.abs(o.rotation[1]) < 0.02);
  } finally {
    s.dispose();
  }
}
{
  const s = scene([]);
  try {
    run(s, {
      action: "move_dual",
      left_arm: { points: [{ rpy_deg: [10, 5, 7], duration_s: 1.4 }] },
      right_arm: { points: [{ yaw_deg: -12, duration_s: 0.7 }] },
    });
    const { arms } = s.feedback().sensors;
    assert.ok(
      arms.left_arm.tcp_rpy_deg.every(
        (v, i) => Math.abs(v - [10, 5, 7][i]) < 0.3,
      ),
    );
    assert.ok(Math.abs(arms.right_arm.tcp_rpy_deg[2] + 12) < 0.3);
    run(s, { action: "park_arm", arm: "both" });
    assert.ok(Object.values(s.feedback().sensors.arms).every((a) => a.parked));
  } finally {
    s.dispose();
  }
}
const can = { kind: "can", w: 0.17, d: 0.17, h: 0.65, x: 0.66, z: -0.966 };
const path = {
  action: "move_tcp",
  arm: "left_arm",
  points: [point(0.056, 0.29, 0.173, 4)],
  allow_slowdown: true,
};
for (const cross of [true, false]) {
  const s = scene(cross ? [] : [can]);
  try {
    const middle = { points: [point(0, 0.249, 0.1, 4)] };
    const proposal = cross
      ? {
          action: "move_dual",
          left_arm: middle,
          right_arm: middle,
          allow_slowdown: true,
        }
      : path;
    assert.throws(
      () => s.submit(proposal),
      (e) => {
        assert.match(e.message, /COLLISION_RISK/);
        assert.equal(e.detail.at_xyz_m.length, 3);
        assert.ok(
          e.detail.penetration_mm > 0 && e.detail.part_a && e.detail.part_b,
        );
        return true;
      },
    );
    assert.equal(s.time, 0);
    assert.equal(s.active, false);
    assert.equal(s.binding, null);
    if (!cross) {
      run(s, { ...path, avoid_obstacles: true });
      assert.equal(s.last.adjusted, true);
      assert.ok(Math.abs(can.x - 0.66) < 0.001);
    }
  } finally {
    s.dispose();
  }
}
{
  const s = scene([]);
  try {
    const goal = [0.279, 0.258, 0.146];
    const intent = {
      action: "move_tcp",
      arm: "left_arm",
      points: [{ xyz_m: goal, arc_m: 0.3, duration_s: 4 }],
    };
    assert.throws(
      () => s.submit(intent),
      (error) => {
        assert.match(error.message, /^UNREACHABLE/);
        assert.ok(
          error.detail.path_fraction > 0 && error.detail.path_fraction < 1,
        );
        assert.deepEqual(error.detail.requested_end_xyz_m, goal);
        assert.equal(error.detail.last_reachable_tcp_xyz_m.length, 3);
        return true;
      },
    );
    assert.equal(s.time, 0);
    run(s, { ...intent, avoid_obstacles: true });
    assert.ok(s.last.adjusted);
    assert.deepEqual(s.last.points[0].xyz_m, goal);
    assert.ok(s.last.points[0].arc_m < 0.3);
    const { tcp_xyz_m: tcp } = s.feedback().sensors;
    assert.ok(Math.hypot(...tcp.map((v, i) => v - goal[i])) <= 0.001);
  } finally {
    s.dispose();
  }
}
console.log(
  "PASS dual servo batches, sustained grasp, rotated placement, atomic preflight, obstacle detour and arc repair",
);
