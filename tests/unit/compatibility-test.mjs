import assert from "node:assert/strict";
import { Group, Vector3, Quaternion } from "three";
import { createController } from "../../src/robots/controller.js";
import { bindRobot, PathError } from "../../src/simulation/control.js";
import {
  decideTask,
  plannerEndpoint,
  validateConfig,
} from "../../src/planning/planner.js";
import { taskDecision } from "../../src/planning/actions.js";
import { remoteModes, providers } from "../../src/planning/providers/index.js";

// Three orthogonal sliders exercise the imported-chain adapter and SI limits.
function serial() {
  const joints = [0, 1, 2].map((i) => ({
    name: "axis" + i,
    parent: "j" + i,
    child: "j" + (i + 1),
    type: "prismatic",
    offset: new Vector3(),
    rotation: new Quaternion(),
    axis: new Vector3().setComponent(i, 1),
    min: -0.5,
    max: 0.5,
    velocity: 1,
    effort: 40,
    set() {},
  }));
  const root = new Group();
  return bindRobot(
    { root: "j0", joints, links: new Map([["j3", root]]) },
    root,
    {
      tip: "j3",
      tcp: [0, 0, 0],
      base: [0, 0],
      opening: 0.125,
      jaws: [],
      order: joints.map((j) => j.name),
      seed: [0, 0, 0],
    },
  );
}
const jpeg = "data:image/jpeg;base64,Y2FtZXJh";
const instruction = "抓取方块";
const items = [
  { id: "a", role: "target" },
  { id: "b", role: "destination" },
];
const goal = { skill: "pick_place", target: "a", destination: "b" };
const estimates = { target: [0, 0, 0.04], destination: [0.1, 0, 0.1] };
const original = globalThis.fetch;
let cases = 0;
try {
  for (const type of ["6", "7", "2", "custom", "g2"]) {
    const robot = createController(type, type === "custom" ? serial() : null);
    const head = type === "g2";
    const rig = robot.rig(true);
    const sensors = robot.sensors({ rig });
    const unlocated = robot.capabilities(null, true, false);
    assert.equal(unlocated.actions.includes("move_tcp"), true);
    assert.equal(unlocated.actions.includes("move_head"), head);
    assert.equal(robot.scan({ pan_deg: 0, tilt_deg: 10 }) !== null, head);
    assert.equal(robot.scan({ pan_deg: 60, tilt_deg: 10 }), null);
    assert.equal("pan_deg" in sensors, head);
    const group = robot.standard[0];
    const bound = { group, posture: "standard" };
    assert.deepEqual(
      robot.capabilities(bound, true).arms.map((g) => g.id),
      [group.id],
    );
    const path = {
      arm: group.id,
      posture: "standard",
      points: [{ ref: "home", offset_m: [0, 0, 0.01], duration_s: 1 }],
    };
    if (robot.standard.length > 1)
      assert.throws(
        () =>
          robot.compile({ ...path, arm: robot.standard[1].id }, bound, {
            time: 0,
          }),
        PathError,
      );
    if (!head)
      assert.throws(
        () => robot.compile({ ...path, dock_s: 1 }, null, { time: 0 }),
        PathError,
      );
    if (type === "custom")
      assert.equal(unlocated.arms[0].velocity_limits[0].unit, "m/s");
    for (const mode of remoteModes) {
      const config = {
        mode,
        url: providers[mode].defaultURL ?? "https://fixture.invalid",
        key: "fixture-credential",
        model: mode === "deepseek" ? "deepseek-flash" : "fixture",
        skill: "goal.skill",
        target: "goal.target",
        destination: "goal.destination",
      };
      let answer, wire, system;
      const logs = [];
      const trace = (x) => logs.push(x);
      globalThis.fetch = async (url, { headers, body, redirect }) => {
        assert.equal(url, plannerEndpoint(config));
        assert.equal(redirect, "error");
        assert.ok(!body.includes(config.key) && !url.includes(config.key));
        const req = JSON.parse(body);
        const text = JSON.stringify(answer);
        let response;
        if (mode === "anthropic") {
          assert.match(url, /\/v1\/messages$/);
          assert.equal(headers["x-api-key"], config.key);
          assert.ok(!headers.Authorization);
          const parts = req.messages[0].content;
          system = req.system;
          wire = JSON.parse(parts.at(-1).text);
          if (parts.length === 2)
            assert.equal(parts[0].source.data, "Y2FtZXJh");
          response = {
            content: [
              { type: "thinking", thinking: "private-thought" },
              {
                type: "text",
                text: "\x60\x60\x60json\n" + text + "\n\x60\x60\x60",
              },
            ],
          };
        } else if (mode === "gemini") {
          assert.match(url, /\/v1beta\/models\/fixture:generateContent$/);
          assert.equal(headers["x-goog-api-key"], config.key);
          assert.ok(!headers.Authorization);
          const parts = req.contents[0].parts;
          system = req.systemInstruction.parts[0].text;
          wire = JSON.parse(parts[0].text);
          if (parts.length === 2)
            assert.equal(parts[1].inlineData.data, "Y2FtZXJh");
          response = {
            candidates: [
              {
                content: {
                  parts: [{ thought: true, text: "private-thought" }, { text }],
                },
              },
            ],
          };
        } else {
          assert.equal(headers.Authorization, "Bearer " + config.key);
          if (mode === "http") {
            wire = req;
            response = {
              ...(answer.skill ? { goal: answer } : answer),
              observation_id: req.observation_id,
            };
          } else {
            system = req.messages[0].content;
            const value = req.messages[1].content;
            wire = JSON.parse(
              typeof value === "string" ? value : value[0].text,
            );
            if (Array.isArray(value))
              assert.equal(value[1].image_url.url, jpeg);
            assert.equal(
              !!req.thinking,
              mode === "deepseek" &&
                (Array.isArray(value) || wire.type === "task_observation"),
            );
            response = {
              choices: [
                {
                  message: {
                    content: [{ type: "text", text }],
                    reasoning_content: "private-thought",
                  },
                },
              ],
            };
          }
        }
        assert.equal(
          body.includes("Y2FtZXJh"),
          wire.type === "visual_observation",
        );
        return Response.json(response);
      };
      for (const perception of ["truth", "vision", "assisted"]) {
        const c = { ...config, perception };
        validateConfig(c);
        const caps = robot.capabilities(null, perception !== "truth");
        const motion = { action: "move_tcp", ...path };
        answer = motion;
        const result = await decideTask(
          c,
          {
            instruction,
            round: 2,
            stage: "observe",
            robot: { ...caps, friction: 1, objects: items },
            sensors: { ...sensors, placed: true, grasped: true },
            history: [
              { round: 1, stage: "start", action: "observe", objects: items },
            ],
            landmarks: estimates,
            assistance: { depth_mm: [[100]] },
            objects: items,
            initial_xyz_m: { a: [0.1, 0.2, 0.03] },
            goal,
            friction: 1,
            selected_goal: goal,
          },
          jpeg,
          undefined,
          trace,
        );
        assert.equal(wire.version, "4.0");
        assert.ok(
          !wire.skills && !wire.missing && !wire.goal && !wire.selected_goal,
        );
        if (perception === "truth") {
          assert.equal(wire.type, "task_observation");
          assert.deepEqual(wire.objects, items);
          assert.deepEqual(wire.initial_xyz_m, { a: [0.1, 0.2, 0.03] });
        } else {
          assert.equal(wire.initial_xyz_m, undefined);
          assert.equal(wire.robot.camera, head ? "head" : "fixed");
          assert.equal(!!wire.assistance, perception === "assisted");
          assert.doesNotMatch(
            JSON.stringify(wire),
            /"(objects|goal|selected_goal|friction|mass_kg|placed|grasped)":/,
          );
          if (!head && mode !== "http")
            assert.doesNotMatch(system, /G2|dock_s|pan_deg/);
        }
        assert.equal(result.action, "move_tcp");
        const { next } = robot.compile(result, null, { time: 0 });
        assert.equal(next.group, group);
        assert.ok(next.until >= 1);
        const end = next.command(next.until);
        assert.ok(Math.abs((end.p.y - group.home.y) * 0.3 - 0.01) < 1e-6);
        const { width_mm, duration_s } = taskDecision(
          { action: "set_gripper", width_mm: 70, duration_s: 1 },
          wire,
        );
        const close = { points: [{ width_mm, duration_s }] };
        const { next: grip } = robot.compile(
          { ...close, arm: group.id, posture: bound.posture },
          bound,
          { time: next.until, previous: end },
        );
        assert.equal(grip.dockSeconds, 0);
        assert.ok(Math.abs(grip.command(grip.until).width * 300 - 70) < 1e-6);
        assert.throws(
          () =>
            robot.compile(
              { ...path, points: [{ width_mm: 500, duration_s: 1 }] },
              bound,
              { time: next.until, previous: end },
            ),
          /超出行程/,
        );
        assert.doesNotMatch(
          JSON.stringify(logs),
          /fixture-credential|private-thought|Y2FtZXJh/,
        );
        cases++;
      }
    }
  }
} finally {
  globalThis.fetch = original;
}
assert.throws(() =>
  plannerEndpoint({
    mode: "gemini",
    url: "https://example.invalid",
    model: "../escape",
  }),
);
const validateDecision = (raw) =>
  taskDecision(raw, { robot: { actions: ["set_gripper"] } });
assert.throws(() =>
  validateDecision({
    action: "set_gripper",
    width_mm: 50,
    duration_s: 1,
    xyz_m: [0, 0, 0],
  }),
);
assert.throws(() => validateDecision({ action: "move_joints", q: [0] }));
console.log(
  "PASS",
  cases,
  "robot / provider / perception combinations with local fixtures",
);
