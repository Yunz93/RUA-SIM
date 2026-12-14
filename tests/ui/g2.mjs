import { testOutput } from "../output.mjs";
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
  await p.screenshot({ path: testOutput(name + ".png") });
};
const status = () => p.locator("#status").textContent();
try {
  await p.setContent(fs.readFileSync("dist/RUA-SIM.html", "utf8"));
  await p.waitForSelector("#play svg");
  console.log(await status());
  await shot("G2");
  await act("step");
  await act("disturb");
  await act("panel", 2);
  await shot("G2-panel");
  const card = p.locator("#panel .sourceCard");
  const toggle = card.locator("[data-action=collision]");
  const details = card.locator("[data-action=sourceInfo]");
  for (const width of [320, 960, 1100, 1440]) {
    await p.setViewportSize({ width, height: 920 });
    const layout = await card.evaluate((el) => {
      const edges = el.querySelector(".between").getBoundingClientRect();
      const buttons = [...el.querySelectorAll("button")];
      const [a, b] = buttons.map((button) => button.getBoundingClientRect());
      return (
        a.left === edges.left &&
        b.right === edges.right &&
        a.top === b.top &&
        a.height === b.height &&
        a.height >= 32 &&
        Math.abs(a.width - b.width) < 1 &&
        b.left > a.right &&
        buttons.every((button) => button.scrollWidth <= button.clientWidth)
      );
    });
    assert.ok(layout, "G2 model actions at " + width);
  }
  await card.screenshot({ path: testOutput("G2-model.png") });
  await toggle.click();
  assert.equal(await toggle.innerText(), "显示外观");
  await shot("G2-collision");
  assert.equal(
    await p.locator("#collisionView").getAttribute("aria-pressed"),
    "true",
  );
  await act("collision");
  assert.equal(await toggle.innerText(), "显示碰撞体");
  await details.click();
  assert.match(await p.locator("#modal").innerText(), /74 个碰撞体/);
  const urdfDownload = p.waitForEvent("download");
  await act("saveURDF");
  assert.equal(
    fs.readFileSync(await (await urdfDownload).path(), "utf8"),
    fs.readFileSync("assets/g2/G2.urdf", "utf8"),
  );
  await act("sourceInfo");
  const xmlDownload = p.waitForEvent("download");
  await act("saveMJCF");
  await (await xmlDownload).saveAs(testOutput("RUA-SIM-G2.xml"));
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
  assert.ok(
    report.events.find((e) => e.type === "return_end").deviation.position <
      0.005,
  );
  assert.equal(report.binding.group, "right_arm");
  assert.equal(report.whole.joint_order.length, 46);
  assert.equal(report.whole.urdf.collision_count, 74);
  assert.match(await p.title(), /RUA SIM/);
  await act("robot");
  await act("urdf");
  await p.locator("#urdfReader").setInputFiles({
    name: "alternate.urdf",
    mimeType: "application/xml",
    buffer: Buffer.from(
      fs
        .readFileSync("assets/g2/G2.urdf", "utf8")
        .replace('radius="0.07"', 'radius="0.09"'),
    ),
  });
  await p.waitForFunction(() =>
    document.getElementById("urdfError").textContent.includes("重新构建"),
  );
  assert.equal(await p.locator("#bind").isDisabled(), true);
  await p.locator("#urdfReader").setInputFiles("assets/g2/G2.urdf");
  await p.waitForSelector("#jointPane input:nth-of-type(32)");
  await p.locator("#jointPane input").first().fill("0.01");
  await shot("G2-import");
  await p.locator("#bind").click();
  await act("panel", 2);
  assert.match(await p.locator("#panel").innerText(), /G2.urdf/);
  // Standard 96 mm cylinder exceeds G2 opening. Preserve it until the user opts in.
  await act("add");
  await p.locator('#modal [data-action=new][data-v="1"]').click();
  await act("assign");
  await act("play");
  assert.equal(await status(), "任务中止");
  assert.match(await p.locator("#logs").innerText(), /CAPABILITY_MISSING/);
  assert.match(await p.locator("#message").innerText(), /94 mm.*102 mm/);
  await p.locator("#panel [data-action=smaller]").click();
  assert.match(await p.locator("#tree").innerText(), /小圆柱/);
  const saved = p.waitForEvent("download");
  await act("save");
  const file = await (await saved).path();
  const project = JSON.parse(fs.readFileSync(file, "utf8"));
  const cylinder = project.objects.find((o) => o.id === project.targetId);
  assert.equal(cylinder.type, 8);
  assert.equal(cylinder.x, 1.45);
  assert.equal(cylinder.z, -0.86);
  await p.locator("#reader").setInputFiles(file);
  await p.waitForFunction(() => document.querySelector("#reader").value === "");
  for (let i = 0; i < 6; i++) await act("step");
  assert.equal(await status(), "任务完成");
  // Old projects may place a target beyond the G2 approach path.
  cylinder.x = 0.94;
  cylinder.z = 0.97;
  await p.locator("#reader").setInputFiles({
    name: "far.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await p.waitForFunction(() => document.querySelector("#reader").value === "");
  await act("step");
  await p.waitForSelector("#pathAdvice #moveTarget");
  assert.match(await p.locator("#pathAdvice").innerText(), /435 mm/);
  await p.keyboard.press("Escape");
  await act("language");
  await p.fill("#instruction", "把 #" + cylinder.id + " 放进 #b");
  await p.click("#ask");
  await p.waitForSelector("#preview #moveTarget");
  await p.fill("#instruction", "把 #a 放进 #b");
  assert.equal(await p.locator("#moveTarget").count(), 0);
  await p.fill("#instruction", "把 #" + cylinder.id + " 放进 #b");
  await p.click("#ask");
  await p.click("#preview #moveTarget");
  assert.equal(await status(), "仿真就绪");
  for (let i = 0; i < 6; i++) await act("step");
  assert.equal(await status(), "任务完成");
  assert.deepEqual(errors, []);
  console.log("PASS G2");
} finally {
  await browser.close();
}
