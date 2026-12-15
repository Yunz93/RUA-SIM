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
let unblock, blocked;
function holdRequest() {
  const entered = Promise.withResolvers();
  const gate = Promise.withResolvers();
  unblock = gate.resolve;
  blocked = { entered, gate };
  return entered.promise;
}
let variant = "standard";
await p.route("https://fixture.invalid/**", async (route) => {
  const chat = route.request().postDataJSON();
  assert.deepEqual(
    chat.messages.map((m) => [m.role, typeof m.content]),
    [
      ["system", "string"],
      ["user", "string"],
    ],
  );
  const obs = JSON.parse(chat.messages[1].content);
  assert.doesNotMatch(
    JSON.stringify(obs),
    /image_url|data:image|depth_map|point_cloud/,
  );
  calls.push(obs);
  console.log(
    obs.round,
    obs.stage,
    obs.sensors.contacts,
    obs.objects[0].xyz_m[2],
  );
  if (blocked) {
    const { entered, gate } = blocked;
    blocked = null;
    entered.resolve();
    await gate.promise;
  }
  if (variant === "outage" && obs.stage === "observe") {
    variant = "standard";
    return route.fulfill({
      status: 503,
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  }
  const move = (...points) => ({ action: "move", arm: "left_arm", points });
  const approach = () =>
    move(
      { ref: "a", offset_m: [0, 0, 0.09], duration_s: 3.8 },
      { ref: "a", speed_m_s: 0.07 },
    );
  const f = obs.sensors;
  function reply() {
    if (variant === "missing")
      return { action: "stop", reason: "未找到明确目标" };
    if (obs.stage === "start")
      return {
        action: "observe",
        criteria: "将 a 放在托盘内",
        checks: [{ object: "a", xyz_m: [0, 0.249, 0.0537], tolerance_m: 0.04 }],
      };
    if (variant === "invalid") return { action: "unknown" };
    if (variant === "halt")
      return { action: "stop", reason: "超出当前双臂可达范围" };
    if (variant === "remoteFar" && obs.stage === "blocked")
      return { action: "ask_user", reason: "请将物体移近机器人" };
    if (obs.stage === "observe") {
      if (variant === "adapt" || variant === "remoteFar") return approach();
      return move({ ref: "a", duration_s: 0.12 });
    }
    if (obs.stage === "blocked") {
      if (variant === "adapt") return { ...approach(), posture: "forward" };
      return approach();
    }
    if (obs.stage === "moved") return approach();
    if (obs.last_path?.points[0].width_mm === 94)
      return { action: "finish", answer: "已松开物体" };
    if (f.commanded_gap_mm === 94)
      return move({ width_mm: variant === "low" ? 93 : 68, duration_s: 0.82 });
    if (f.commanded_gap_mm === 93 && f.contacts !== 2)
      return { ...move({ width_mm: 68, duration_s: 0.8 }), action: "retry" };
    if (obs.objects[0].xyz_m[2] < 0.051)
      return move({
        xyz_m: [0, 0.249, 0.0792],
        arc_m: variant === "low" ? 0.18 : 0.2,
        duration_s: 4.4,
      });
    return move({ width_mm: 94, duration_s: 0.8 }, { duration_s: 1.4 });
  }
  const response = reply();
  await route.fulfill({
    json: { choices: [{ message: { content: JSON.stringify(response) } }] },
    headers: { "Access-Control-Allow-Origin": "*" },
  });
});
await p.addInitScript(manualClock);
const click = (selector) =>
  p
    .locator(selector)
    .first()
    .evaluate((b) => b.click());
const act = (a) => click('[data-action="' + a + '"]');
const status = () => p.locator("#status").textContent();
const time = () => p.locator("#runtime").textContent();
const frames = (n) =>
  p.evaluate(async (n) => {
    for (let i = 0; i < n; i++)
      await window.advanceFrame(
        performance.now() + 100000 + (window.tick = (window.tick || 0) + 160),
      );
  }, n);
const running = async () => {
  await p.waitForFunction(
    () =>
      ["闭环执行中", "任务中止", "已终止"].includes(
        document.querySelector("#status").textContent,
      ),
    null,
    { polling: 50 },
  );
  assert.equal(
    await status(),
    "闭环执行中",
    await p.locator("#logs").innerText(),
  );
};
// Worker replies yield to the browser. A single batch of test frames can
// cross several offline decision boundaries, so check each recorded round.
async function finishOffline() {
  await running();
  for (let i = 0; i < 5 && (await status()) !== "任务完成"; i++)
    await frames(25);
  assert.equal(await status(), "任务完成");
  const text = await p.locator("#logs").innerText();
  for (let i = 1; i <= 5; i++) assert.ok(text.includes("第 " + i + " 轮"));
}
const waitRound = () =>
  p.waitForFunction(
    () => document.querySelector("#status").textContent.includes("决策中"),
    null,
    { polling: 50 },
  );
const begin = async () => {
  await p.fill("#instruction", "把橙色小方块放入灰色托盘");
  await p.press("#instruction", "Enter");
};
async function loadTarget(z) {
  await p.locator("#reader").setInputFiles({
    name: "far.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: "4.0",
        friction: 1,
        type: "g2",
        sceneId: 3,
        targetId: "a",
        trayId: "b",
        objects: [
          { id: "a", type: 6, x: 0.94, z },
          { id: "b", type: 4, x: 0, z: -0.83 },
        ],
      }),
    ),
  });
  await p.waitForFunction(
    () => !document.querySelector("#reader").value,
    null,
    { polling: 50 },
  );
}
try {
  await p.goto(pathToFileURL(resolve("dist/RUA-SIM.html")).href);
  await p.waitForSelector("#play svg");
  await p.selectOption("#speed", "2");
  await p.selectOption("#view", "4");
  await act("settings");
  await act("connection");
  await p.selectOption("#mode", "chat");
  await p.selectOption("#perception", "truth");
  await p.fill("#url", "https://fixture.invalid");
  await p.fill("#model", "fixture");
  await click("#saveConnection");
  const initialRequest = holdRequest();
  await begin();
  await waitRound();
  await initialRequest;
  const total = p.locator(".path-total");
  const paths = p.getByRole("region", { name: "规划历史" });
  const rows = paths.locator(".step");
  assert.equal(await total.textContent(), "共 0.00 s");
  assert.equal(await p.inputValue("#view"), "4");
  assert.deepEqual(
    calls[0].objects.map((o) => o.id),
    ["a", "b", "c"],
  );
  assert.deepEqual(calls[0].objects[0].xyz_m, [0.279, 0.258, 0.036]);
  assert.deepEqual(calls[0].objects[0].size_m, [0.072, 0.072, 0.072]);
  const entries = p.locator("#logs details.exchange");
  const readMessages = () =>
    entries
      .locator("pre")
      .evaluateAll((nodes) => nodes.map((n) => JSON.parse(n.textContent)));
  assert.equal((await readMessages())[0].message.user.type, "task_observation");
  await entries
    .first()
    .locator("summary")
    .evaluate((el) => el.click());
  await click("#play");
  assert.equal(await status(), "闭环已暂停");
  unblock();
  await frames(3);
  assert.equal(await status(), "闭环已暂停");
  await click("#play");
  await running();
  assert.ok(await entries.first().evaluate((el) => el.open));
  assert.equal((await readMessages())[1].message, "请求已取消");
  await entries
    .first()
    .locator("summary")
    .evaluate((el) => el.click());
  await frames(8);
  await running();
  await frames(3);
  await p.keyboard.press("Space");
  const frozen = await time();
  await frames(3);
  assert.equal(await time(), frozen);
  await p.keyboard.press("Space");
  await act("disturb");
  await running();
  variant = "low";
  for (let j = 0; j < 5; j++) {
    await frames(24);
    if (j < 4) await running();
    if (j === 3) {
      assert.equal(await rows.count(), 6);
      assert.ok(
        await paths.evaluate(
          (el) =>
            el.scrollTop > 0 &&
            Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop) <= 1,
        ),
      );
      await paths.evaluate((el) => {
        el.focus();
        el.scrollTop = 0;
      });
    }
  }
  await p.waitForFunction(
    () => document.querySelector("#status").textContent === "回到初始位姿",
    null,
    { polling: 50 },
  );
  await frames(34);
  await p.waitForFunction(
    () => document.querySelector("#status").textContent === "任务完成",
    null,
    { polling: 50 },
  );
  assert.equal(await rows.count(), 7);
  assert.match(await rows.first().innerText(), /路径中断 · 目标移动/);
  assert.match(await rows.last().innerText(), /松爪、抬升并回位/);
  assert.equal(await paths.evaluate((el) => el.scrollTop), 0);
  assert.ok(await paths.evaluate((el) => document.activeElement === el));
  await paths.press("End");
  await p.waitForFunction(
    () => document.querySelector("#pathHistory").scrollTop > 0,
    null,
    { polling: 50 },
  );
  assert.deepEqual(
    calls.slice(2).map((c) => c.stage),
    [
      "observe",
      "blocked",
      "moved",
      "feedback",
      "feedback",
      "feedback",
      "feedback",
      "feedback",
    ],
  );
  assert.ok(calls[3].rejection.detail.suggested_duration_s > 0.12);
  assert.equal(calls[3].sim_ms, 0);
  assert.notEqual(calls[2].objects[0].xyz_m[0], calls[4].objects[0].xyz_m[0]);
  assert.equal(calls.at(-1).attempt, 2);
  assert.ok(calls.at(-1).sim_ms > 10500);
  assert.equal(calls.at(-1).sensors.contacts, 0);
  const messages = await readMessages();
  assert.equal(messages.length, 2 * calls.length);
  assert.deepEqual(messages.at(-2).message.user, calls.at(-1));
  assert.equal(messages.at(-1).message.assistant.action, "finish");
  assert.equal(messages.at(-3).message.assistant.action, "move");
  assert.equal(calls.at(-1).history.at(-1).action, "move_tcp");
  assert.ok(Math.abs(calls.at(-1).objects[0].xyz_m[2] - 0.0537) < 0.004);
  await click('[data-action="tab"][data-v="2"]');
  const report = JSON.parse(await p.locator("#logs pre").innerText());
  const elapsed = report.events.find((e) => e.type === "completed").sim_ms;
  assert.equal(
    await total.textContent(),
    `共 ${(elapsed / 1000).toFixed(2)} s`,
  );
  assert.ok(
    report.events.find((e) => e.type === "return_end").deviation.position <
      0.005,
  );
  await click('[data-action="tab"][data-v="0"]');
  await act("language");
  await begin();
  await running();
  const lateRequest = holdRequest();
  await frames(24);
  await waitRound();
  await lateRequest;
  await p.keyboard.press("Escape");
  assert.equal(await status(), "已终止");
  unblock();
  await frames(12);
  assert.equal(await status(), "已终止");
  await act("language");
  variant = "invalid";
  const invalidStart = calls.length;
  await begin();
  await p.waitForFunction(
    () => document.querySelector("#status").textContent === "闭环已暂停",
    null,
    { polling: 50 },
  );
  assert.match(await p.locator("#logs").innerText(), /robot.actions/);
  assert.equal(calls.length - invalidStart, 3);
  assert.match(calls.at(-1).previous_request_error, /robot.actions/);
  variant = "standard";
  await click("#play");
  await running();
  assert.equal(calls.at(-1).stage, "blocked");
  await click("#terminate");
  await act("language");
  variant = "outage";
  await begin();
  await running();
  await frames(8);
  await running();
  assert.deepEqual(
    calls.slice(-3).map((c) => c.stage),
    ["observe", "observe", "blocked"],
  );
  await frames(3);
  await click("#terminate");
  const terminal = await time();
  await frames(10);
  assert.equal(await time(), terminal);
  assert.equal(await status(), "已终止");
  variant = "missing";
  await act("language");
  await begin();
  await p.waitForFunction(
    () => document.querySelector("#status").textContent === "已终止",
    null,
    { polling: 50 },
  );
  assert.match(await p.locator("#logs").innerText(), /未找到明确/);
  await click('[data-action="tab"][data-v="2"]');
  const failed = JSON.parse(await p.locator("#logs pre").innerText());
  assert.ok(failed.goal.instruction);
  assert.equal(failed.state, "terminated");
  assert.ok(failed.events.some((e) => e.type === "decision"));
  await loadTarget(-0.4);
  variant = "adapt";
  const offset = calls.length;
  await act("language");
  await begin();
  for (let i = 0; i < 4; i++) {
    await running();
    await frames(24);
  }
  await p.waitForFunction(
    () => document.querySelector("#status").textContent === "回到初始位姿",
    null,
    { polling: 50 },
  );
  await frames(34);
  await p.waitForFunction(
    () => document.querySelector("#status").textContent === "任务完成",
    null,
    { polling: 50 },
  );
  assert.ok(!calls[offset].selected_goal);
  assert.equal(calls[offset].robot.arms.length, 2);
  assert.equal(calls[offset + 2].stage, "blocked");
  assert.ok(calls[offset + 2].rejection.reason);
  assert.equal(calls[offset + 3].sensors.posture, "forward");
  assert.deepEqual(
    calls[offset].objects[0].xyz_m,
    calls[offset + 2].objects[0].xyz_m,
  );
  assert.equal(await p.locator("#pathAdvice").count(), 0);
  await loadTarget(0.97);
  variant = "remoteFar";
  await act("language");
  await begin();
  const waitStatus = (state) =>
    p.waitForFunction(
      (s) => document.querySelector("#status").textContent === s,
      state,
      { polling: 50 },
    );
  await waitStatus("闭环已暂停");
  assert.equal(await p.locator("#pathAdvice").count(), 0);
  assert.equal(await time(), "00:00.000");
  assert.match(await p.locator("#logs").innerText(), /请将物体移近机器人/);
  variant = "halt";
  await click("#play");
  await waitStatus("已终止");
  await loadTarget(-0.86);
  const beforeOffline = calls.length;
  await act("settings");
  await act("connection");
  await p.selectOption("#mode", "local");
  await click("#saveConnection");
  await begin();
  await finishOffline();
  await loadTarget(0.97);
  await act("language");
  await begin();
  await p.waitForSelector("#moveTarget");
  assert.match(await p.locator("#moveTarget").innerText(), /继续闭环/);
  await click("#moveTarget");
  await finishOffline();
  assert.equal(calls.length, beforeOffline);
  assert.equal(await entries.count(), 0);
  assert.deepEqual(errors, []);
  console.log("PASS closed loop");
} catch (e) {
  console.log(await status(), await p.locator("#logs").innerText());
  throw e;
} finally {
  await browser.close();
}
