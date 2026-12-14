import fs from "node:fs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
const p = await browser.newPage({ viewport: { width: 1440, height: 920 } });
p.setDefaultTimeout(15000);
const errors = [];
p.on("pageerror", (e) => {
  errors.push(e);
  console.log(e.message);
});
p.on("console", (m) => console.log(m.text().slice(0, 100)));
const act = (a, v) =>
  p
    .locator(
      "[data-action=" + a + "]" + (v != null ? '[data-v="' + v + '"]' : ""),
    )
    .first()
    .evaluate((el) => el.click());
const shot = async (name) => {
  await p.waitForTimeout(350);
  await p.screenshot({ path: name + ".png" });
};
const status = () => p.locator("#status").textContent();
try {
  await p.setContent(fs.readFileSync("RUA-SIM.html", "utf8"));
  await p.waitForSelector("#play svg");
  console.log(await status());
  await shot("G2");
  await act("step");
  await act("disturb");
  await act("panel", 2);
  await shot("G2-panel");
  await act("collision");
  await shot("G2-collision");
  assert.equal(
    await p.locator("#collisionView").getAttribute("aria-pressed"),
    "true",
  );
  await act("collision");
  await act("sourceInfo");
  assert.match(await p.locator("#modal").innerText(), /74 个碰撞体/);
  const urdfDownload = p.waitForEvent("download");
  await act("saveURDF");
  assert.equal(
    fs.readFileSync(await (await urdfDownload).path(), "utf8"),
    fs.readFileSync("g2/G2.urdf", "utf8"),
  );
  await act("sourceInfo");
  const xmlDownload = p.waitForEvent("download");
  await act("saveMJCF");
  await (await xmlDownload).saveAs("RUA-SIM-G2.xml");
  await act("camera", 4);
  await shot("G2-camera");
  await act("camera", 0);
  await act("panel", 0);
  for (let i = 0; i < 5; i++) await act("step");
  console.log(await status(), await p.locator("#logs").innerText());
  assert.equal(await status(), "任务完成");
  await act("reset");
  await act("panel", 2);
  await act("jog");
  await p.locator('[data-jog="drive"]').fill("0.1");
  await p.waitForTimeout(1700);
  console.log(await p.locator("#g2pose").innerText());
  await act("endJog");
  await act("panel", 0);
  await act("language");
  await p.fill("#instruction", "把蓝色小方块放到灰色托盘");
  await p.locator("#ask").click();
  console.log(await p.locator("#preview").innerText());
  await p.locator("#accept").click();
  await p.evaluate(() => {
    for (let i = 0; i < 6; i++)
      document.querySelector("[data-action=step]").click();
  });
  assert.equal(await status(), "任务完成");
  await act("tab", 2);
  const report = JSON.parse(await p.locator("#logs pre").innerText());
  assert.equal(report.binding.group, "right_arm");
  assert.equal(report.whole.joint_order.length, 46);
  assert.equal(report.whole.urdf.collision_count, 74);
  assert.match(await p.title(), /RUA SIM/);
  await act("robot");
  await act("urdf");
  await p
    .locator("#urdfReader")
    .setInputFiles({
      name: "alternate.urdf",
      mimeType: "application/xml",
      buffer: Buffer.from(
        fs
          .readFileSync("g2/G2.urdf", "utf8")
          .replace('radius="0.07"', 'radius="0.09"'),
      ),
    });
  await p.waitForFunction(() =>
    document.getElementById("urdfError").textContent.includes("重新构建"),
  );
  assert.equal(await p.locator("#bind").isDisabled(), true);
  await p.locator("#urdfReader").setInputFiles("g2/G2.urdf");
  await p.waitForSelector("#jointPane input:nth-of-type(32)");
  await p.locator("#jointPane input").first().fill("0.01");
  await shot("G2-import");
  await p.locator("#bind").click();
  await act("panel", 2);
  assert.match(await p.locator("#panel").innerText(), /G2.urdf/);
  assert.deepEqual(errors, []);
  console.log("PASS G2");
} finally {
  await browser.close();
}
