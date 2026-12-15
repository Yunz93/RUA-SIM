import {
  analyzeDepth,
  cameraWidth,
  cameraHeight,
  invalidAxis,
} from "../../src/runtime/kernel.ts";
import assert from "node:assert/strict";
import { createPlant, loadPhysics } from "../../src/simulation/plant.js";
import { g2Groups, planStation } from "../../src/simulation/g2.js";
import { integrate } from "../../src/runtime/physics-batch.ts";
import { SimulationClock } from "../../src/runtime/clock.ts";

assert.equal(invalidAxis([{ type: "continuous" }], [null]), 0);
const rgba = new Uint8ClampedArray(cameraWidth * cameraHeight * 4);
const packed = new Uint8Array(rgba.length).fill(255);
for (let y = 0; y < 8; y++)
  for (let x = 0; x < 10; x++) {
    const i = 4 * ((cameraHeight - 1 - y) * cameraWidth + x);
    packed.fill(0, i, i + 4);
    rgba[4 * (y * cameraWidth + x)] = 255;
  }
const { regions, depth } = analyzeDepth(rgba, packed, 0.1, 100);
assert.deepEqual(regions, [
  { bbox_px: [0, 0, 9, 7], tone: "warm", area_px: 80 },
]);
assert.equal(depth[0], 30);
assert.equal(depth[10], 0);
const mj = await loadPhysics();
const a = { kind: "box", x: 0.93, z: -0.86, w: 0.24, h: 0.24, d: 0.24 };
const b = { kind: "tray", x: 0, z: -0.83, w: 1.04, h: 0.16, d: 0.89 };
const { plan } = planStation(g2Groups(), [a, b], a, b);
let model, data;
const backend = (batch) => {
  if (!model) {
    model = mj.MjModel.from_xml_string(batch.xml);
    data = new mj.MjData(model);
  }
  return integrate(mj, model, data, batch);
};
const make = (backend) =>
  createPlant(mj, {
    objects: [{ ...a }, b],
    home: plan.group.home,
    group: plan.group,
    backend,
  });
const baseline = make();
const background = make(backend);
try {
  for (let k = 1; k <= 210; k++) {
    const time = k / 20;
    if (k === 8) await background.prepare(time + 0.1, plan.command); // cancelled batch
    if (k !== 35) {
      const commit = await background.prepare(time, plan.command);
      assert.equal(commit(), true);
    }
    const expected = baseline.advance(time, plan.command);
    const actual = background.advance(time, plan.command);
    assert.deepEqual(actual, expected, "different feedback at " + time + " s");
  }
  const stale = await background.prepare(10.6, plan.command);
  background.resetClock();
  assert.equal(stale(), false);
} finally {
  baseline.dispose();
  background.dispose();
  data?.delete();
  model?.delete();
}
const clock = new SimulationClock();
const gate = Promise.withResolvers();
const waiting = clock.tick(performance.now() + 500, async (dt, current) => {
  assert.equal(dt, 0.15);
  await gate.promise;
  assert.ok(!current());
});
await clock.tick(performance.now(), () => assert.fail("overlapping batches"));
clock.restart();
gate.resolve();
await waiting;
console.log(
  "PASS 5,250 ticks with identical G2 feedback, including dropped and synchronous batches",
);
