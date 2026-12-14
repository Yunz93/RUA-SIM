import { testOutput } from "../output.mjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
const p = await b.newPage({ viewport: { width: 1160, height: 800 } });
p.setDefaultTimeout(30000);
const errors = [];
p.on("pageerror", (e) => {
  console.error(e.message);
  errors.push(e.message);
});
const file = pathToFileURL(resolve("dist/RUA-SIM.html")).href;
const act = (a) =>
  p
    .locator('[data-action="' + a + '"]')
    .first()
    .evaluate((b) => b.click());
const samples = [];
let mode = "vision";
const provider = () =>
  process.argv.includes("--native")
    ? mode === "assisted"
      ? "anthropic"
      : "gemini"
    : "chat";
// The fixture knows the test block height but has no access to its simulator
// coordinates. Find the orange top and gray tray floor in the transmitted JPEG.
async function pixels(image) {
  return p.evaluate(async (image) => {
    const pic = new Image();
    pic.src = image;
    await pic.decode();
    const canvas = document.createElement("canvas");
    canvas.width = pic.width;
    canvas.height = pic.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(pic, 0, 0);
    const rgb = ctx.getImageData(0, 0, 640, 480).data;
    const orange = [],
      gray = [];
    for (let y = 0; y < 480; y++)
      for (let x = 0; x < 640; x++) {
        const i = 4 * (y * 640 + x),
          r = rgb[i],
          g = rgb[i + 1],
          b = rgb[i + 2];
        if (r > 230 && g > 105 && g < 180 && b < 120) orange.push([x, y]);
        if (
          x > 250 &&
          x < 390 &&
          y > 130 &&
          y < 285 &&
          r > 170 &&
          r < 225 &&
          Math.abs(r - g) < 12 &&
          Math.abs(r - b) < 17
        )
          gray.push([x, y]);
      }
    const center = (pts) =>
      [0, 1].map(
        (axis) => pts.reduce((acc, v) => acc + v[axis], 0) / pts.length,
      );
    return { target_px: center(orange), destination_px: center(gray) };
  }, image);
}
await p.route("https://fixture.invalid/**", async (route) => {
  const req = route.request().postDataJSON();
  let txt, image;
  if (provider() === "anthropic") {
    const [img, text] = req.messages[0].content;
    assert.equal(img.source.media_type, "image/jpeg");
    txt = text;
    image = "data:image/jpeg;base64," + img.source.data;
  } else if (provider() === "gemini") {
    const [text, img] = req.contents[0].parts;
    assert.equal(img.inlineData.mimeType, "image/jpeg");
    txt = text;
    image = "data:image/jpeg;base64," + img.inlineData.data;
  } else {
    const [text, img] = req.messages[1].content;
    assert.equal(img.type, "image_url");
    txt = text;
    image = img.image_url.url;
  }
  const data = JSON.parse(txt.text);
  assert.match(image, /^data:image\/jpeg;base64,/);
  assert.equal(data.perception, mode);
  assert.equal(data.robot.camera, "head");
  assert.ok(data.robot.actions.includes("move_head"));
  assert.equal(typeof data.sensors.pan_deg, "number");
  assert.equal(data.robot.actions.includes("move_tcp"), true);
  assert.equal(data.robot.arms.length, 2);
  assert.ok(!("thinking" in req) && !("reasoning_effort" in req));
  assert.ok(!("missing" in data));
  if (data.rejection) assert.equal(data.stage, "blocked");
  if (data.recent_motion?.length) {
    assert.ok(data.recent_motion.length <= 5);
    const latest = data.recent_motion.at(-1);
    assert.ok(latest.duration_ms > 0);
    assert.deepEqual(
      Object.keys(latest).sort(),
      latest.action === "move_head"
        ? [
            "action",
            "both_pads_ms",
            "contacts",
            "duration_ms",
            "pan_deg",
            "sim_ms",
            "tilt_deg",
          ]
        : [
            "action",
            "arm",
            "both_pads_ms",
            "contacts",
            "duration_ms",
            "gap_mm",
            "sim_ms",
            "tcp_xyz_m",
          ],
    );
  }
  assert.doesNotMatch(
    txt.text,
    /"(objects|mass_kg|friction|size_m|selected_goal|placed|grasped|peak_m|height_m|stable_ms|docking_error_m|role|targetId|trayId|object_xyz_m|goal)"\s*:/,
  );
  assert.equal(!!data.assistance, mode === "assisted");
  samples.push(data);
  const n = data.round;
  console.log(
    mode,
    n,
    data.sensors.contacts,
    data.landmarks,
    data.rejection?.reason,
    image.length,
  );
  if (n <= 2) {
    if (process.env.RUA_INSPECT)
      writeFileSync(
        testOutput("camera-" + mode + n + ".jpg"),
        Buffer.from(image.split(",")[1], "base64"),
      );
    console.log(data.calibration, data.assistance?.regions.slice(0, 5));
  }
  const move = (...points) => ({ action: "move", arm: "left_arm", points });
  const split = mode === "vision";
  const focus = { action: "observe", landmarks: [] };
  if (n === 2 || (split && n === 4)) {
    const { target_px, destination_px } = await pixels(image);
    if (n === 2)
      focus.landmarks.push({
        name: "target",
        px: target_px,
        surface_m: split ? 0.072 : undefined,
        offset_m: [0, 0, -0.036],
      });
    if (!split || n === 4)
      focus.landmarks.push({
        name: "destination",
        px: destination_px,
        surface_m: split ? 0.0174 : undefined,
        offset_m: [0, 0, 0.0618],
      });
  }
  const response = [
    { action: "move_head", pan_deg: 0, tilt_deg: 23 },
    focus,
    ...(split
      ? [
          { action: "look", pan_deg: 0, tilt_deg: 24 },
          focus,
          move({ ref: "target", duration_s: 0.04 }),
        ]
      : []),
    move(
      { ref: "target", offset_m: [0, 0, 0.09], duration_s: 3.8 },
      { ref: "target", duration_s: 1.3 },
    ),
    { action: "set_gripper", width_mm: 68, duration_s: 0.86 },
    { action: "look", pan_deg: 5, tilt_deg: 24 },
    move({ ref: "destination", arc_m: 0.2, duration_s: 4.4 }),
    move({ width_mm: 94, duration_s: 0.8 }, { duration_s: 1.5 }),
    {
      action: "finish",
      answer: "已释放",
      checks: [
        { object: "target", xyz_m: [0, 0.249, 0.0537], tolerance_m: 0.04 },
      ],
    },
  ][n - 1] ?? { action: "stop" };
  const text = JSON.stringify(response);
  await route.fulfill({
    headers: { "Access-Control-Allow-Origin": "*" },
    json:
      provider() === "anthropic"
        ? { content: [{ type: "text", text }] }
        : provider() === "gemini"
          ? { candidates: [{ content: { parts: [{ text }] } }] }
          : { choices: [{ message: { content: text } }] },
  });
});
try {
  for (mode of ["assisted", "vision"]) {
    samples.length = 0;
    await p.goto(file);
    await p.waitForSelector("#play svg");
    await p.selectOption("#speed", "2");
    await act("settings");
    await act("connection");
    await p.selectOption("#mode", provider());
    if (mode === "assisted")
      assert.equal(await p.inputValue("#perception"), "vision");
    await p.selectOption("#perception", mode);
    await p.fill("#url", "https://fixture.invalid");
    await p.fill("#model", "fixture");
    await p.click("#saveConnection");
    await p.fill("#instruction", "把橙色小方块放到托盘中");
    await p.click("#startLoop");
    await p.waitForFunction(
      () =>
        ["任务完成", "已终止", "任务中止", "闭环已暂停"].includes(
          document.querySelector("#status").textContent,
        ),
      null,
      { timeout: 230000 },
    );
    assert.equal(
      await p.locator("#status").textContent(),
      "任务完成",
      (await p.locator("#logs").innerText()).slice(-800),
    );
    assert.equal(samples.length, mode === "vision" ? 11 : 8);
    if (mode === "vision") {
      assert.deepEqual(Object.keys(samples[2].landmarks), ["target"]);
      assert.deepEqual(
        samples[2].landmarks.target,
        samples[4].landmarks.target,
      );
      assert.notDeepEqual(
        samples[1].calibration.forward,
        samples[3].calibration.forward,
      );
      assert.ok(samples[5].rejection.detail.suggested_duration_s > 0.04);
    }
    assert.notDeepEqual(
      samples[0].calibration.forward,
      samples[1].calibration.forward,
    );
    assert.ok(samples.at(-4).sensors.contacts === 2);
    await p
      .locator('[data-action="tab"][data-v="2"]')
      .evaluate((b) => b.click());
    const report = JSON.parse(await p.locator("#logs pre").innerText());
    console.log(
      "home",
      report.events.find((e) => e.type === "return_end"),
    );
    assert.ok(
      report.events.find((e) => e.type === "return_end").deviation.position <
        0.005,
    );
    const deviation = report.events.find(
      (e) => e.type === "return_end",
    ).deviation;
    assert.ok(deviation.rotation < 0.01 && deviation.joint < 0.035);
    assert.ok(report.result.checks[0].passed);
    assert.doesNotMatch(JSON.stringify(report), /data:image\/jpeg/);
    await p.goto("about:blank");
  }
  assert.deepEqual(errors, []);
  console.log("PASS visual loops");
} finally {
  await b.close();
}
