import assert from "node:assert/strict";
import { Mission } from "../../src/planning/mission.js";
import { taskDecision } from "../../src/planning/actions.js";
import { createController } from "../../src/robots/controller.js";
import { MotionExecutor, atHome } from "../../src/simulation/executor.js";
import { loadPhysics, createPlant } from "../../src/simulation/plant.js";
import { validateSetpoint } from "../../src/simulation/servo.js";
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
assert.throws(
  () =>
    execution.submit({
      action: "move_tcp",
      arm: driver.standard[1].id,
      points: [{ duration_s: 0.5 }],
    }),
  /park_arm/,
);
assert.deepEqual(execution.feedback(), before);
assert.equal(execution.active, false);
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
