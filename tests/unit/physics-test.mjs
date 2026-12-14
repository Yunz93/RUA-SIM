import {
  dynamics,
  loadPhysics,
  trajectory,
  ends,
} from "../../src/simulation/physics.js";
import assert from "node:assert/strict";
const mj = await loadPhysics();
const results = [];
for (const [kind, w, h, d] of [
  ["box", 0.39, 0.39, 0.39],
  ["box", 0.42, 0.25, 0.31],
  ["can", 0.32, 0.42, 0.32],
  ["ball", 0.32, 0.32, 0.32],
  ["can", 0.42, 0.12, 0.42],
]) {
  for (const friction of [1, 0.02]) {
    const o = { kind, w, h, d, x: 0.16, z: 0.63, mass: 0.12 };
    const tray = { kind: "tray", x: 1.29, z: 0.1, w: 1.04, d: 0.89 };
    const home = { x: 0.41, y: 1.05, z: 0.39 },
      start = { x: o.x, y: h / 2, z: o.z },
      end = { x: tray.x, y: h / 2 + 0.144, z: tray.z };
    const sim = dynamics(
      mj,
      [o, tray],
      [[-0.99, -0.18]],
      friction,
      o,
      home,
      tray,
    );
    let s;
    for (const t of ends.slice(1)) {
      s = sim.advance(t, (time) => trajectory(time, home, start, end, w));
      if (t === 4.2) assert.equal(s.contacts, 2);
      assert.ok(Math.abs(s.time - t) < 1e-6);
    }
    assert.equal(s.contacts, 0);
    const passed =
      s.stable >= 1 &&
      s.peak > 0.08 &&
      s.grasped &&
      Math.abs(o.x - tray.x) < 0.1 &&
      Math.abs(o.z - tray.z) < 0.1;
    assert.equal(passed, friction === 1);
    if (passed) assert.ok(Math.abs(o.y - 0.059) < 0.001);
    results.push({
      kind,
      width_mm: w * 300,
      height_mm: h * 300,
      friction,
      peak_mm: Number((s.peak * 1000).toFixed(2)),
      passed,
    });
    sim.dispose();
  }
}
console.table(results);
