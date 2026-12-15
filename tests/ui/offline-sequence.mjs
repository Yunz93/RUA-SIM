import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { manualClock } from "../simulation-clock.mjs";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 960, height: 640 } });
  const click = (s) =>
    p
      .locator(s)
      .first()
      .evaluate((b) => b.click());
  const errors = [];
  p.on("pageerror", (error) => errors.push(error.message));
  await p.addInitScript(manualClock);
  async function run(instruction, state = "completed") {
    await p.goto(pathToFileURL(resolve("dist/RUA-SIM.html")).href);
    await p.waitForSelector("#play svg");
    await p.addStyleTag({
      content: "#canvas { width: 16px !important; height: 16px !important }",
    });
    await p.selectOption("#speed", "2");
    await click('[data-action="language"]');
    await p.fill("#instruction", instruction);
    await click("#startLoop");
    for (let i = 0; i < 32; i++) {
      if (await p.locator("#terminate").isHidden()) break;
      await p.evaluate(async () => {
        for (let j = 0; j < 48; j++)
          await window.advanceFrame(
            performance.now() +
              100000 +
              (window.tick = (window.tick || 0) + 160),
          );
      });
    }
    await click('[data-action="tab"][data-v="2"]');
    const report = JSON.parse(await p.locator("#logs pre").innerText());
    assert.equal(
      report.state,
      state,
      JSON.stringify({ instruction, reason: report.reason }),
    );
    return report;
  }
  const hover = await run("把蓝色方块抬高 8 厘米，悬停两秒后放回原位。");
  assert.equal(hover.planner, "local");
  assert.ok(
    hover.events.some((e) => e.type === "offline_hold" && e.held_ms >= 1996),
  );
  assert.ok(hover.result.checks.every((c) => c.passed));
  const transfer = await run("把橙色方块放进托盘，然后把蓝色方块放进托盘。");
  assert.deepEqual(
    transfer.events
      .filter((e) => e.type === "offline_step_end")
      .map((e) => e.object),
    ["a", "c"],
  );
  assert.equal(transfer.result.checks.length, 2);
  assert.ok(transfer.result.checks.every((c) => c.passed));
  const invalid = await run(
    "把橙色方块放进托盘，然后把紫色方块放进托盘。",
    "failed",
  );
  assert.match(invalid.reason, /离线步骤 2/);
  assert.ok(!invalid.events.some((e) => e.type === "path"));
  assert.deepEqual(errors, []);
  console.log(
    "PASS offline sequence, continuous hover, shared tray, per-step and final acceptance",
  );
} finally {
  await browser.close();
}
