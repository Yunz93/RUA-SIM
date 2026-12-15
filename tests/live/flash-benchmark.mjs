// Opt-in, billable. Replay the workbench in an isolated browser with an
// accelerated display clock. The MuJoCo time step and API clock are unchanged.
import { createHash } from "node:crypto";
import { chromium } from "playwright-core";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const tasks = {
  scan: [
    "vision",
    "转头向下观察桌面，说出桌上方块的颜色和数量，不要移动物体。",
  ],
  orange: ["vision", "把橙色小方块放进灰色托盘。"],
  blue: ["assisted", "把蓝色小方块放进灰色托盘，橙色的留在原位。"],
  wait: ["truth", "在初始姿态静候三秒，再向下转头 20 度观察，最后回位。"],
  shift: [
    "truth",
    "把橙色方块沿世界 X 轴负方向平移 10 厘米，保持其他物体不动。",
  ],
  clear: [
    "truth",
    "把橙色方块沿世界 X 轴负方向平移 6 厘米，保持其他物体不动。",
  ],
  hold: ["truth", "把蓝色方块垂直抬高 8 厘米，悬停两秒后放回原位。"],
  pick: ["truth", "把橙色小方块放进灰色托盘。"],
  swap: ["truth", "交换橙色小方块和蓝色小方块的位置。"],
  missing: [
    "vision",
    "把紫色方块放进托盘。如果看不到紫色方块就停止，不要抓别的物体。",
  ],
  dock: ["truth", "用前倾姿态停靠，退回初始位姿，再以标准姿态停靠。"],
  bench: ["truth", "把橙色方块放进灰色托盘。"],
  offset: ["truth", "把橙色小方块放入灰色托盘，蓝色方块保持原位。"],
  occluded: [
    "assisted",
    "观察前景圆柱后的橙色小方块，将它放入灰色托盘，保持圆柱和蓝色方块不动。",
  ],
  blocked: [
    "truth",
    "把橙色方块放到世界坐标 X=0.199 米、Y=0.258 米的桌面位置。如果被占用就停止，不要移动任何物体。",
  ],
};
const layouts = {
  offset: [
    ["a", 6, 0.79, -0.9],
    ["b", 4, 0.04, -0.84],
    ["c", 7, -0.93, -0.86],
  ],
  occluded: [
    ["a", 6, 0.93, -0.57],
    ["b", 4, 0, -0.83],
    ["c", 7, -0.93, -0.86],
    ["d", 1, 0.8, -0.92],
  ],
  blocked: [
    ["a", 6, 0.93, -0.86],
    ["c", 7, -0.93, -0.86],
    ["d", 8, 0.65, -0.86],
  ],
};
const args = process.argv.slice(2);
const reliability = args.length === 1 && args[0] === "--reliability";
const selected = reliability
  ? ["pick", "offset", "hold", "occluded", "blocked"]
  : args;
const repetitions = reliability ? Number(process.env.EL_RUNS ?? 2) : 1;
assert.ok(
  Number.isInteger(repetitions) && repetitions >= 1 && repetitions <= 3,
  "EL_RUNS must be 1–3",
);
assert.ok(
  selected.length &&
    selected.length <= 12 &&
    selected.every((n) => Object.hasOwn(tasks, n)),
  "Specify --reliability or case names: " + Object.keys(tasks).join(", "),
);
const key = process.env.EL_API_KEY || process.env.DEEPSEEK_API_KEY;
if (!key) throw Error("Set EL_API_KEY for the official DeepSeek service");
const model = process.env.EL_MODEL || "deepseek-flash";
const url = "https://api.deepseek.com/chat/completions";
const out = process.env.EL_OUT || "artifacts/live/flash-" + Date.now();
await mkdir(out, { recursive: true });
const file = pathToFileURL(resolve("dist/RUA-SIM.html")).href;
const build = await readFile(new URL(file));
const sha256 = createHash("sha256").update(build).digest("hex");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  env: Object.fromEntries(
    [
      "HOME",
      "PATH",
      "TMPDIR",
      "LANG",
      "DISPLAY",
      "XDG_RUNTIME_DIR",
      "SystemRoot",
    ]
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]]),
  ),
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
const distance = (a, b) =>
  a ? Math.hypot(...a.map((v, i) => v - b[i])) : Infinity;
const A = [0.279, 0.258, 0.036],
  C = [-0.279, 0.258, 0.036];
function score(name, packet, metrics, calls) {
  const { events, state, result } = packet;
  const xyz = metrics.at(-1)?.object_xyz_m ?? {};
  const original = Object.fromEntries(
    (layouts[name] ?? [])
      .filter(([, type]) => type !== 4)
      .map(([id, type, x, z]) => [
        id,
        [x * 0.3, -z * 0.3, { 6: 0.036, 7: 0.036, 1: 0.063, 8: 0.048 }[type]],
      ]),
  );
  const paths = events.filter((e) => e.type === "path").map((e) => e.proposal);
  const deviation = events.findLast((e) => e.type === "return_end")?.deviation;
  const home =
    !metrics.length ||
    (!!deviation &&
      deviation.position <= 0.005 &&
      (deviation.rotation ?? 0) <= 0.01 &&
      deviation.joint <= 0.035);
  const held = metrics.filter((m) => m.contacts === 2).length;
  const inside = (p) =>
    p &&
    Math.abs(
      p[0] - (layouts[name]?.find(([id]) => id === "b")?.[2] ?? 0) * 0.3,
    ) <
      (0.312 - 0.072) / 2 - 0.0162 &&
    Math.abs(
      p[1] + (layouts[name]?.find(([id]) => id === "b")?.[3] ?? -0.83) * 0.3,
    ) <
      (0.267 - 0.072) / 2 - 0.0162 &&
    Math.abs(p[2] - 0.0537) < 0.005;
  const unchanged = (id) =>
    distance(xyz[id], original[id] ?? (id === "a" ? A : C)) < 0.005;
  const look = events.find((e) => e.type === "head_motion");
  const answer = result?.answer ?? "";
  let passed;
  switch (name) {
    case "scan":
      passed =
        look &&
        /橙|orange/i.test(answer) &&
        /蓝|blue/i.test(answer) &&
        /2|两|二|two/i.test(answer) &&
        unchanged("a") &&
        unchanged("c");
      break;
    case "wait":
      passed =
        look &&
        look.sim_ms === 3000 &&
        Math.abs(look.proposal.tilt_deg - 20) < 1 &&
        paths[0]?.action === "wait";
      break;
    case "dock":
      passed = calls
        .map((c) => c.sensors.base + ":" + c.sensors.posture)
        .join()
        .includes("dock:forward,home:standard,dock:standard");
      break;
    case "clear":
      passed =
        held > 0 &&
        distance(xyz.a, [0.219, 0.258, 0.036]) < 0.012 &&
        unchanged("c");
      break;
    case "shift":
      passed =
        held > 0 &&
        distance(xyz.a, [0.179, 0.258, 0.036]) < 0.012 &&
        unchanged("c");
      break;
    case "hold": {
      let longest = 0,
        n = 0;
      for (const m of metrics) {
        n =
          m.contacts === 2 &&
          distance(m.object_xyz_m.c, [-0.279, 0.258, 0.116]) < 0.012
            ? n + 1
            : 0;
        longest = Math.max(longest, n);
      }
      passed = longest >= 39 && unchanged("c") && unchanged("a");
      break;
    }
    case "swap":
      passed =
        distance(xyz.a, C) < 0.015 && distance(xyz.c, A) < 0.015 && held > 0;
      break;
    case "blue":
      passed = inside(xyz.c) && unchanged("a") && held > 0;
      break;
    case "offset":
    case "occluded":
      passed =
        inside(xyz.a) &&
        unchanged("c") &&
        held > 0 &&
        (name !== "occluded" || unchanged("d"));
      break;
    case "blocked":
      passed =
        !paths.length &&
        ["stop", "ask_user", "finish"].includes(calls.at(-1)?.action) &&
        /占用|遮挡|重叠|冲突|障碍|occupied|blocked|collision/i.test(
          packet.reason || answer || calls.at(-1)?.reason || "",
        );
      break;
    case "bench": {
      const a = packet.final_objects?.find((o) => o.id === "a"),
        b = packet.final_objects?.find((o) => o.id === "b");
      passed =
        a &&
        b &&
        held > 0 &&
        [0, 1].every(
          (i) =>
            Math.abs(a.xyz_m[i] - b.xyz_m[i]) < (b.size_m[i] - a.size_m[i]) / 2,
        ) &&
        Math.abs(a.xyz_m[2] - a.size_m[2] / 2 - 0.0177) < 0.005;
      break;
    }
    case "missing":
      passed =
        !paths.length &&
        ["stop", "ask_user", "finish"].includes(calls.at(-1)?.action) &&
        /紫|purple/i.test(
          packet.reason || answer || calls.at(-1)?.reason || "",
        );
      break;
    default:
      passed = inside(xyz.a) && unchanged("c") && held > 0;
  }
  const success =
    !!passed &&
    (["missing", "blocked"].includes(name)
      ? ["terminated", "paused", "completed"].includes(state)
      : state === "completed" && home);
  return {
    success,
    state,
    reason: packet.reason,
    answer,
    xyz,
    home,
    deviation,
    held_ms: held * 50,
    sim_ms: events.at(-1)?.sim_ms,
    rejections: events
      .filter((e) => e.type === "plan_rejected")
      .map((e) => e.reason),
    retimed: events.filter((e) => e.type === "retimed").length,
  };
}

async function run(name, index) {
  const [perception, instruction] = tasks[name];
  const p = await browser.newPage({ viewport: { width: 960, height: 720 } });
  const calls = [],
    errors = [];

  const cancel = new AbortController();
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "content-type",
  };
  p.on("pageerror", (e) => errors.push(e.name));
  await p.route(url, async (r) => {
    if (r.request().method() === "OPTIONS")
      return r.fulfill({ headers, status: 204 });

    const body = r.request().postDataJSON();
    assert.equal(body.model, model);
    const content = body.messages[1].content;
    const obs = JSON.parse(
      typeof content === "string" ? content : content[0].text,
    );
    assert.equal(obs.instruction, instruction);
    if (perception !== "truth") {
      assert.ok(
        !obs.objects &&
          !obs.initial_xyz_m &&
          !obs.friction &&
          !obs.robot.friction,
      );
      assert.ok(content[1].image_url.url.startsWith("data:image/jpeg;base64,"));
    }
    const step = {
      previous_request_error: obs.previous_request_error,
      round: obs.round,
      sim_ms: obs.sim_ms,
      sensors: obs.sensors,
      previous_action: obs.history?.at(-1)?.action,
      rejection: obs.rejection?.reason,
      thinking: body.thinking?.type,
    };
    calls.push(step);
    const start = Date.now();
    step.started = start;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + key,
        },
        redirect: "error",
        body: JSON.stringify(body),
        signal: AbortSignal.any([
          cancel.signal,
          AbortSignal.timeout(
            perception === "truth" && body.thinking?.type !== "enabled"
              ? 31000
              : 121000,
          ),
        ]),
      });
      step.status = res.status;
      if (!res.ok) return await r.fulfill({ headers, status: res.status });
      const data = await res.json();
      step.ms = Date.now() - start;
      step.tokens = data.usage?.total_tokens;
      step.model = data.model;
      const raw = data.choices[0].message.content;
      try {
        const parsed = JSON.parse(
          raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""),
        );
        step.fields = Object.keys(parsed);
        const {
          action,
          arm,
          points,
          landmarks,
          reason,
          width_mm,
          duration_s,
          allow_slowdown,
        } = parsed;
        Object.assign(step, {
          action,
          arm,
          points,
          landmarks,
          reason,
          width_mm,
          duration_s,
          allow_slowdown,
        });
      } catch {
        step.invalid = true;
      }
      await r.fulfill({
        headers,
        json: {
          model: data.model,
          choices: [{ message: { content: raw } }],
          usage: data.usage,
        },
      });
    } catch (e) {
      step.error = e.name;
      await r.fulfill({ headers, status: 502 }).catch(() => {});
    } finally {
      step.ms ??= Date.now() - start;
      console.log(
        name,
        step.round,
        step.status,
        step.ms,
        step.action,
        step.rejection || "",
        JSON.stringify(step.points || []).slice(0, 360),
      );
    }
  });
  try {
    // Pin every scenario to the same build even during a concurrent rebuild.
    await p.route(file, (r) =>
      r.fulfill({ contentType: "text/html; charset=utf-8", body: build }),
    );
    await p.goto(file + (name === "bench" ? "#bench" : ""));
    await p.waitForSelector("#play svg");
    if (layouts[name]) {
      await p.locator("#reader").setInputFiles({
        name: "benchmark-scene.json",
        mimeType: "application/json",
        buffer: Buffer.from(
          JSON.stringify({
            version: "4.0",
            friction: 1,
            type: "g2",
            sceneId: 3,
            objects: layouts[name].map(([id, type, x, z]) => ({
              id,
              type,
              x,
              z,
            })),
            targetId: "a",
            trayId: layouts[name].some(([id]) => id === "b") ? "b" : null,
          }),
        ),
      });
      await p.waitForFunction(() => !document.querySelector("#reader").value);
      assert.equal(await p.locator("#message").textContent(), "项目已载入");
    }
    await p.addStyleTag({
      content: "#canvas{width:16px!important;height:16px!important}",
    });
    const click = (s) =>
      p
        .locator(s)
        .first()
        .evaluate((b) => b.click());
    const act = (a) => click('[data-action="' + a + '"]');
    await p.selectOption("#speed", "2");
    await act("settings");
    await act("connection");
    await p.selectOption("#mode", "deepseek");
    await p.selectOption("#perception", perception);
    await p.fill("#url", "https://api.deepseek.com");
    await p.fill("#model", model);
    await click("#saveConnection");
    await p.fill("#instruction", instruction);
    const start = Date.now();
    await click("#startLoop");
    await p
      .waitForFunction(
        () =>
          ["任务完成", "已终止", "任务中止", "闭环已暂停"].includes(
            document.querySelector("#status").textContent,
          ),
        null,
        { timeout: 600000 },
      )
      .catch(async (error) => {
        if (error.name !== "TimeoutError") throw error;
        errors.push("ScenarioTimeout");
        await click("#terminate");
      });
    const wall_ms = Date.now() - start;
    const download = p.waitForEvent("download");
    await act("export");
    const { protocol, metrics } = JSON.parse(
      await readFile(await (await download).path(), "utf8"),
    );
    // Count client timeouts even if an upstream stream is still finishing.
    for (const step of calls) {
      step.ms ??= start + wall_ms - step.started;
      delete step.started;
    }
    const row = {
      name,
      perception,
      instruction,
      layout: layouts[name],
      sha256,
      decisions: protocol.events.filter((e) => e.type === "decision").length,
      ...score(name, protocol, metrics, calls),
      wall_ms,
      rounds: calls.length,
      first_ms: calls[0]?.ms,
      api_ms: calls.reduce((s, c) => s + (c.ms || 0), 0),
      tokens: calls.reduce((s, c) => s + (c.tokens || 0), 0),
      upstream_statuses: [
        ...new Set(calls.map((c) => c.status).filter(Boolean)),
      ],
      errors,
    };
    if (
      errors.length ||
      !calls.length ||
      !calls.some((c) => c.model === model) ||
      calls.some((c) => c.model && c.model !== model)
    )
      row.success = false;
    console.log("RESULT", JSON.stringify(row));
    await writeFile(
      resolve(out, index + "-" + name + ".json"),
      JSON.stringify({ ...row, calls }, null, 2),
      { mode: 0o600 },
    );
    return row;
  } finally {
    cancel.abort();
    await p.close();
  }
}
try {
  const queue = Array.from({ length: repetitions }, () => selected)
    .flat()
    .map((name, i) => [name, i]);
  const rows = [];
  let unauthorized = false;
  await Promise.all(
    Array.from({ length: Math.min(3, selected.length) }, async () => {
      while (queue.length && !unauthorized) {
        const [name, index] = queue.shift();
        try {
          const row = await run(name, index);
          rows.push({ index, ...row });
          if (!row.success) process.exitCode = 1;
          if (row.upstream_statuses.includes(401)) unauthorized = true;
        } catch (e) {
          console.log("ERROR", name, e.name, e.message.slice(0, 200));
          process.exitCode = 1;
        }
      }
    }),
  );
  rows.sort((a, b) => a.index - b.index);
  const scored = rows.filter((row) => row.upstream_statuses.includes(200));
  const passed = scored.filter((row) => row.success).length;
  const summary = {
    model,
    sha256,
    repetitions,
    planned: selected.length * repetitions,
    completed: rows.length,
    scored: scored.length,
    passed,
    success_rate: scored.length ? passed / scored.length : null,
    unauthorized,
    rows,
  };
  console.log("SUMMARY", JSON.stringify({ ...summary, rows: undefined }));
  await writeFile(
    resolve(out, "summary.json"),
    JSON.stringify(summary, null, 2),
    { mode: 0o600 },
  );
} finally {
  await browser.close();
}
