// Live G2 acceptance run. No planner fixtures, no automatic fallback or retry.
import { chromium } from "playwright-core";
import { gateway } from "../../server/gateway.mjs";
import { once } from "node:events";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { requestGoal } from "../../src/planning/planner.js";
const { EL_CHAT_URL: url, EL_MODEL: model, EL_FRAMES: frames } = process.env;
assert.ok(url && model, "请设置 EL_CHAT_URL 与 EL_MODEL，必须连接真实模型服务");
const instruction = "请把蓝色小方块放进灰色托盘，橙色小方块保留在原位。";
const out = process.env.EL_OUT || "artifacts/live/G2-LLM-" + Date.now();
mkdirSync(out, { recursive: true });
console.log("本次验证输出目录", out);
const file = (name) => join(out, name);
const save = (name, v) =>
  writeFileSync(file(name + ".json"), JSON.stringify(v, null, 2));
const calls = [];
const server = gateway({
  url,
  onCompletion: (record) => {
    calls.push(record);
    save("exchange", calls);
  },
});
let browser;
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const browserEnv = { ...process.env };
  delete browserEnv.EL_API_KEY;
  browser = await chromium.launch({
    env: browserEnv,
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 920 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (frames) {
    mkdirSync(frames, { recursive: true });
    // Only advance the animation clock manually when recording. Network and inference run in wall time.
    await page.addInitScript(() => {
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => {
        if (cb.toString().includes("requestAnimationFrame(")) {
          window.advanceFrame = cb;
          return 1;
        }
        return raf(cb);
      };
    });
  }
  await page.goto("http://127.0.0.1:" + server.address().port);
  const click = (s) =>
    page
      .locator(s)
      .first()
      .evaluate((el) => el.click());
  const snap = (name) => page.screenshot({ path: file(name + ".png") });
  await page.waitForSelector("#play svg");
  if (frames) await page.evaluate(() => window.advanceFrame(performance.now()));
  await click("[data-action=settings]");
  await click("[data-action=connection]");
  await page.selectOption("#mode", "chat");
  await page.selectOption("#perception", "truth");
  await page.fill("#model", model);
  await click("#saveConnection");
  await page.fill("#instruction", instruction);
  await click("#ask");
  await page.waitForSelector("#preview:not(:empty)", { timeout: 35000 });
  console.log(await page.locator("#preview").innerText());
  await snap("plan");
  assert.equal(calls.length, 1);
  const response = calls[0];
  const obs = JSON.parse(response.messages[1].content);
  assert.equal(obs.instruction, instruction);
  assert.equal(response.model, model);
  console.log(response.content, response.usage);
  // Negative control: this particular sentence is unsupported by the offline parser.
  await assert.rejects(
    requestGoal({ mode: "local" }, instruction, obs.objects),
    /离线模式/,
  );
  const selected = JSON.parse(
    response.content.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""),
  );
  const byName = (name) => obs.objects.find((o) => o.name === name);
  const blue = byName("蓝色小方块"),
    orange = byName("橙色小方块"),
    tray = byName("灰色托盘");
  // Expected object IDs are used for assertions only, never in a request or a control command.
  assert.deepEqual(selected, {
    skill: "pick_place",
    target: blue.id,
    destination: tray.id,
  });
  assert.ok(await page.locator("#execute").isVisible());
  await click("#execute");
  await click('[data-action=tab][data-v="3"]');
  if (frames) {
    await page.evaluate(() => {
      window.start = performance.now();
      window.advanceFrame(start);
    });
    for (let i = 0; i <= 240; i++) {
      await page.evaluate(
        (i) => window.advanceFrame(window.start + i * 125),
        i,
      );
      await page.screenshot({
        path: join(frames, String(i).padStart(3, "0") + ".jpg"),
        type: "jpeg",
        quality: 93,
      });
      if (i === 47) await snap("carry");
      if (["任务完成", "任务中止"].includes(await page.textContent("#status")))
        break;
    }
  }
  await page.waitForFunction(
    () =>
      ["任务完成", "任务中止"].includes(
        document.querySelector("#status").innerText,
      ),
    null,
    { timeout: 90000 },
  );
  await click('[data-action=tab][data-v="0"]');
  await snap("result");
  const download = page.waitForEvent("download");
  await click("[data-action=export]");
  await (await download).saveAs(file("report.json"));
  const { protocol: p, metrics: m } = JSON.parse(
    readFileSync(file("report.json")),
  );
  assert.equal(calls.length, 1);
  assert.equal(p.planner, "chat");
  assert.equal(p.request.observation_id, obs.observation_id);
  assert.equal(p.request.instruction, instruction);
  assert.equal(p.request.model, model);
  assert.deepEqual(p.goal, selected);
  assert.equal(p.binding.group, "right_arm");
  assert.equal(p.state, "completed");
  assert.ok(m.length >= 210);
  assert.ok(
    p.events.some(
      (e) => e.type === "return_end" && e.deviation.position < 0.005,
    ),
  );
  assert.ok(m.every((s, i) => Math.abs(s.time - (i + 1) / 20) < 1e-8));
  assert.equal(p.whole.joint_order.length, 46);
  assert.ok(
    p.result.bilateral && p.result.peak_m > 0.08 && p.result.stable_ms >= 1000,
  );
  assert.equal(p.whole.feedback.minWheels, 4);
  assert.ok(
    !p.whole.feedback.armCollision && p.whole.feedback.limitExcess <= 0.001,
  );
  const last = m.at(-1),
    placed = last.object_xyz_m[blue.id];
  const maxDrift = Math.max(
    ...m.map((s) =>
      Math.hypot(
        ...s.object_xyz_m[orange.id].map((v, i) => v - orange.xyz_m[i]),
      ),
    ),
  );
  assert.ok(maxDrift < 0.001, "保留物体移动超过 1 mm");
  assert.equal(last.contacts, 0);
  for (const i of [0, 1])
    assert.ok(
      Math.abs(placed[i] - tray.xyz_m[i]) <
        (tray.size_m[i] - blue.size_m[i]) / 2 - 0.015,
    );
  assert.deepEqual(errors, []);
  const result = {
    passed: true,
    run_id: p.run_id,
    observation_id: obs.observation_id,
    instruction,
    model,
    requests: calls.length,
    offline_parser_rejected: true,
    usage: response.usage,
    latency_ms: p.request.latency_ms,
    goal: p.goal,
    group: p.binding.group,
    sim_s: last.time,
    peak_mm: p.result.peak_m * 1000,
    stable_ms: p.result.stable_ms,
    min_wheels: p.whole.feedback.minWheels,
    blue_final_center_m: placed,
    tray_center_m: tray.xyz_m,
    orange_max_displacement_mm: maxDrift * 1000,
    samples: m.length,
  };
  save("validation", result);
  console.log(result);
} finally {
  await browser?.close();
  server.close();
}
