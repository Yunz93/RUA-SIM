import { manualClock } from "../simulation-clock.mjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
const p = await browser.newPage({ viewport: { width: 960, height: 640 } });
p.setDefaultTimeout(15000);
const errors = [];
p.on("pageerror", (e) => {
  console.error(e);
  errors.push(e.message);
});
const calls = [];
await p.addInitScript(manualClock);
const click = (selector) =>
  p
    .locator(selector)
    .first()
    .evaluate((b) => b.click());
const act = (a) => click('[data-action="' + a + '"]');
const frames = (n) =>
  p.evaluate(async (n) => {
    for (let i = 0; i < n; i++)
      await window.advanceFrame(
        performance.now() + 100000 + (window.tick = (window.tick || 0) + 160),
      );
  }, n);
let script;
await p.route("https://fixture.invalid/**", async (route) => {
  const content = route.request().postDataJSON().messages[1].content;
  const obs = JSON.parse(
    typeof content === "string" ? content : content[0].text,
  );
  calls.push(obs);
  console.log(
    obs.round,
    obs.stage,
    obs.sim_ms,
    obs.sensors.base,
    obs.rejection?.reason,
  );
  const reply = obs.rejection
    ? { action: "stop", reason: obs.rejection.reason }
    : (script[obs.round - 1] ?? { action: "stop" });
  await route.fulfill({
    json: { choices: [{ message: { content: JSON.stringify(reply) } }] },
    headers: { "Access-Control-Allow-Origin": "*" },
  });
});
async function run(instruction, mode, objects, steps, expected = "completed") {
  calls.length = 0;
  script = steps;
  await p.locator("#reader").setInputFiles({
    name: "scene.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: "4.0",
        friction: 1,
        type: "g2",
        sceneId: 3,
        objects,
        targetId: null,
        trayId: null,
      }),
    ),
  });
  await p.waitForFunction(() => !document.querySelector("#reader").value);
  await act("settings");
  await act("connection");
  await p.selectOption("#mode", "chat");
  await p.selectOption("#perception", mode);
  await p.fill("#url", "https://fixture.invalid");
  await p.fill("#model", "fixture");
  await click("#saveConnection");
  await p.fill("#instruction", instruction);
  await click("#startLoop");
  for (let i = 0; i < steps.length * 3 + 3; i++) {
    // Vision requests replace the decision label while the response is in flight.
    // Return the same status we checked so the next decision cannot race a second read.
    const state = await p.waitForFunction(
      () => {
        const label = document.querySelector("#status").textContent;
        return (
          !/决策中|等待重试|等待服务响应|等待完整回复/.test(label) && label
        );
      },
      null,
      { polling: 50, timeout: 30000 },
    );
    const label = await state.jsonValue();
    await state.dispose();
    if (!["转头观察中", "闭环执行中", "回到初始位姿"].includes(label)) break;
    await frames(36);
  }
  await click('[data-action="tab"][data-v="2"]');
  const report = JSON.parse(await p.locator("#logs pre").innerText());
  console.log(instruction, report.state, report.reason, report.result);
  assert.equal(report.state, expected);
  assert.equal(calls.length, steps.length);
  assert.ok(
    calls.every(
      (o) =>
        o.instruction === instruction &&
        !o.task &&
        !o.exchange &&
        !o.goal &&
        !o.missing,
    ),
  );
  assert.equal(report.goal.instruction, instruction);
  assert.deepEqual(errors, []);
  return report;
}
try {
  await p.goto(pathToFileURL(resolve("dist/RUA-SIM.html")).href);
  await p.waitForSelector("#play svg");
  await p.addStyleTag({
    content: "#canvas{width:16px!important;height:16px!important}",
  });
  await p.selectOption("#speed", "2");
  const answer = { action: "finish", answer: "已根据相机画面完成观察" };
  const scan = await run(
    "只观察，不要交换物品，报告看到什么",
    "vision",
    [],
    [
      {
        action: "move_head",
        pan_deg: 5,
        tilt_deg: 23,
        plan: "观察桌面",
        criteria: "描述画面",
      },
      answer,
    ],
  );
  assert.equal(scan.result.verification, "model");
  for (const [kind, system] of [
    ["decision", 2],
    ["head_motion", 1],
    ["camera", 0],
    ["return_end", 0],
  ]) {
    assert.equal(
      scan.events.find((e) => e.type === kind)?.system,
      system,
      kind,
    );
  }
  assert.deepEqual(
    scan.events.find((e) => e.type === "accepted").resources.map((r) => r.id),
    ["state", "head"],
  );
  assert.deepEqual(
    await p.locator("#systems .system > span:first-child").allTextContents(),
    ["S2", "S1", "S0"],
  );
  assert.equal(calls[1].plan, "观察桌面");
  assert.ok(
    calls[1].sim_ms > 0 && Math.abs(calls[1].sensors.tilt_deg - 23) < 1,
  );
  assert.ok(
    scan.events.some(
      (e) => e.type === "return_end" && e.deviation.joint < 0.035,
    ),
  );
  assert.ok(
    calls.every((o) => !o.objects && !o.assistance && !o.robot.friction),
  );
  assert.ok(!scan.events.some((e) => e.type === "path"));
  // Flash can name the active arm while parking and describe the other
  // arm in its plan. The plan must survive without driving an early switch.
  const park = {
    action: "park_arm",
    arm: "left_arm",
    plan: "先收回左臂，再换右臂。",
    criteria: "确认左臂已收回，右臂可以移动。",
  };
  await run(
    "收回左臂后换右臂",
    "vision",
    [],
    [
      {
        action: "move_tcp",
        arm: "left_arm",
        points: [{ xyz_m: [0.279, 0.258, 0.14], duration_s: 3.8 }],
      },
      park,
      {
        action: "move_tcp",
        arm: "right_arm",
        points: [{ xyz_m: [-0.279, 0.258, 0.14], duration_s: 3.8 }],
      },
      { action: "finish", answer: "已切换至右臂" },
    ],
  );
  assert.equal(calls[1].sensors.arm, "left_arm");
  assert.equal(calls[2].recent_motion.at(-1).action, "park_arm");
  assert.equal(calls[2].sensors.parked, true);
  assert.equal(calls[2].plan, park.plan);
  assert.equal(calls[2].criteria, park.criteria);
  assert.equal(calls[3].sensors.arm, "right_arm");
  assert.ok(calls.every((o) => !o.previous_request_error && !o.rejection));
  const base = await run(
    "静候三秒，前倾停靠后退回，再以标准姿态停靠",
    "truth",
    [],
    [
      { action: "wait", duration_s: 3 },
      { action: "set_posture", posture: "forward", dock_s: 2 },
      { action: "move_base", destination: "home" },
      {
        action: "move_base",
        destination: "dock",
        posture: "standard",
        dock_s: 2,
      },
      { action: "finish", answer: "停靠完成" },
    ],
  );
  assert.equal(calls[1].sim_ms, 3000);
  assert.deepEqual(
    calls.map((c) => c.sensors.base),
    ["home", "home", "dock", "home", "dock"],
  );
  for (const { sensors } of calls) {
    if (sensors.base === "home")
      assert.equal(sensors.commanded_xyz_m, undefined);
    else
      assert.ok(
        Math.hypot(
          ...sensors.tcp_xyz_m.map((v, i) => v - sensors.commanded_xyz_m[i]),
        ) < 0.001,
      );
  }
  assert.equal(base.events.filter((e) => e.type === "return_end").length, 2);
  const items = [{ id: "a", type: 6, x: 0.93, z: -0.86 }];
  const approach = (x) => ({
    points: [
      { xyz_m: [x, 0.258, 0.146], duration_s: 3.8, yaw_deg: 0 },
      { xyz_m: [x, 0.258, 0.036], duration_s: 1.5 },
      { width_mm: 68, duration_s: 0.85 },
      { offset_m: [0, 0, 0.12], duration_s: 1.6 },
    ],
  });
  await run(
    "双臂同时举起两个方块",
    "vision",
    [...items, { id: "c", type: 7, x: -0.93, z: -0.86 }],
    [
      {
        action: "move_dual",
        left_arm: approach(0.279),
        right_arm: approach(-0.279),
        allow_slowdown: true,
      },
      { action: "finish", answer: "已同步抓举" },
    ],
  );
  assert.ok(calls[0].robot.can_bimanual);
  assert.ok(calls.every((c) => !c.objects && !c.robot.friction));
  for (const arm of Object.values(calls[1].sensors.arms)) {
    assert.equal(arm.contacts, 2);
    assert.ok(arm.tcp_xyz_m[2] > 0.15);
    assert.equal(arm.tcp_rpy_deg.length, 3);
  }
  const shifted = await run(
    "把方块移近桌面中央十厘米，途中悬停三秒",
    "truth",
    items,
    [
      {
        action: "move_tcp",
        arm: "left_arm",
        checks: [
          { object: "a", xyz_m: [0.179, 0.258, 0.036], tolerance_m: 0.012 },
        ],
        points: [
          { ref: "a", offset_m: [0, 0, 0.09], duration_s: 3.8 },
          { ref: "a", duration_s: 1.5 },
          { width_mm: 68, duration_s: 0.8 },
          { offset_m: [0, 0, 0.09], duration_s: 1.6 },
        ],
      },
      { action: "wait", duration_s: 3 },
      {
        action: "move_tcp",
        points: [
          { offset_m: [-0.1, 0, 0], duration_s: 2 },
          { offset_m: [0, 0, -0.09], duration_s: 1.6 },
        ],
      },
      { action: "set_gripper", width_mm: 94, duration_s: 0.8 },
      { action: "finish", answer: "已平移并放下" },
    ],
  );
  assert.equal(calls[2].sim_ms - calls[1].sim_ms, 3000);
  assert.ok(calls[2].objects[0].xyz_m[2] > 0.1);
  assert.equal(calls[2].sensors.contacts, 2);
  assert.equal(calls[2].recent_motion.at(-1).both_pads_ms, 3000);
  assert.ok(shifted.result.checks[0].passed);
  const missed = await run(
    "移动方块",
    "truth",
    items,
    [
      {
        ...answer,
        checks: [{ object: "a", xyz_m: [0, 0, 0.036], tolerance_m: 0.01 }],
      },
    ],
    "failed",
  );
  assert.equal(missed.result.checks[0].passed, false);
} finally {
  await browser.close();
}
