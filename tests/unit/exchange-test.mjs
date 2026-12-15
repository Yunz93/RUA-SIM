import assert from "node:assert/strict";
import {
  exchangeState,
  compileTransfer,
  rememberRejection,
  routes,
  exchanged,
} from "../../src/simulation/exchange.js";
import { exchangeScore } from "../../src/simulation/scoring.js";
import {
  g2Groups,
  wholeError,
  homeErrors,
  parked,
} from "../../src/simulation/g2.js";
import { dynamics, loadPhysics } from "../../src/simulation/physics.js";
import { wantsExchange, localPair } from "../../src/planning/tasks/exchange.js";
import { liveObservation } from "../../src/planning/loop.js";

assert.ok(wantsExchange("交换两个物品的位置"));
assert.ok(wantsExchange("Swap the two objects"));
assert.ok(!wantsExchange("不要交换，只移动蓝色小方块"));
assert.ok(!wantsExchange("把橙色小方块放进托盘"));
const a = {
  id: "a",
  kind: "box",
  name: "橙色小方块",
  x: 0.93,
  y: 0,
  z: -0.86,
  h: 0.24,
  w: 0.24,
  d: 0.24,
};
const c = { ...a, name: "蓝色小方块", id: "c", x: -0.93 };
const b = {
  id: "b",
  name: "灰色托盘",
  kind: "tray",
  x: 0,
  y: 0,
  z: -0.83,
  h: 0.16,
  d: 0.89,
  w: 1.04,
};
const objects = [a, b, c],
  items = liveObservation(objects);
assert.deepEqual(localPair("交换两个物品的位置", items).ids, ["a", "c"]);
assert.deepEqual(
  localPair("Swap the orange and blue cubes", [
    ...items,
    { ...a, id: "d", name: "青色小圆柱", role: "target" },
  ]).ids,
  ["a", "c"],
);
assert.deepEqual(localPair("互换 #c 和 #a", items).ids, ["c", "a"]);
assert.throws(() => localPair("交换 #a 和 #b", items));
assert.throws(() =>
  localPair("交换两个物品", items.concat({ ...items[0], id: "d" })),
);
const pair = [1, -1].map((h) => ({
  center: [h * 0.279, 0.258, 0.036],
  height: 0.072,
  width: 0.072,
  depth: 0.072,
}));
const surface = [0, 0.249, 0.0177];
const state = exchangeState(pair, surface);
const slots = structuredClone(state.slots);
const gs = g2Groups();
const arm = {
  id: "test",
  home: { x: 0, y: 1, z: 0 },
  opening: 0.1,
  reachable: () => true,
};
assert.equal(routes(exchangeState(pair, surface), [arm])[0].remaining, 2);
assert.deepEqual(
  routes(exchangeState(pair, surface), [{ ...arm, opening: 0.045 }]),
  [],
);
assert.throws(
  () =>
    compileTransfer(
      state,
      gs,
      { from: "A", to: "B", arm: "left_arm" },
      0,
      false,
    ),
  /空闲/,
);
assert.throws(
  () =>
    compileTransfer(
      state,
      gs,
      { from: "A", to: "P", arm: "right_arm" },
      0,
      false,
    ),
  (e) =>
    e.message.includes("UNREACHABLE") &&
    e.detail.failed_tcp_xyz_m.length === 3 &&
    e.detail.arm === "right_arm",
);
assert.deepEqual(state.at, ["A", "B"]);
const shifted = exchangeState(pair, [0.03, 0.249, 0.02]);
const initial = routes(shifted, gs);
assert.equal(initial[0].remaining, 3);
rememberRejection(shifted, { ...initial[0], lift_z_m: 0.8 });
assert.deepEqual(routes(shifted, gs), initial);
rememberRejection(shifted, initial[0]);
assert.deepEqual(
  routes(shifted, gs).map(({ from, to, arm }) => [from, to, arm]),
  initial.slice(1).map(({ from, to, arm }) => [from, to, arm]),
);
const mj = await loadPhysics();
const score = exchangeScore(objects, pair);
const rig = { gaze: { pan: 0, tilt: 0.39 } };
const arms = new Set();
let time = 0,
  sim,
  last;
try {
  for (let i = 0; i < 4; i++) {
    const move = routes(state, gs)[0];
    assert.equal(move.remaining, 3 - i);
    arms.add(move.arm);
    const plan = compileTransfer(state, gs, move, time, !!sim);
    const obj = score.matches[plan.object];
    sim ??= dynamics(
      mj,
      objects,
      [],
      1,
      obj,
      plan.group.home,
      b,
      { ...plan.group, dockSeconds: plan.dockSeconds, rig },
      true,
    );
    sim.selectTransfer(plan.group, obj, plan.goal);
    const reading = sim.advance(plan.until, plan.command);
    assert.ok(reading.grasped && reading.held && reading.peak > 0.04);
    assert.ok(reading.stable >= 1 && !reading.fingerContacts);
    assert.equal(wholeError(reading.whole), "");
    score.lifted.add(plan.object);
    state.at[plan.object] = move.to;
    assert.equal(score.passed(sim), i === 3);
    last = plan.command(plan.until);
    time = plan.until;
  }
  assert.equal(arms.size, 2);
  assert.ok(exchanged(state));
  assert.deepEqual(state.slots, slots);
  sim.watchPlacement(score.matches.map((o, i) => [o, score.goals[i]]));
  rig.withdraw = time + 0.2;
  rig.reverseSeconds = 1.4;
  const reading = sim.advance(time + 2.2, () => last);
  const err = homeErrors(reading.whole.body, parked(gs));
  assert.ok(
    err.position <= 0.005 && err.rotation <= 0.01 && err.joint <= 0.035,
  );
  assert.ok(score.passed(sim) && reading.settledFor >= 1);
  assert.ok(
    score.matches.every(
      (o, i) =>
        Math.hypot(
          o.x * 0.3 - score.goals[i][0],
          -o.z * 0.3 - score.goals[i][1],
        ) < 0.002,
    ),
  );
  console.log(
    "G2 exchange: rejected cross-reach, four transfers, stable placement and home verified",
  );
} finally {
  sim?.dispose();
}
