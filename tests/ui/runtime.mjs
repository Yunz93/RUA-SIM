import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { manualClock } from "../simulation-clock.mjs";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 760 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.text().includes("Background simulation unavailable")) {
      console.error(msg.text());
      errors.push(msg.text());
    }
  });
  await page.addInitScript(manualClock);
  await page.addInitScript(() => {
    window.results = 0;
    const Base = Worker;
    window.Worker = class extends Base {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", (e) => {
          if (e.data.samples) window.results++;
        });
      }
    };
  });
  await page.goto(pathToFileURL(resolve("dist/RUA-SIM.html")).href);
  await page.waitForSelector("#play svg");
  await page.selectOption("#speed", "2");
  await page.click("#play");
  const advance = (n) =>
    page.evaluate(async (n) => {
      for (let i = 0; i < n; i++)
        await window.advanceFrame(
          performance.now() +
            100000 +
            (window.delta = (window.delta ?? 0) + 160),
        );
    }, n);
  await advance(5);
  assert.deepEqual(errors, []);
  assert.equal(await page.evaluate(() => window.results), 5);
  await page.evaluate(async () => {
    const pending = window.advanceFrame(performance.now() + 200000);
    document.querySelector("#play").click();
    await pending;
  });
  assert.equal(await page.textContent("#runtime time"), "00:01.500");
  await page.click("#play");
  await advance(45);
  assert.equal(
    await page.textContent("#status"),
    "任务完成",
    await page.locator("#logs").innerText(),
  );
  assert.equal(await page.evaluate(() => window.results), 46);
  await page.click("header [data-action=reset]");
  await page.click("#play");
  await page.evaluate(async () => {
    const pending = window.advanceFrame(performance.now() + 200000);
    document.querySelector("header [data-action=reset]").click();
    await pending;
  });
  assert.equal(await page.textContent("#runtime time"), "00:00.000");
  assert.deepEqual(errors, []);
  console.log(
    "PASS MuJoCo worker, 2x G2 placement and return, pause/reset during an in-flight batch",
  );
} finally {
  await browser.close();
}
