import assert from "node:assert/strict";
import { g2Groups } from "../../src/simulation/g2.js";
import { loadPhysics } from "../../src/simulation/plant.js";
import { exportEpisode } from "../../src/simulation/teleop-recorder.js";
import { createTeleop } from "../../src/simulation/teleop.js";

const objects = [1, -1].map((side, i) => ({
  id: String(i),
  x: side * 0.93,
  z: -0.86,
  w: 0.24,
  h: 0.24,
  d: 0.24,
  kind: "box",
  mass: 0.12,
}));
const sim = createTeleop(await loadPhysics(), g2Groups(), objects, 1);
function move(seconds, right = 0, forward = 0, up = 0) {
  sim.hands.forEach((h, i) => (h.motion = [i ? -right : right, forward, up]));
  const reading = sim.advance(seconds);
  assert.equal(reading.fault, "");
}
try {
  move(1.6);
  assert.ok(sim.ready);
  sim.recording.start();
  move(0.41, 1);
  move(0.21, 0, 1);
  move(1.16, 0, 0, -1);
  move(0.4);
  sim.grip(0);
  sim.grip(1);
  move(1);
  assert.deepEqual(
    sim.hands.map((h) => h.contacts),
    [2, 2],
  );
  move(0.8, 0, 0, 1);
  move(0.6);
  assert.ok(objects.every((o) => o.y * 0.3 > 0.1));
  const demo = sim.recording.stop();
  for (const hz of [100, 50, 20]) {
    const saved = JSON.parse(JSON.stringify(exportEpisode(demo, hz, "lift")));
    assert.equal(saved.steps.at(-1).action.q_cmd.length, 14);
    assert.equal(saved.steps.at(-1).obs.q_meas.length, 14);
    const layout = structuredClone(saved.meta.layout);
    const replay = createTeleop(
      await loadPhysics(),
      g2Groups(),
      layout,
      saved.meta.friction,
      saved,
    );
    while (!replay.finished) assert.equal(replay.advance(0.037).fault, "");
    assert.deepEqual(
      replay.hands.map((h) => h.contacts),
      [2, 2],
    );
    const error = Math.max(
      ...objects.map(
        (o, i) =>
          300 * Math.hypot(...["x", "y", "z"].map((k) => o[k] - layout[i][k])),
      ),
    );
    console.log("replay", hz, "Hz", error, "mm");
    assert.ok(error < 1);
    replay.dispose();
  }
  sim.recording.start();
  move(0.12);
  sim.grip(0);
  move(0.8);
  assert.ok(objects[0].y * 0.3 < 0.002);
  assert.ok(objects[1].y * 0.3 > 0.1);
  assert.deepEqual(
    sim.hands.map((h) => h.contacts),
    [0, 2],
  );
  const late = sim.recording.stop("interrupted");
  const copy = structuredClone(late.meta.layout);
  const replay = createTeleop(
    await loadPhysics(),
    g2Groups(),
    copy,
    late.meta.friction,
    late,
  );
  try {
    replay.advance(1);
    assert.equal(late.meta.status, "interrupted");
    assert.deepEqual(
      replay.hands.map((h) => h.contacts),
      [0, 2],
    );
    for (const [i, o] of copy.entries())
      assert.ok(Math.abs(o.y - objects[i].y) < 0.001);
  } finally {
    replay.dispose();
  }
  sim.grip(1);
  move(0.8);
  assert.ok(objects.every((o) => o.y * 0.3 < 0.002));
  console.log(
    "PASS simultaneous G2 grasp, lift and independent release under gravity",
  );
} finally {
  sim.dispose();
}
