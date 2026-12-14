import assert from "node:assert/strict";
import {
  ControlLoop,
  maxRounds,
  liveObservation,
  actionsFor,
} from "../../src/planning/loop.js";
import {
  PlanningInterruption,
  decideAction,
  validateGoal,
  validateDecision,
} from "../../src/planning/planner.js";

for (const bad of [
  { action: "move", joints: [], points: [] },
  { action: "release" },
  { action: "retry" },
  { action: "finish", points: [] },
]) {
  assert.throws(() => validateDecision(bad), PlanningInterruption);
}
const pending = [],
  applied = [],
  failed = [];
const run = new ControlLoop(
  "test",
  (stage, signal) => {
    const req = Promise.withResolvers();
    pending.push({ ...req, signal });
    return req.promise;
  },
  (d) => applied.push(d.action),
  (e) => failed.push(e),
);
const first = run.observe("goal");
const second = run.observe("goal");
assert.ok(pending[0].signal.aborted);
pending[1].resolve({ action: "goal" });
pending[0].resolve({ action: "stale" });
await Promise.all([first, second]);
assert.deepEqual(applied, ["goal"]);
run.paused = true;
await run.observe("moved");
assert.equal(run.round, 2);
run.paused = false;
for (let i = 2; i < maxRounds; i++) {
  const wait = run.observe("moved");
  run.cancel();
  pending[i].reject(Error("aborted"));
  await wait;
}
await run.observe("moved");
assert.deepEqual(failed, ["已达到闭环决策上限"]);
assert.equal(pending.length, maxRounds);
assert.equal(run.history.length, 1);
const [obj] = liveObservation([
  { x0: 2, x: 1, z: 1, y: 0.2, h: 0.2, w: 1, d: 1 },
]);
assert.deepEqual(obj.xyz_m, [0.3, -0.3, 0.09]);
assert.throws(() => validateGoal({}, []), /未找到明确/);
for (const [stage, contacts, friction, expected] of [
  ["aligned", 0, 0.02, "grip_firm"],
  ["closed", 1, 1, "carry_firm"],
  ["closed", 2, 1, "carry"],
  ["failed", 0, 1, "retry"],
]) {
  const feedback = { contacts, friction };
  assert.equal(
    await decideAction(
      { mode: "local" },
      { feedback, allowed_actions: actionsFor(stage, feedback) },
    ),
    expected,
  );
}
console.log("PASS loop cancellation, limit, observation, offline policy");

const interrupted = new ControlLoop(
  "test",
  async () => {
    throw new PlanningInterruption("timeout", 10);
  },
  assert.fail,
  assert.fail,
);
await interrupted.observe("dock");
interrupted.paused = true;
interrupted.cancel();
await new Promise((resolve) => setTimeout(resolve, 40));
assert.equal(interrupted.round, 1);
assert.equal(interrupted.stage, "dock");
const limited = new ControlLoop(
  "test",
  async () => {
    throw new PlanningInterruption("429", 30000);
  },
  assert.fail,
  assert.fail,
);
await limited.observe("closed");
assert.ok(limited.paused);
assert.equal(limited.stage, "closed");
assert.equal(limited.round, 1);
limited.cancel();

// Reproduce HTTP 200 arriving early while the model is still generating JSON.
// The fixture never makes a network request and never supplies a credential.
const { mock } = await import("node:test");
const { decideVisual, visionOptions } =
  await import("../../src/planning/planner.js");
const flash = {
  mode: "chat",
  model: "deepseek-flash",
  url: "https://api.deepseek.com",
};
const jpeg = "data:image/jpeg;base64,dGVzdA==";
assert.deepEqual(visionOptions("https://example.com", flash.model), {});
assert.deepEqual(visionOptions(flash.url, "other-model"), {});
assert.deepEqual(visionOptions(flash.url, flash.model, "fast"), {
  thinking: { type: "disabled" },
});
mock.timers.enable({ apis: ["setTimeout"] });
const originalFetch = globalThis.fetch;
try {
  for (const perception of ["vision", "assisted"]) {
    const controller = new AbortController();
    const messages = [];
    const config = { ...flash, perception };
    const estimates = {
      target: [0.21, 0.2, 0.03],
      destination: [0, 0.2, 0.08],
    };
    const turn = (signal, headers) =>
      decideVisual(
        config,
        {
          instruction: "抓放",
          estimates,
          round: 2,
          history: [{ action: "focus" }],
        },
        jpeg,
        signal,
        (e) => messages.push(e),
        headers,
      );
    let wire;
    let answer = {
      action: "cube",
      target_px: [112, 156],
      destination_px: [318, 367],
      clearance_m: 0.04,
      destination_surface_m: 0.01,
    };
    globalThis.fetch = async (_, options) => {
      wire = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify(answer) } }],
          }),
      };
    };
    const initial = (extra = {}, cfg = {}) =>
      decideVisual(
        { ...config, ...cfg },
        {
          round: 1,
          robot: { camera: "head" },
          assistance: { depth_mm: [[1]], regions: [] },
          ...extra,
        },
        jpeg,
      );
    const focus = await initial();
    assert.ok(focus.quickCube);
    assert.equal(wire.thinking.type, "disabled");
    assert.equal(wire.messages[1].content[1].image_url.url, jpeg);
    const firstPayload = JSON.parse(wire.messages[1].content[0].text);
    assert.ok(!firstPayload.robot && !firstPayload.assistance?.depth_mm);
    assert.equal(!!firstPayload.assistance, perception === "assisted");
    answer = { action: "move", points: [{ duration_s: 1 }] };
    await assert.rejects(initial(), /复核/);
    // An uncertain initial read must never enter the motion executor.
    // Retry once using a fresh observation and the original localizer.
    answer = { action: "review" };
    const reviewed = Promise.withResolvers();
    const reviewLoop = new ControlLoop(
      "抓放",
      (_stage, _signal, previous_request_error) =>
        initial({ round: reviewLoop.round, previous_request_error }),
      reviewed.resolve,
      reviewed.reject,
    );
    await reviewLoop.observe("observe");
    assert.equal(reviewLoop.history.length, 0);
    assert.equal(reviewLoop.paused, false);
    answer = { action: "focus", target_px: [1, 1], grasp_z_m: 0.03 };
    mock.timers.tick(1);
    assert.deepEqual(await reviewed.promise, answer);
    assert.equal(reviewLoop.round, 2);
    assert.equal(wire.reasoning_effort, "low");
    assert.equal(
      JSON.parse(wire.messages[1].content[0].text).stage,
      "localize",
    );
    for (const args of [
      [{ round: 2 }],
      [{ rejection: {} }],
      [{ previous_request_error: "retry" }],
      [{ estimates }],
      [{}, { visionEffort: "low" }],
    ]) {
      await initial(...args);
      assert.equal(wire.thinking.type, "enabled");
      assert.equal(wire.reasoning_effort, "low");
      assert.ok(JSON.parse(wire.messages[1].content[0].text).robot);
    }
    await initial({}, { url: "https://fixture.invalid" });
    assert.ok(!wire.thinking);
    const headers = Promise.withResolvers();
    const body = Promise.withResolvers();
    globalThis.fetch = async (_, options) => {
      const request = JSON.parse(options.body);
      assert.equal(request.thinking.type, "enabled");
      assert.equal(request.reasoning_effort, "low");
      const data = JSON.parse(request.messages[1].content[0].text);
      assert.equal(data.stage, "plan_motion");
      assert.deepEqual(data.missing, []);
      assert.match(request.messages[0].content, /Localization is COMPLETE/);
      options.signal.addEventListener("abort", () =>
        body.reject(options.signal.reason),
      );
      return { status: 200, ok: true, text: () => body.promise };
    };
    const work = turn(controller.signal, headers.resolve);
    await headers.promise;
    mock.timers.tick(32000);
    body.resolve(
      JSON.stringify({
        choices: [
          {
            message: {
              content: '{"action":"move","points":[{"duration_s":1}]}',
            },
          },
        ],
      }),
    );
    assert.equal((await work).action, "move");
    assert.equal(messages.at(-1).timeout_ms, 120000);
    assert.equal(typeof messages.at(-1).headers_ms, "number");
    for (const cancel of [false, true]) {
      const entered = Promise.withResolvers();
      const ac = new AbortController();
      globalThis.fetch = async (_, options) => ({
        status: 200,
        ok: true,
        text: () =>
          new Promise((resolve, reject) => {
            entered.resolve();
            options.signal.addEventListener("abort", () =>
              reject(options.signal.reason),
            );
          }),
      });
      const pending = turn(ac.signal);
      await entered.promise;
      if (cancel) ac.abort();
      else mock.timers.tick(120000);
      await assert.rejects(
        pending,
        cancel
          ? /请求已取消/
          : (e) => e.delay === null && /120 秒.*未收完/.test(e.message),
      );
    }
    globalThis.fetch = async () => ({ status: 504, ok: false });
    const paused = new ControlLoop(
      "test",
      (_, signal) => turn(signal),
      assert.fail,
      assert.fail,
    );
    await paused.observe("feedback");
    assert.ok(paused.paused);
    assert.equal(paused.round, 1);
    assert.match(paused.notice, /504.*暂停/);
    paused.cancel();
  }
} finally {
  globalThis.fetch = originalFetch;
  mock.timers.reset();
}
console.log(
  "PASS delayed vision response, timeouts, cancellation and manual resume",
);

// Project a 72 mm cube from 792 mm above the table. The camera sees
// its top as 24x24 pixels at a table-plane scale of 3.3 mm/px.
const { measureCube, locate } =
  await import("../../src/planning/perception.js");
function topFrame({
  width = 24,
  assisted = false,
  depthZ = 0.072,
  left = 100,
} = {}) {
  const rgb = new Uint8Array(640 * 480 * 4);
  for (let y = 100; y < 124; y++)
    for (let x = left; x < left + width; x++)
      rgb[4 * (640 * y + x)] = assisted && x > 110 ? 160 : 230;
  const unproject = ([x, y], z) => [
    (x - 111.5) * 0.0033,
    (y - 111.5) * 0.0033,
    z ?? (x >= left && x < left + width && y >= 100 && y < 124 ? depthZ : 0),
  ];
  return {
    calibration: { origin_m: [0, 0, 0.792] },
    unproject,
    measureCube: (px) => measureCube(rgb, px, unproject, 0.792, assisted),
  };
}
const cubeFocus = {
  quickCube: true,
  target_px: [103, 108],
  destination_px: [320, 350],
  clearance_m: 0.04,
  destination_surface_m: 0.01,
};
for (const assisted of [true, false]) {
  const refs = locate(topFrame({ assisted }), cubeFocus);
  assert.ok(Math.abs(refs.target[2] - 0.036) < 0.0001);
  assert.ok(Math.hypot(...refs.target.slice(0, 2)) < 0.0001);
  assert.ok(Math.abs(refs.destination[2] - 0.076) < 0.0001);
}
for (const config of [
  { width: 11 },
  { left: 0 },
  { assisted: true, depthZ: 0.04 },
]) {
  assert.throws(() => locate(topFrame(config), cubeFocus), /重新定位/);
}
assert.throws(
  () => locate(topFrame(), { ...cubeFocus, clearance_m: 0 }),
  /复核/,
);
console.log("PASS initial visual measurement, depth and uncertainty checks");
