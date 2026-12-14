import { policyAdapter } from "../../src/planning/policies.js";
import assert from "node:assert/strict";
for (const kind of ["pi05", "lingbot"]) {
  let corrupt = false;
  const adapter = policyAdapter(kind, async (m) => {
    if (m.op !== "infer") return { op: m.op };
    const single = kind === "pi05";
    const q = single ? m.observation.state : m.observation.proprio;
    assert.equal(q.length, single ? 7 : 14);
    return {
      ...m,
      mode: "absolute_si",
      [single ? "actions" : "action_chunk"]: [corrupt ? [100] : q],
    };
  });
  const groups = ["left", "right"]
    .slice(0, kind === "pi05" ? 1 : 2)
    .map((id) => ({
      id,
      joints: Array.from({ length: 7 }, (_, i) => ({
        name: "J" + i,
        value: i * 0.01,
        min: -1,
        max: 1,
        unit: i === 6 ? "m" : "rad",
      })),
    }));
  const obs = {
    run_id: "r",
    instruction: "pick",
    groups,
    frames: { scene: "a", wrist: "b", left_wrist: "c", right_wrist: "d" },
  };
  assert.equal((await adapter.describe()).op, "describe");
  assert.equal((await adapter.infer(obs))[0]["left/J1"], 0.01);
  await assert.rejects(adapter.infer({ ...obs, frames: {} }), /相机/);
  const old = adapter.infer(obs);
  await adapter.cancel();
  await assert.rejects(old, /失效/);
  corrupt = true;
  await assert.rejects(adapter.infer(obs), /越界/);
  await adapter.reset();
}
console.log("PASS · 两种可选策略的网关报文、维度、取消与动作拒绝（模拟）");
