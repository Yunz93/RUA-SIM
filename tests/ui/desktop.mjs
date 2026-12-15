import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 960, height: 640 } });
  await p.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      !["/index.html", "/workbench.js", "/mujoco.wasm"].includes(url.pathname)
    )
      return route.abort();
    return route.fulfill({
      path: "dist" + url.pathname,
      // Tauri injects style nonces, so inline style attributes cannot drive layout.
      headers: {
        "Content-Security-Policy":
          config.app.security.csp + "; style-src-attr 'none'",
      },
    });
  });
  const ready = async () => {
    await p.waitForSelector("#play svg, dialog[open]");
    assert.equal(await p.locator("#status").textContent(), "仿真就绪");
  };
  await p.goto("http://localhost/index.html");
  await ready();
  const act = (name) =>
    p
      .locator('[data-action="' + name + '"]')
      .first()
      .click();
  for (const width of [320, 960]) {
    await p.setViewportSize({ width, height: 640 });
    await p.click("header [data-action=help]");
    assert.equal(await p.textContent("#topicTitle"), "运行任务");
    const topics = p.locator("#helpPage [data-topic]");
    assert.equal(await topics.count(), 7);
    for (const link of await topics.all()) {
      await link.click();
      assert.equal(
        await p.textContent("#topicTitle"),
        await link.textContent(),
      );
      assert.equal(await link.getAttribute("aria-current"), "true");
      assert.ok(
        await p
          .locator("#helpPage")
          .evaluate((el) =>
            [
              el,
              ...el.querySelectorAll(".helpLayout,.helpTopics,article,button"),
            ].every((x) => x.scrollWidth <= x.clientWidth + 1),
          ),
      );
    }
    const about = p.locator('#helpPage [data-topic="about"]');
    assert.equal(await about.textContent(), "关于与许可");
    await about.click();
    const license = p
      .locator("#helpPage details")
      .filter({ hasText: /^LICENSE$/ });
    await license.locator("summary").click();
    await p.waitForSelector("#helpPage pre");
    assert.equal(
      await p.textContent("#helpPage pre"),
      readFileSync("LICENSE", "utf8"),
    );
    assert.ok(
      await p
        .locator("#helpPage article")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    await p.keyboard.press("Escape");
    assert.ok(await p.isHidden("#helpPage"));
  }
  assert.equal(await p.isVisible("#left"), false);
  await p.click("#toggleTree");
  assert.equal(await p.isVisible("#left"), true);
  await p.keyboard.press("Escape");
  assert.equal(await p.isVisible("#left"), false);
  await p.selectOption("#speed", "1.5");
  await p.selectOption("#view", "4");
  assert.ok(await p.isDisabled("[data-action=zoomIn]"));
  await p.selectOption("#view", "0");
  assert.ok(await p.isEnabled("[data-action=zoomIn]"));
  await act("fold");
  assert.equal(await p.isVisible("#logs"), false);
  await act("tab");
  assert.equal(await p.isVisible("#logs"), true);
  assert.equal(await p.locator("#panel [data-action=task]").count(), 0);
  assert.equal(await p.locator(".objective .command").innerText(), "输入指令");
  await act("settings");
  await p.click("#modal [data-action=task]");
  assert.equal(await p.inputValue("#source"), "a");
  assert.equal(await p.inputValue("#destination"), "b");
  await p.keyboard.press("Escape");
  await act("language");
  assert.ok(
    await p.evaluate(() => document.activeElement.id === "instruction"),
  );
  const instruction = await p.inputValue("#instruction");
  await p.fill("#instruction", "保留这条未提交的指令");
  await p.click("#modal [data-action=help]");
  await p.click("#helpPage [data-topic=scene]");
  await p.keyboard.press("Escape");
  assert.equal(await p.inputValue("#instruction"), "保留这条未提交的指令");
  await p.fill("#instruction", instruction);
  await p.press("#instruction", "Enter");
  await p.click("#play");
  assert.equal(await p.textContent("#status"), "闭环已暂停");
  assert.ok(
    (await p.textContent(".objective .loop-info")).includes(instruction),
  );
  assert.equal(await p.locator(".objective .task").count(), 0);
  await p.click("header [data-action=help]");
  await p.keyboard.press("Escape");
  assert.equal(await p.textContent("#status"), "闭环已暂停");
  const pausedAt = await p.textContent("#runtime");
  await p.selectOption("#locale", "en");
  assert.equal(await p.textContent("#status"), "Task paused");
  assert.equal(await p.textContent("#runtime"), pausedAt);
  assert.ok(
    (await p.textContent(".objective .loop-info")).includes(instruction),
  );
  assert.equal(await p.inputValue("#speed"), "1.5");
  await p.selectOption("#locale", "zh-CN");
  assert.equal(await p.textContent("#status"), "闭环已暂停");
  await act("expand");
  assert.equal(
    await p.evaluate(
      () =>
        document.querySelector("#stage").getBoundingClientRect().top >=
        document.querySelector("header").getBoundingClientRect().bottom,
    ),
    true,
  );
  await p.click("#terminate");
  assert.equal(await p.textContent("#status"), "已终止");
  await p.keyboard.press("Escape");
  await act("reset");
  for (const language of ["en", "zh-CN"]) {
    await p.selectOption("#locale", language);
    for (const [width, height] of [
      [320, 640],
      [375, 812],
      [760, 750],
      [761, 700],
      [960, 860],
      [1040, 640],
      [1041, 640],
      [1150, 700],
      [1230, 775],
      [1231, 800],
      [1360, 860],
      [960, 640],
    ]) {
      await p.setViewportSize({ width, height });
      await p.waitForFunction(
        () =>
          document
            .querySelector("#toggleTree")
            .getAttribute("aria-expanded") === String(innerWidth > 1040),
      );
      const issues = await p.evaluate(() => {
        const errors = [];
        for (const selector of [
          "header",
          "main",
          "#rail",
          ".hud.top",
          ".hud.bottom",
          "#console .tabrow",
          "#rightTabs",
          ".objective .command",
          "footer",
        ]) {
          const el = document.querySelector(selector);
          if (el.scrollWidth > el.clientWidth + 1)
            errors.push([selector, el.clientWidth, el.scrollWidth]);
        }
        for (const [a, b] of [
          [".cameraPicker", ".top .strip"],
          ["#meter", ".bottom .strip"],
          [".playbar", "header .tools"],
        ]) {
          if (
            document.querySelector(a).getBoundingClientRect().right >
            document.querySelector(b).getBoundingClientRect().left
          )
            errors.push([a, b]);
        }
        return errors;
      });
      assert.deepEqual(
        issues,
        [],
        "layout at " + width + " " + JSON.stringify(issues),
      );
    }
  }
  console.log(
    "PASS scene drawer, direct controls, expanded loop controls and responsive layout",
  );
  const grid = p.locator("[data-action=grid]");
  await grid.click();
  await p.reload();
  await ready();
  assert.equal(
    await grid.evaluate((el) => el.classList.contains("active")),
    false,
  );
  await p.locator("header [data-action=settings]").click();
  assert.match(await p.locator("#modal").innerText(), /工作台配置/);
  await p.locator("[data-action=configGrid]").click();
  assert.equal(
    await grid.evaluate((el) => el.classList.contains("active")),
    true,
  );
  await p.keyboard.press("Escape");
  for (const width of [960, 1360]) {
    await p.setViewportSize({ width, height: 640 });
    await p.locator("#play").click();
    const samples = await p.evaluate(async () => {
      const timer = document.querySelector("#runtime");
      const labels = document.querySelectorAll(
        "footer .local, footer .local ~ span",
      );
      const frames = [];
      for (let i = 0; i < 15; i++) {
        await new Promise(requestAnimationFrame);
        frames.push({
          time: timer.textContent,
          width: timer.getBoundingClientRect().width,
          positions: Array.from(labels, (el) => el.getBoundingClientRect().x),
          right: document.querySelector("#footRobot").getBoundingClientRect()
            .right,
        });
      }
      return frames;
    });
    assert.ok(new Set(samples.map((frame) => frame.time)).size > 1);
    for (const frame of samples) {
      assert.equal(frame.width, samples[0].width);
      assert.deepEqual(frame.positions, samples[0].positions);
      assert.equal(frame.right, width - 17);
    }
    console.log("Stable footer", width, samples[0], samples.at(-1));
    await p.locator("header [data-action=reset]").click();
  }
  await act("settings");
  await p.selectOption("#settingsLocale", "en");
  assert.equal(await p.getAttribute("html", "lang"), "en");
  assert.equal(await p.inputValue("#locale"), "en");
  assert.match(await p.locator("#modal").innerText(), /Workbench settings/);
  await p.keyboard.press("Escape");
  await p.reload();
  await p.waitForSelector("#play svg");
  assert.equal(await p.textContent("#status"), "Ready");
  assert.equal(await p.title(), "RUA SIM · Simulation Workbench");
  assert.equal(await p.getAttribute("#view", "aria-label"), "Camera view");
  assert.doesNotMatch(
    (await p.locator("body").innerText()).replaceAll("简体中文", ""),
    /\p{Script=Han}/u,
  );
  await act("help");
  assert.equal(
    await p.textContent("#helpPage [data-topic=about]"),
    "About & licenses",
  );
  for (const topic of await p.locator("#helpPage [data-topic]").all()) {
    await topic.click();
    assert.doesNotMatch(
      await p.locator("#helpPage").innerText(),
      /\p{Script=Han}/u,
    );
  }
  await p.keyboard.press("Escape");
  await act("language");
  assert.match(
    await p.inputValue("#instruction"),
    /Put the small orange cube #a in the gray tray #b/,
  );
  await p.fill("#instruction", "Put the blue cube in the gray tray");
  await p.click("#ask");
  await p.waitForSelector("#preview.success");
  assert.match(await p.textContent("#preview"), /Small blue cube #c/);
  await p.keyboard.press("Escape");
  await p.selectOption("#locale", "zh-CN");
  await act("language");
  assert.equal(
    await p.inputValue("#instruction"),
    "Put the blue cube in the gray tray",
  );
  await p.keyboard.press("Escape");
  console.log(
    "PASS English settings, persistence, help, task preview and back",
  );
  const base = "https://api.deepseek.com";
  const endpoint = base + "/chat/completions";
  const requests = [];
  await p.route(base + "/**", (route) => {
    const req = route.request();
    requests.push([req.method(), req.url(), req.postDataJSON().model]);
    const content = JSON.stringify({
      action: "finish",
      answer: "观测到两个方块",
    });
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { choices: [{ message: { content } }] },
    });
  });
  await p.locator("header [data-action=settings]").click();
  await p.locator("#modal [data-action=connection]").click();
  assert.ok(await p.isHidden("#perception"));
  for (const [mode, url, post] of [
    ["anthropic", "https://api.anthropic.com", "/v1/messages"],
    [
      "gemini",
      "https://generativelanguage.googleapis.com",
      "/v1beta/models/fixture:generateContent",
    ],
    ["deepseek", "https://api.deepseek.com", "/chat/completions"],
  ]) {
    await p.selectOption("#mode", mode);
    assert.equal(await p.inputValue("#url"), url);
    assert.equal(await p.inputValue("#key"), "");
    await p.fill("#model", "fixture");
    assert.equal(await p.textContent("#requestUrl"), "POST " + url + post);
    assert.ok(await p.isHidden("#visionEffort"));
    await p.fill("#key", "fixture-only");
  }
  await p.selectOption("#mode", "chat");
  assert.equal(await p.inputValue("#key"), "");
  await p.selectOption("#perception", "truth");
  await p.fill("#url", base);
  await p.fill("#model", "deepseek-flash");
  assert.ok(await p.isHidden("#visionEffort"));
  await p.selectOption("#perception", "vision");
  assert.ok(await p.isVisible("#visionEffort"));
  assert.equal(await p.inputValue("#visionEffort"), "adaptive");
  assert.ok(
    await p
      .locator("#modal")
      .evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
    "desktop service actions must fit at 640px height",
  );
  await p.selectOption("#visionEffort", "fast");
  await p.click("#modal [data-action=help]");
  assert.equal(await p.textContent("#topicTitle"), "规划服务");
  await p.click("#helpPage [aria-label=关闭帮助]");
  assert.equal(await p.inputValue("#visionEffort"), "fast");
  assert.equal(await p.inputValue("#url"), base);
  console.log(
    "PASS help topics, responsive layout, draft retention and paused-loop Escape",
  );
  await p.selectOption("#perception", "truth");
  assert.equal(
    await p.locator("#requestUrl").textContent(),
    "POST " + endpoint,
  );
  assert.equal(requests.length, 0);
  const fixture = "temporary-browser-credential";
  assert.equal(await p.isChecked("#rememberKey"), false);
  await p.fill("#key", fixture);
  await p.check("#rememberKey");
  await p.click("#saveConnection");
  assert.ok(await p.isHidden("#ask"));
  await p.fill("#instruction", "只观察并报告桌面物体数量");
  await p.click("#startLoop");
  await p.waitForSelector(".objective :text('观测到两个方块')");
  assert.deepEqual(requests, [["POST", endpoint, "deepseek-flash"]]);
  const exchange = p.locator("#logs details.exchange");
  assert.equal(await exchange.count(), 2);
  assert.match(await exchange.first().textContent(), /云端 · 第 1 轮/);
  assert.ok(!(await p.locator("#logs").textContent()).includes(fixture));
  await exchange.last().locator("summary").click();
  assert.match(
    await exchange.last().locator("pre").innerText(),
    /观测到两个方块/,
  );
  const originalReply = await exchange.last().locator("pre").innerText();
  await p.selectOption("#locale", "en");
  assert.match(await exchange.first().textContent(), /Cloud · Round 1/);
  assert.equal(await exchange.last().locator("pre").innerText(), originalReply);
  assert.ok(await exchange.last().locator("pre").isVisible());
  assert.equal(requests.length, 1);
  await p.selectOption("#locale", "zh-CN");
  const reopen = async () => {
    await p.reload();
    await ready();
    await p.locator("header [data-action=settings]").click();
    await p.locator("#modal [data-action=connection]").click();
  };
  await reopen();
  assert.equal(await p.inputValue("#mode"), "chat");
  assert.equal(await p.inputValue("#perception"), "truth");
  assert.equal(await p.inputValue("#url"), base);
  assert.equal(await p.inputValue("#model"), "deepseek-flash");
  assert.equal(await p.inputValue("#visionEffort"), "fast");
  assert.equal(await p.inputValue("#key"), fixture);
  assert.ok(
    !(await p.evaluate(() => JSON.stringify(localStorage))).includes(fixture),
  );
  await p.fill("#url", "https://example.invalid");
  assert.equal(await p.inputValue("#key"), "");
  await p.selectOption("#mode", "http");
  assert.equal(await p.inputValue("#perception"), "vision");
  assert.ok(await p.isHidden("#target"));
  await p.selectOption("#perception", "truth");
  await p.fill("#url", "https://example.invalid/plan");
  assert.ok(await p.isHidden("#target"));
  await p.fill("#key", "session-only");
  await p.click("#saveConnection");
  await p.waitForSelector("#instruction");
  await reopen();
  assert.equal(await p.inputValue("#mode"), "http");
  assert.equal(await p.inputValue("#perception"), "truth");
  assert.match(await p.innerText("#http"), /JSON/);
  assert.equal(await p.inputValue("#key"), "");
  await p.selectOption("#mode", "chat");
  assert.equal(await p.inputValue("#key"), fixture);
  await p.click("#forgetConnection");
  await p.click("#forgetConnection");
  await p.waitForFunction(
    () => document.querySelector("#mode").value === "local",
  );
  await reopen();
  assert.equal(await p.inputValue("#mode"), "local");
  await p.selectOption("#mode", "chat");
  assert.equal(await p.inputValue("#key"), "");
  // The loopback gateway suggests its own endpoint after all profiles are cleared.
  assert.equal(
    await p.inputValue("#url"),
    "http://localhost/v1/chat/completions",
  );
  assert.equal(
    await p.evaluate(() => localStorage.getItem("rua.planner.v1")),
    null,
  );
  assert.equal(await p.inputValue("#model"), "");
  assert.equal(requests.length, 1);
  console.log(
    "PASS planner reload, key isolation, session-only mode and clear",
  );
  console.log(
    "PASS desktop CSP, G2, display settings, footer and DeepSeek base URL",
  );
} finally {
  await browser.close();
}
