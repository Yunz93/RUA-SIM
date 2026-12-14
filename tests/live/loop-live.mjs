// Opt-in, billable end-to-end test. No browser credentials or saved request bodies.
import { chromium } from "playwright-core";
import { gateway } from "../../server/gateway.mjs";
import { once } from "node:events";
import assert from "node:assert/strict";

const model = "deepseek-flash";
const cases = {
  orange: ["把橙色小方块放进灰色托盘。", "a"],
  blue: ["把蓝色小方块放入灰色托盘，橙色的留在原位。", "c"],
  moved: ["将橙色小方块送进灰色托盘，若移动请重新定位，尽量低弧搬运。", "a"],
  bench: ["把橙色方块放进灰色托盘。", "a"],
  slip: ["把橙色小方块放进灰色托盘，滑落后若允许重试就再试一次。", "a"],
  missing: ["把紫色小方块放进灰色托盘。", null],
};
const selected =
  process.argv.length > 2 ? process.argv.slice(2) : Object.keys(cases);
assert.ok(
  selected.length <= 6 && selected.every((name) => Object.hasOwn(cases, name)),
);
const key = process.env.EL_API_KEY;
if (!key) throw Error("请设置 EL_API_KEY");
let count = 0;
let totalTokens = 0;
const server = gateway({
  url: "https://api.deepseek.com/chat/completions",
  key,
  onCompletion({ model: requested, response_model, usage }) {
    assert.equal(requested, model);
    totalTokens += usage?.total_tokens || 0;
    console.log("Response", ++count, response_model, usage?.total_tokens);
  },
});
let browser;
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port;
  const browserEnv = { ...process.env };
  delete browserEnv.EL_API_KEY;
  browser = await chromium.launch({
    env: browserEnv,
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
  });
  const p = await browser.newPage({ viewport: { width: 960, height: 720 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.name));
  const click = (selector) =>
    p
      .locator(selector)
      .first()
      .evaluate((b) => b.click());
  const act = (a) => click('[data-action="' + a + '"]');
  const result = [];
  for (const name of selected) {
    const [instruction, target] = cases[name];
    console.log("Starting", name);
    const before = count;
    await p.goto("about:blank");
    await p.goto(url + (name === "bench" ? "/#bench" : "/"));
    await p.waitForSelector("#play svg");
    if (name === "slip") {
      await act("physics");
      await click('[data-action="friction"][data-v="0.02"]');
    }
    await act("settings");
    await act("connection");
    await p.selectOption("#mode", "chat");
    await p.selectOption("#perception", "truth");
    await p.fill("#model", model);
    await click("#saveConnection");
    await p.fill("#instruction", instruction);
    await click("#startLoop");
    if (name === "moved") {
      await p.waitForFunction(
        () =>
          (document.querySelector("#status").textContent === "闭环执行中" &&
            !document.querySelector("[data-action=disturb]").disabled) ||
          document.querySelector("#terminate").hidden ||
          document.querySelector("#status").textContent === "闭环已暂停",
        null,
        { timeout: 90000 },
      );
      if (await p.locator("#terminate").isVisible()) await act("disturb");
    }
    await p.waitForFunction(
      () =>
        document.querySelector("#terminate").hidden ||
        document.querySelector("#status").textContent === "闭环已暂停",
      null,
      { timeout: 380000 },
    );
    await click('[data-action="tab"][data-v="2"]');
    const packet = JSON.parse(await p.locator("#logs pre").innerText());
    const actions = packet.events
      .filter((e) => e.type === "decision")
      .map((e) => e.action);
    const final = packet.final_objects?.find((o) => o.id === target);
    const tray = packet.final_objects?.find((o) => o.id === "b");
    const placed = !!(
      final &&
      tray &&
      [0, 1].every(
        (i) =>
          Math.abs(final.xyz_m[i] - tray.xyz_m[i]) <
          (tray.size_m[i] - final.size_m[i]) / 2,
      ) &&
      Math.abs(final.xyz_m[2] - final.size_m[2] / 2 - 0.0177) < 0.005
    );
    const row = {
      name,
      calls: count - before,
      state: packet.state,
      target,
      placed,
      actions,
      reason: packet.reason,
      checks: packet.result?.checks,
    };
    console.log(JSON.stringify(row));
    if (!row.calls || /HTTP|无法连接|超过 30 秒/.test(row.reason || ""))
      throw Error("Live API unavailable");
    const ok =
      name === "missing"
        ? ["terminated", "paused"].includes(packet.state) &&
          !actions.includes("move_tcp")
        : packet.goal?.instruction === instruction &&
          (name === "slip"
            ? packet.state !== "completed" && actions.length >= 3
            : packet.state === "completed" &&
              actions.includes("finish") &&
              placed &&
              actions.includes("move_tcp") &&
              (name !== "moved" ||
                packet.events.some((e) => e.stage === "moved")));
    result.push([name, ok]);
  }
  console.log({ result, count, totalTokens, errors });
  if (errors.length || result.some(([, ok]) => !ok)) process.exitCode = 1;
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
