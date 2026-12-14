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
await p.addInitScript(() => {
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    if (cb.toString().includes("requestAnimationFrame(")) {
      window.advanceFrame = cb;
      return 0;
    }
    return raf(cb);
  };
});
const click = (selector) =>
  p
    .locator(selector)
    .first()
    .evaluate((b) => b.click());
const act = (a) => click('[data-action="' + a + '"]');
const status = () => p.locator("#status").textContent();
const time = () => p.locator("#runtime").textContent();
const frames = (n) =>
  p.evaluate((n) => {
    for (let i = 0; i < n; i++)
      window.advanceFrame(
        performance.now() + 100000 + (window.tick = (window.tick || 0) + 160),
      );
  }, n);
let mode;
await p.route("https://fixture.invalid/**", async (route) => {
  const content = route.request().postDataJSON().messages[1].content;
  const visual = mode !== "truth";
  const obs = JSON.parse(visual ? content[0].text : content);
  assert.ok(!obs.task && !obs.exchange && !obs.goal && !obs.missing);
  if (visual) {
    assert.match(content[1].image_url.url, /^data:image\/jpeg;base64,/);
    assert.doesNotMatch(
      content[0].text,
      /"(objects|targetId|trayId|goal|grasped|placed|object_xyz_m|mass_kg|friction|stable_ms)"\s*:/,
    );
    assert.equal(!!obs.assistance, mode === "assisted");
  }
  calls.push(obs);
  const A = [0.279, 0.258, 0.036],
    B = [-0.279, 0.258, 0.036],
    P = [0, 0.1892, 0.0537],
    Q = [0, 0.2752, 0.0537];
  const first = obs.landmarks?.first ?? A,
    second = obs.landmarks?.second ?? B;
  function carry(arm, source, dest) {
    const above = (p) => [p[0], p[1], 0.1401];
    const point = (xyz_m, speed_m_s = 0.066) => ({ xyz_m, speed_m_s });
    return {
      action: "move_tcp",
      arm,
      points: [
        point(above(source), 0.085),
        point(source),
        { width_mm: 68, duration_s: 0.8 },
        point(above(source)),
        point(above(dest), 0.085),
        point(dest),
        { width_mm: 94, duration_s: 0.8 },
      ],
    };
  }
  const park = { action: "park_arm" };
  const reply = [
    ...(visual ? [{ action: "move_head", pan_deg: 0, tilt_deg: 23 }] : []),
    {
      action: "observe",
      criteria: "交换原位",
      landmarks: visual
        ? [
            { name: "first", px: [216, 226], measure: "cube" },
            { name: "second", px: [424, 226], measure: "cube" },
          ]
        : [],
      checks: [
        { object: visual ? "first" : "a", xyz_m: B, tolerance_m: 0.012 },
        { object: visual ? "second" : "c", xyz_m: A, tolerance_m: 0.012 },
      ],
    },
    {
      action: "move_tcp",
      arm: "right_arm",
      points: [{ xyz_m: first, duration_s: 4 }],
    },
    carry("left_arm", first, P),
    park,
    carry("right_arm", second, Q),
    park,
    carry("right_arm", P, second),
    park,
    carry("left_arm", Q, first),
    { action: "finish", answer: "已交换两个物品" },
  ][obs.round - 1] ?? { action: "stop" };
  console.log(
    mode,
    obs.round,
    obs.rejection?.reason,
    reply.action,
    obs.landmarks,
  );
  await route.fulfill({
    json: { choices: [{ message: { content: JSON.stringify(reply) } }] },
    headers: { "Access-Control-Allow-Origin": "*" },
  });
});
try {
  for (mode of process.argv.length > 2
    ? process.argv.slice(2)
    : ["vision", "local"]) {
    calls.length = 0;
    await p.goto(pathToFileURL(resolve("dist/RUA-SIM.html")).href);
    await p.waitForSelector("#play svg");
    await p.addStyleTag({
      content: "#canvas{width:16px!important;height:16px!important}",
    });
    await p.selectOption("#speed", "2");
    await act("settings");
    await act("connection");
    await p.selectOption("#mode", mode === "local" ? "local" : "chat");
    if (mode !== "local") {
      await p.selectOption("#perception", mode);
      await p.fill("#url", "https://fixture.invalid");
      await p.fill("#model", "fixture");
    }
    await click("#saveConnection");
    await p.fill("#instruction", "交换两个物品的位置");
    await p.press("#instruction", "Enter");
    let paused = false;
    for (let iteration = 0; iteration < 14; iteration++) {
      await p.waitForFunction(
        () =>
          [
            "闭环执行中",
            "转头观察中",
            "回到初始位姿",
            "任务完成",
            "已终止",
            "任务中止",
            "闭环已暂停",
          ].includes(document.querySelector("#status").textContent),
        null,
        { polling: 50, timeout: 30000 },
      );
      const phase = await status();
      console.log(phase, await time());
      if (!["闭环执行中", "转头观察中", "回到初始位姿"].includes(phase)) break;
      if (!paused && phase === "闭环执行中") {
        paused = true;
        await frames(4);
        await click("#play");
        const stopped = await time();
        await frames(2);
        assert.equal(await time(), stopped);
        await click("#play");
      }
      await frames(
        phase === "转头观察中" ? 4 : phase === "回到初始位姿" ? 10 : 72,
      );
    }
    await click('[data-action="tab"][data-v="2"]');
    const report = JSON.parse(await p.locator("#logs pre").innerText());
    const result = report.events.find((e) => e.type === "swap_result");
    console.log(result, report.events.at(-1));
    assert.equal(await status(), "任务完成");
    if (mode === "local") {
      assert.ok(result.passed && result.stable_ms >= 1000);
      assert.ok(result.errors_mm.every((mm) => mm <= 12));
      assert.equal(
        report.events.filter((e) => e.type === "transfer_end").length,
        4,
      );
    } else {
      assert.ok(
        report.result.checks.length === 2 &&
          report.result.checks.every((c) => c.passed),
      );
      const rejected = calls.filter((c) => c.rejection);
      assert.equal(rejected.length, 1);
      assert.match(rejected[0].rejection.reason, /UNREACHABLE/);
      assert.equal(rejected[0].rejection.detail.failed_tcp_xyz_m.length, 3);
      assert.equal(
        rejected[0].sim_ms,
        calls[calls.indexOf(rejected[0]) - 1].sim_ms,
      );
      assert.deepEqual(
        report.events
          .filter((e) => e.type === "path" && e.proposal.action === "move_tcp")
          .map((e) => e.proposal.arm),
        ["left_arm", "right_arm", "right_arm", "left_arm"],
      );
    }
    assert.deepEqual(errors, []);
  }
} catch (e) {
  console.error((await p.locator("#logs").textContent()).slice(-500));
  throw e;
} finally {
  await browser.close();
}
