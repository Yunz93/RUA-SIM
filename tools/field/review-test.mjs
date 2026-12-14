import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 970 } }),
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.setContent(
    readFileSync(resolve(process.argv[2] || "rua-results/review.html"), "utf8"),
  );
  await p.waitForSelector("nav button", { timeout: 10000 });
  const btn = p.locator("nav button");
  assert.equal(await btn.count(), 4);
  for (let n of [1, 2, 3, 0]) {
    await btn.nth(n).click();
    console.log(await p.locator("#summary").innerText());
    if (await p.locator("#play").isEnabled()) {
      await p.locator("#play").click();
      await p.waitForTimeout(600);
      assert.ok(Number(await p.locator("#time").inputValue()) > 0);
      await p.locator("#time").evaluate((e) => {
        e.value = Number(e.max) * 0.735;
        e.dispatchEvent(new Event("input"));
      });
    }
  }
  await p.waitForTimeout(500);
  await p.screenshot({ path: "review.png", fullPage: true });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
