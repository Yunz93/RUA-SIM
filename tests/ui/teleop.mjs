import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { manualClock } from "../simulation-clock.mjs";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
try {
  const p = await browser.newPage({
    viewport: { width: 1120, height: 720 },
    hasTouch: true,
  });
  p.setDefaultTimeout(10000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript(manualClock);
  await p.goto(pathToFileURL(resolve("dist/RUA-SIM.html")).href);
  await p.click("[data-action=teleop]");
  const advance = (ms) =>
    p.evaluate(async (ms) => {
      window.testTime ??= performance.now() + 100000;
      while (ms > 0) {
        const step = Math.min(50, ms);
        await window.advanceFrame((window.testTime += step));
        ms -= step;
      }
    }, ms);
  await advance(1600);
  await p.waitForSelector("#teleop:not(.halted) .stick");
  const cdp = await p.context().newCDPSession(p);
  const touch = (type, touchPoints = []) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const points = (selector, side = 0) =>
    p.locator(selector).evaluateAll(
      (els, side) =>
        els.map((el, i) => {
          const r = el.getBoundingClientRect();
          return {
            id: i + 1,
            x: r.left + r.width * (0.5 + side * (i ? -1 : 1)),
            y: r.top + r.height / 2,
          };
        }),
      side,
    );
  const sticks = await points(".stick", 0.42);
  const aims = () => p.locator(".handAim span:nth-child(2)").allTextContents();
  const start = await aims();
  await touch("touchStart", sticks);
  await advance(410);
  await touch("touchEnd");
  await advance(100);
  const aligned = await aims();
  assert.ok(
    aligned.every((v) => parseInt(v.replace(/[←→]/g, ""), 10) <= 3),
    JSON.stringify({ aligned, start }),
  );
  const hold = async (keys, ms) => {
    for (const k of keys) await p.keyboard.down(k);
    await advance(ms);
    for (const k of keys) await p.keyboard.up(k);
  };
  await hold("wi", 210);
  await hold("qu", 1160);
  await advance(300);
  await touch("touchStart", await points(".grip"));
  await touch("touchEnd");
  await advance(1050);
  assert.deepEqual(await p.locator(".handTitle span").allTextContents(), [
    "双指接触",
    "双指接触",
  ]);
  await hold("eo", 800);
  await advance(300);
  assert.equal(await p.locator(".holding").count(), 2);
  await p.keyboard.press("f");
  await advance(900);
  assert.equal(await p.locator("[data-hand=right] .holding").count(), 1);
  assert.equal(await p.locator(".holding").count(), 1);
  await p.selectOption("#locale", "en");
  assert.equal(
    await p.locator("[data-hand=right] .grip span").innerText(),
    "Release",
  );
  await p.click("[data-hand=right] .grip");
  await advance(900);
  assert.equal(await p.locator(".holding").count(), 0);
  await touch("touchStart", sticks);
  await touch("touchCancel");
  await advance(100);
  const afterCancel = await aims();
  await advance(500);
  assert.deepEqual(await aims(), afterCancel);
  await p.keyboard.down("a");
  await p.evaluate(() => window.dispatchEvent(new Event("blur")));
  await p.keyboard.up("a");
  assert.equal(await p.locator("#play").innerText(), "Resume");
  await p.keyboard.press("Space");
  await advance(200);
  assert.deepEqual(await aims(), afterCancel);
  await p.click("header [data-action=reset]");
  await advance(1600);
  assert.deepEqual(await aims(), start);
  await p.keyboard.press("Escape");
  assert.equal(await p.locator(".stick").count(), 0);
  await p.click("[data-action=teleop]");
  await p.click("#terminate");
  assert.equal(await p.locator(".stick").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS simultaneous touch sticks, independent grip, keyboard, cancellation, pause, reset, language and exit",
  );
} finally {
  await browser.close();
}
