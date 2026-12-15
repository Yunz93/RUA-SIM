import assert from "node:assert/strict";
import { Mission } from "../../src/planning/mission.js";
import { taskDecision } from "../../src/planning/actions.js";
import { createController } from "../../src/robots/controller.js";
import { MotionExecutor, atHome } from "../../src/simulation/executor.js";
import { loadPhysics, createPlant } from "../../src/simulation/plant.js";
import { validateSetpoint } from "../../src/simulation/servo.js";
import { compileMotion } from "../../src/simulation/motion.js";
import { compilePath } from "../../src/simulation/trajectory.js";

const mj = await loadPhysics();
const driver = createController("g2");
const payload = { robot: driver.capabilities(null, true) };
const task = new Mission("观察并确认位置", true);
const xyz_m = [0.279, 0.258, 0.036];
const request = { action: "set_gripper", width_mm: 40, duration_s: 0.01 };
const intent = task.accept(
  taskDecision(
    {
      ...request,
      reason: "调整",
      plan: "测试",
      landmarks: [{ name: "mark", xyz_m }],
    },
    payload,
  ),
);
assert.deepEqual(intent, request);
assert.deepEqual(task.references([{ id: "private", xyz_m }]), { mark: xyz_m });
assert.throws(
  () =>
    task.accept({
      action: "observe",
      plan: "覆盖",
      landmarks: [{ name: "other", xyz_m }],
      checks: [{ object: "private", xyz_m, tolerance_m: 0.01 }],
    }),
  /验收/,
);
assert.equal(task.plan, "测试");
assert.deepEqual(task.references(), { mark: xyz_m });
assert.throws(
  () => taskDecision({ ...request, allow_slowdown: "yes" }, payload),
  /布尔/,
);
assert.throws(
  () =>
    taskDecision(
      { action: "wait", duration_s: 1, allow_slowdown: true },
      payload,
    ),
  /未知字段/,
);
const home = task.accept(
  taskDecision({ action: "finish", answer: "已观察" }, payload),
);
assert.deepEqual(home, { action: "return_home" });

let opened = 0;
const execution = new MotionExecutor(driver, (options) => {
  opened++;
  return createPlant(mj, { ...options, objects: [] });
});
assert.throws(() => execution.submit({ action: "finish" }), /不支持/);
assert.throws(() => execution.submit(intent), /速度超限/);
assert.throws(
  () =>
    execution.submit({
      action: "move_tcp",
      points: [{ ref: "target", duration_s: 4 }],
    }),
  /参考点/,
);
assert.equal(opened, 0);
const accepted = execution.submit({ ...intent, allow_slowdown: true });
assert.equal(accepted.plan.timings.length, 1);
assert.ok(accepted.plan.timings[0].duration_s > intent.duration_s);
assert.equal(opened, 1);
assert.throws(() => execution.submit(intent), /尚未结束/);
assert.throws(() => execution.checkpoint(), /尚未到达/);
execution.advance(accepted.plan.until + 5);
execution.checkpoint();
assert.equal(execution.time, accepted.plan.until);
assert.equal(execution.feedback().sensors.commanded_gap_mm, 40);
assert.deepEqual(execution.feedback().last_path.timings, accepted.plan.timings);
const before = execution.feedback();
assert.throws(
  () =>
    execution.submit({
      action: "move_tcp",
      allow_slowdown: true,
      points: [{ duration_s: 0.5 }, { xyz_m: [2, 0, 0], duration_s: 1 }],
    }),
  /不可达/,
);
assert.deepEqual(execution.feedback(), before);
assert.equal(execution.active, false);
const switched = execution.submit({
  action: "move_tcp",
  arm: driver.standard[1].id,
  points: [{ duration_s: 0.5 }],
});
assert.equal(
  switched.plan.command(switched.plan.until).arms[0].width,
  40 / 300,
);
execution.advance(switched.plan.until);
execution.checkpoint();
execution.advance(execution.submit(home).plan.until);
assert.ok(atHome(execution.checkpoint().deviation));
assert.equal(opened, 1);
execution.dispose();
assert.throws(() => execution.submit(intent), /已释放/);

const group = driver.standard[0];
assert.throws(() => validateSetpoint(group, { q: [], width: 0.1 }, 0), /维度/);
assert.throws(
  () =>
    validateSetpoint(group, { q: group.initial.map(() => NaN), width: 0.1 }, 0),
  /关节位置/,
);
const cmd = compilePath(
  { reachable: () => true },
  1,
  (t) => ({ p: { x: t, y: 0, z: 0 }, width: 0.2 }),
  null,
  2,
);
assert.equal(cmd(0).p.x, 1);
assert.equal(cmd(3).p.x, 2);
const plant = createPlant(mj, { objects: [], home: group.home });
assert.throws(
  () => plant.advance(0.002, () => ({ p: group.home, width: NaN })),
  /行程/,
);
assert.equal(plant.advance(0, cmd).time, 0);
plant.dispose();

// One solver run per sampling cadence. Rendering and plotting are absent.
function contactTime(interval) {
  const box = { kind: "box", x: 0.93, z: -0.86, w: 0.24, h: 0.24, d: 0.24 };
  const run = new MotionExecutor(driver, (options) =>
    createPlant(mj, { ...options, objects: [box] }),
  );
  const { plan } = run.submit(
    {
      action: "move_tcp",
      arm: group.id,
      points: [
        { ref: "mark", offset_m: [0, 0, 0.09], duration_s: 3.8 },
        { ref: "mark", duration_s: 1.5 },
        { width_mm: 68, duration_s: 0.8 },
        { duration_s: 0.5 },
      ],
    },
    task.references(),
  );
  for (let t = interval; t < plan.until; t += interval) run.advance(t);
  run.advance(plan.until);
  run.checkpoint();
  const result = run.feedback().recent_motion.at(-1);
  run.dispose();
  return result;
}
const contact = contactTime(Infinity);
assert.ok(contact.both_pads_ms >= 500);
assert.deepEqual(contact, contactTime(0.037));

const faulted = new MotionExecutor(createController(6), () => ({
  advance: () => ({ time: 0.01, fault: "servo fault" }),
  dispose() {},
}));
faulted.submit({ action: "wait", duration_s: 1 });
assert.throws(() => faulted.advance(1), /servo fault/);
assert.equal(faulted.time, 0.01);
assert.throws(() => faulted.submit(intent), /servo fault/);
faulted.dispose();
console.log(
  "PASS mission isolation, atomic execution, time scaling, servo limits and contact timing",
);

// Shapes observed in live Flash replies. Changing the envelope must never
// change the selected arm, weaken field validation or discard an explicit time.
const carry = {
  action: "move_tcp",
  arm: group.id,
  width_mm: 60,
  points: [
    { xyz_m: [0.279, 0.258, 0.095], duration_s: 1 },
    { xyz_m: [0.219, 0.258, 0.095], duration_s: 1.5 },
    { xyz_m: [0.219, 0.258, 0.04], duration_s: 1 },
  ],
};
assert.deepEqual(
  taskDecision(carry, payload).points,
  carry.points.map((p) => ({ ...p, width_mm: 60 })),
);
assert.throws(
  () =>
    taskDecision(
      { ...carry, points: [{ width_mm: 90, duration_s: 1 }] },
      payload,
    ),
  /重复/,
);
assert.throws(
  () => taskDecision({ ...carry, points: [null] }, payload),
  /对象/,
);
const park = { action: "park_arm", arm: group.id };
assert.deepEqual(
  taskDecision(park, { ...payload, sensors: { arm: group.id } }),
  park,
);
assert.deepEqual(taskDecision({ ...park, arm: "both" }, payload), {
  action: "park_arm",
  arm: "both",
});
assert.throws(
  () => taskDecision({ ...park, arm: "unknown" }, payload),
  /Invalid park_arm/,
);
const nested = taskDecision(
  {
    action: {
      type: "move_tcp",
      arm: group.id,
      points: [{ ref: "mark" }, { ref: "home" }],
      duration_s: 4,
      allow_slowdown: true,
    },
  },
  payload,
);
assert.deepEqual(nested, {
  action: "move_tcp",
  arm: group.id,
  points: [
    { ref: "mark", duration_s: 2 },
    { ref: "home", duration_s: 2 },
  ],
  allow_slowdown: true,
});
assert.throws(
  () =>
    taskDecision(
      { action: { type: "move_tcp", arm: group.id }, arm: "right_arm" },
      payload,
    ),
  /重复/,
);
assert.throws(
  () =>
    taskDecision(
      { action: "move_tcp", points: [{ duration_s: 1 }], duration_s: 1 },
      payload,
    ),
  /重复/,
);
assert.throws(
  () =>
    taskDecision(
      { action: "move_tcp", points: [{}], duration_s: 1, speed_m_s: 1 },
      payload,
    ),
  /重复/,
);
assert.throws(
  () =>
    taskDecision(
      { action: "move_head", tilt_deg: 15, pan_deg: 0, duration_s: -1 },
      payload,
    ),
  /正数/,
);
task.accept({ action: "observe", landmarks: { estimated: xyz_m } });
assert.deepEqual(task.references().estimated, xyz_m);
assert.throws(
  () => task.accept({ action: "observe", landmarks: { home: xyz_m } }),
  /地标名称/,
);
assert.throws(
  () => task.accept({ action: "observe", landmarks: { estimated: [0, 1] } }),
  /三维地标/,
);

const look = new MotionExecutor(driver, (options) =>
  createPlant(mj, { ...options, objects: [] }),
);
const head = taskDecision(
  { action: "move_head", pan_deg: 0, tilt_deg: 20, duration_s: 1 },
  payload,
);
assert.throws(
  () => look.submit({ ...head, duration_s: 0.01 }),
  (e) => e.detail?.suggested_duration_s >= 0.5,
);
assert.equal(look.time, 0);
const scan = look.submit(head);
assert.equal(scan.plan.until, 1);
look.advance(1);
look.checkpoint();
const sensors = look.feedback().sensors;
assert.equal(sensors.arm, undefined);
assert.equal(sensors.measured_arm, group.id);
assert.equal(sensors.parked, true);
assert.ok(Math.abs(sensors.tilt_deg - 20) < 1);
look.submit({
  action: "move_tcp",
  arm: "right_arm",
  points: [{ duration_s: 0.5 }],
});
assert.equal(look.group.id, "right_arm");
look.dispose();
const shared = payload.robot.shared_ik;
assert.ok(shared.xy_m.length);
assert.equal(createController(6).capabilities(null, true).shared_ik, undefined);
for (const arm of driver.standard) {
  for (const [x, y] of shared.xy_m) {
    // Isolated endpoints may both solve while the path crosses a singularity.
    compileMotion(
      driver.standard,
      {
        arm: arm.id,
        allow_slowdown: true,
        points: [
          { xyz_m: [x, y, shared.z_m.at(-1)], duration_s: 3 },
          { xyz_m: [x, y, shared.z_m[0]], duration_s: 1.4 },
        ],
      },
      { time: 0, docked: true },
    );
    let q = arm.initial;
    for (const z of [...shared.z_m].reverse()) {
      q = arm.solvePose({ x: x / 0.3, z: -y / 0.3, y: z / 0.3 }, q);
      assert.ok(q);
      validateSetpoint(arm, { width: arm.opening / 0.3, q }, 0);
    }
  }
}
console.log(
  "PASS Flash action variants, bounded head motion, free arm selection and shared IK samples",
);

// The physical time and measured angle, including a head-only action,
// must be available to the next decision without consulting the renderer.
const history = look.recent.at(-1);
assert.equal(history.action, "move_head");
assert.equal(history.duration_ms, 1000);
assert.ok(Math.abs(history.tilt_deg - 20) < 1);

assert.deepEqual(taskDecision({ action: "plan", plan: "先测量" }, payload), {
  action: "observe",
  plan: "先测量",
});
assert.throws(
  () =>
    taskDecision(
      { action: "plan", plan: "先测量", points: [{ duration_s: 1 }] },
      payload,
    ),
  /未知字段/,
);
