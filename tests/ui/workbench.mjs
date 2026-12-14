import { testOutput } from "../output.mjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const errors = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: [
    "--no-sandbox",
    "--enable-unsafe-swiftshader",
    "--use-angle=swiftshader",
  ],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on(
  "pageerror",
  (e) => console.log("JS error", e.message) || errors.push(e.message),
);
page.on("console", (m) => console.log(m.text().slice(0, 200)));
await page.evaluate(() => (location.hash = "bench"));
await page.setContent(
  (await import("node:fs")).readFileSync("dist/RUA-SIM.html", "utf8"),
);
await page.waitForFunction(
  () => document.querySelector("#status").textContent === "仿真就绪",
  null,
  { timeout: 12000 },
);
await page.waitForTimeout(650);
await page.screenshot({ path: testOutput("emb.png") });
const click = async (a, v) =>
  page
    .locator(
      '[data-action="' +
        a +
        '"]' +
        (v === undefined ? "" : '[data-v="' + v + '"]'),
    )
    .last()
    .click({ timeout: 12000 });
const status = () => page.locator("#status").innerText();
await click("robot");
await click("urdf");
await page.locator("#jointPane h3").waitFor({ timeout: 5000 });
assert.equal(await page.locator("#jointPane input").count(), 7);
await page.locator("#jointPane input").first().fill("0.3");
await page.waitForTimeout(700);
await page.screenshot({ path: testOutput("inspect.png") });
await page.locator("#urdfReader").setInputFiles({
  name: "broken.urdf",
  mimeType: "text/xml",
  buffer: Buffer.from(
    '<robot name="oops"><link name="a"/><link name="a"/></robot>',
  ),
});
await page.waitForFunction(
  () => document.querySelector("#urdfError").textContent.length > 0,
  null,
  { timeout: 6000 },
);
assert.match(await page.locator("#urdfError").innerText(), /重复/);
await page
  .locator("#urdfReader")
  .setInputFiles("assets/examples/EL-Scout.urdf");
await page.waitForFunction(
  () => document.querySelector("#urdfError").textContent.length === 0,
  null,
  { timeout: 5000 },
);
const meshInput = [
  {
    name: "mesh.urdf",
    mimeType: "text/xml",
    buffer: Buffer.from(
      '<robot name="MeshTest"><link name="base"><visual><geometry><mesh filename="package://demo/a.stl"/></geometry></visual><visual><geometry><mesh filename="b.obj"/></geometry></visual></link></robot>',
    ),
  },
  {
    name: "a.stl",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(
      "solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid a",
    ),
  },
  {
    name: "b.obj",
    mimeType: "text/plain",
    buffer: Buffer.from("v 0 0 0\nv 0 1 0\nv 0 0 1\nf 1 2 3"),
  },
];
await page.locator("#urdfReader").setInputFiles(meshInput);
await page.waitForFunction(
  () => document.querySelector("#jointPane h3").textContent === "MeshTest",
  null,
  { timeout: 5000 },
);
console.log("STL 与 OBJ 网格加载通过");
await page.locator("#closeInspector").click();
console.log("URDF 预览、试动、无效拓扑检查通过");
for (let k of ["7", "6", "2"]) {
  if (k !== "7") {
    await click("robot");
    await click("profile", k);
  }
  await click("step");
  await click("disturb");
  for (let j = 0; j < 5; j++) await click("step");
  console.log(
    "profile",
    k,
    await status(),
    await page.locator("#logs").innerText(),
  );
  assert.equal(await status(), "任务完成");
  await click("reset");
}
await click("robot");
await click("profile", "7");
await click("physics");
await click("friction", "0.02");
for (let j = 0; j < 6; j++) await click("step");
assert.equal(await status(), "任务中止");
await click("tab", 0);
assert.match(await page.locator("#logs").innerText(), /滑落/);
console.log("低摩擦滑落检查通过");
await click("physics");
await click("friction", "1");
await click("tab", 0);
await click("robot");
await click("profile", "2");
await page.setViewportSize({ width: 1280, height: 720 });
await page.waitForTimeout(2400);
await page.screenshot({ path: testOutput("duo.png") });
await click("robot");
await click("profile", "7");
await click("new", 2);
const saved = page.waitForEvent("download");
await click("save");
const download = await saved;
const filename = await download.path();
await click("delete");
assert.equal(await page.locator(".row[data-v=obj1]").count(), 0);
await page.locator("#reader").setInputFiles(filename);
await page.locator(".row[data-v=obj1]").waitFor();
await click("inspect", "obj1");
await click("delete");
await click("inspect", "a");
await page.locator("input[data-axis=x]").evaluate((el) => {
  el.value = -300;
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await page.locator("input[data-axis=z]").evaluate((el) => {
  el.value = 54;
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await click("play");
assert.equal(await status(), "任务中止");
await click("scenes");
await click("scene", 0);
await click("play");
await page.waitForTimeout(550);
await click("play");
assert.equal(await status(), "仿真暂停");
await click("reset");
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(500);
await page.screenshot({ path: testOutput("mobile.png"), fullPage: true });
assert.deepEqual(errors, []);
await browser.close();
console.log(
  "通过：三种构型、目标扰动、单步、重置、保存与载入、物体增删、重叠拦截、暂停。",
);
