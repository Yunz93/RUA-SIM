import { testOutput } from "../output.mjs";
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { gateway } from "../../server/gateway.mjs";
const listen = async (s) => {
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  return "http://127.0.0.1:" + s.address().port;
};
const errors = [];
let calls = 0;
const fixture = http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const chat = JSON.parse(raw),
    obs = JSON.parse(chat.messages[1].content);
  assert.equal(obs.objects.length, 4);
  assert.match(obs.instruction, /方块/);
  assert.ok(!raw.includes("robot name"));
  assert.equal(req.headers.authorization, "Bearer only-on-server");
  calls++;
  assert.equal(obs.type, "task_observation");
  assert.ok(!obs.goal && !obs.selected_goal && !obs.skills);
  console.log(
    "Closure",
    calls,
    obs.stage,
    obs.rejection?.reason,
    obs.objects[0].xyz_m,
  );
  const arm = obs.robot.arms[0];
  const goal = [0.387, -0.03, 0.0762];
  const content = JSON.stringify(
    [
      {
        action: "move_tcp",
        arm: arm.id,
        points: [{ ref: "bogus", duration_s: 1 }],
      },
      {
        action: "move_tcp",
        arm: arm.id,
        checks: [{ object: "a", xyz_m: goal, tolerance_m: 0.03 }],
        points: [
          { ref: "a", offset_m: [0, 0, 0.14], duration_s: 3 },
          { ref: "a", duration_s: 2 },
          { width_mm: 113.4, duration_s: 0.8 },
        ],
      },
      {
        action: "move_tcp",
        arm: arm.id,
        points: [
          { xyz_m: [0.387, -0.03, 0.1017], arc_m: 0.222, duration_s: 3.8 },
          { width_mm: arm.opening_mm, duration_s: 0.8 },
          { duration_s: 1.2 },
        ],
      },
      { action: "finish", answer: "方块已放入托盘" },
    ][calls - 1] ?? { action: "stop" },
  );
  res.end(JSON.stringify({ choices: [{ message: { content } }] }));
});
const relay = gateway({ url: await listen(fixture), key: "only-on-server" });
const address = await listen(relay);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
p.setDefaultTimeout(14000);
p.on("pageerror", (e) => {
  errors.push(e);
  console.log(e);
});
p.on("console", (m) => console.log(m.text().slice(0, 190)));
const el = (s) => p.locator(s).first(),
  click = (s) => el(s).evaluate((e) => e.click()),
  act = (a) => click('[data-action="' + a + '"]');
const status = () => el("#status").innerText();
async function selectRobot(name, opening) {
  await act("robot");
  await act("urdf");
  await p.waitForSelector("#bind:enabled");
  if (opening !== "148")
    await el("#urdfReader").setInputFiles({
      name: name + ".urdf",
      mimeType: "text/xml",
      buffer: Buffer.from(
        readFileSync("assets/examples/" + name + ".urdf", "utf8")
          .replace(
            '<link name="cross_rail">',
            '<link name="cross_rail"><inertial><origin xyz=".01 0 0" rpy="0 0 .5"/><mass value=".15"/><inertia ixx=".001" iyy=".0012" izz=".0015" ixy="0" ixz="0" iyz="0"/></inertial><collision><origin xyz="0 0 .6"/><geometry><box size=".02 .04 .02"/></geometry></collision>',
          )
          .replace(/(<joint name="right_jaw"[^>]*>)/, (tag) =>
            name === "EL-Reach" ? tag + '<mimic joint="left_jaw"/>' : tag,
          )
          .replace('name="' + name + '"', 'name="' + name + '-test"'),
      ),
    });
  await p.waitForFunction(
    (n) => document.querySelector("#jointPane h3").textContent === n + "-test",
    name,
  );
  await click("#bind");
  if (opening) await el("#opening").fill(opening);
  if (name === "EL-Reach" && !opening)
    await p.screenshot({ path: testOutput("bind.png") });
  await click("#bind");
  await p.waitForFunction(
    () =>
      !document.querySelector("#inspector").open ||
      document.querySelector("#urdfError").textContent,
  );
  assert.ok(
    !(await el("#inspector").isVisible()),
    await el("#inspector")
      .textContent()
      .catch(() => ""),
  );
  await p.waitForFunction(
    () => document.getElementById("inspector").childElementCount === 0,
  );
  console.log("绑定", await el("#footRobot").textContent());
}
async function task() {
  await act("language");
  await el("#instruction").fill("把橙色方块放进灰色托盘");
  await click("#ask");
  await p.waitForSelector("#preview:not(:empty)");
  assert.ok(
    await el("#execute").isVisible(),
    await el("#preview").textContent(),
  );
  await click("#accept");
}
async function run(disturb = false) {
  await p.evaluate((d) => {
    const act = (a) =>
      document.querySelector('[data-action="' + a + '"]').click();
    act("step");
    if (d) act("disturb");
    for (let i = 0; i < 5; i++) act("step");
    document.querySelector('[data-action=tab][data-v="2"]').click();
  }, disturb);
  console.log(await status(), (await el("#logs").innerText()).slice(0, 260));
  return JSON.parse(await el("#logs pre").innerText());
}
async function download(action) {
  const result = p.waitForEvent("download");
  await act(action);
  const file = await (await result).path();
  return { file, value: JSON.parse(readFileSync(file, "utf8")) };
}
try {
  await p.evaluate(() => (location.hash = "bench"));
  await p.setContent(readFileSync("dist/RUA-SIM.html", "utf8"));
  console.log(p.url(), await p.title(), (await p.content()).length);
  await p.waitForSelector("#play svg");
  await selectRobot("EL-Reach", "80");
  await act("play");
  assert.equal(await status(), "任务中止");
  assert.match(await el("#logs").innerText(), /CAPABILITY_MISSING/);
  await selectRobot("EL-Reach", "148");
  await task();
  const packet = await run(true);
  assert.equal(packet.state, "completed");
  assert.equal(packet.corrections, 1);
  assert.equal(packet.planner, "local");
  const report = (await download("export")).value;
  assert.equal(report.metrics.length, 210);
  assert.ok(
    report.metrics.some(
      (m) => m.joint_feedback?.length === 7 && m.contacts === 2,
    ),
  );
  const project = await download("save");
  assert.equal(project.value.robot.config.tip, "tool");
  assert.equal(project.value.robot.config.jaws.length, 2);
  assert.match(project.value.robot.xml, /mimic joint="left_jaw"/);
  await selectRobot("EL-XYZ");
  const xyz = await run();
  assert.equal(xyz.state, "completed");
  const rail = xyz.binding.urdf_chain.find((j) => j.link === "cross_rail");
  assert.equal(rail.mass_kg, 0.15);
  assert.equal(rail.primitives, 1);
  assert.equal(rail.urdf_inertia, true);
  assert.deepEqual(xyz.binding.joints.slice(0, 3), [
    "stage_x",
    "stage_y",
    "stage_z",
  ]);
  await p.screenshot({ path: testOutput("xyz.png") });
  await el("#reader").setInputFiles(project.file);
  await p.waitForFunction(() =>
    document.querySelector("#footRobot").textContent.includes("Reach"),
  );
  assert.equal((await run()).state, "completed");
  await act("physics");
  await click('[data-action=friction][data-v="0.02"]');
  assert.equal((await run()).state, "failed");
  await p.goto(address + "/#bench");
  await p.waitForSelector("#play svg");
  await selectRobot("EL-Reach");
  await act("settings");
  await act("connection");
  await el("#mode").selectOption("chat");
  await el("#perception").selectOption("truth");
  await el("#model").fill("test-model");
  await click("#saveConnection");
  assert.ok(await el("#ask").isHidden());
  await el("#instruction").fill("将橙色方块放入灰色托盘");
  await el("#speed").selectOption("2");
  await click("#startLoop");
  await p.waitForFunction(
    () => document.getElementById("status").textContent === "任务完成",
    null,
    { timeout: 65000 },
  );
  const final = (await download("export")).value;
  assert.equal(final.protocol.planner, "chat");
  assert.equal(final.protocol.state, "completed");
  assert.equal(final.protocol.result.checks[0].passed, true);
  assert.ok(
    final.protocol.events.some(
      (e) => e.type === "plan_rejected" && e.sim_ms === 0,
    ),
  );
  assert.ok(final.metrics.length > 200);
  assert.ok(
    final.metrics.every((s, i) => Math.abs(s.time - (i + 1) / 20) < 1e-8),
  );
  assert.equal(calls, 4);
  assert.ok(!JSON.stringify(final).includes("only-on-server"));
  assert.deepEqual(errors, []);
  console.log(
    "PASS · URDF 旋转及直线关节、开度拒绝、扰动、项目回读、滑落判定、HTTP 模拟规划到实际物理验收",
  );
} catch (e) {
  console.log(
    e,
    p.url(),
    await p
      .evaluate(() => [
        document.title,
        ...["logs", "modal", "inspector"].map((id) =>
          document.getElementById(id)?.innerText?.slice(0, 600),
        ),
      ])
      .catch(() => ""),
  );
  throw e;
} finally {
  await browser.close();
  fixture.close();
  relay.close();
}
