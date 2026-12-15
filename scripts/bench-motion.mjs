import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  analyzeDepth,
  cameraHeight,
  cameraWidth,
} from "../src/runtime/kernel.ts";
import { g2Groups, planStation } from "../src/simulation/g2.js";
import { dynamics, loadPhysics } from "../src/simulation/physics.js";
const groups = g2Groups();
const samples = [];
const box = {
  kind: "box",
  id: "a",
  x: 0.93,
  z: -0.86,
  w: 0.24,
  h: 0.24,
  d: 0.24,
  mass: 0.12,
};
const tray = {
  kind: "tray",
  id: "b",
  x: 0,
  z: -0.83,
  w: 1.04,
  h: 0.16,
  d: 0.89,
};
function timed(name, f) {
  f();
  let t = [];
  for (let i = 0; i < 9; i++) {
    const start = performance.now();
    f();
    t.push(performance.now() - start);
  }
  t.sort((a, b) => a - b);
  console.log(name, "median", t[4].toFixed(2), "ms");
}
timed("G2 IK (both arms, 150 probes)", () => {
  samples.length = 0;
  for (const [i, g] of groups.entries()) {
    for (const x of [0.1, 0.2, 0.3, 0.4, 0.6])
      for (const z of [-0.4, -0.7, -1, -1.3, -1.6])
        for (const y of [0.12, 0.32, 0.6]) {
          samples.push(g.solvePose({ x: (i ? -x : x) / 0.3, y, z }, g.initial));
        }
  }
});
console.log("reachable", samples.filter(Boolean).length);
if (process.argv.includes("--samples")) console.log(JSON.stringify(samples));
const choose = () => planStation(groups, [box, tray], box, tray).plan;
timed("G2 path (10.5 s)", choose);
const rgb = new Uint8ClampedArray(cameraWidth * cameraHeight * 4);
const packed = new Uint8Array(rgb.length);
for (let i = 0; i < rgb.length; i += 4) {
  packed[i] = 240;
  rgb[i + 3] = 255;
  if ((i / 4) % cameraWidth < cameraWidth / 2) rgb[i] = 255;
}
timed("RGB-D decode and segmentation (synthetic half-frame region)", () => {
  const { regions } = analyzeDepth(rgb, packed, 0.1, 100);
  if (
    regions.length !== 1 ||
    regions[0].area_px !== (cameraWidth * cameraHeight) / 2
  )
    throw Error("Unexpected RGB-D segmentation");
});
const { group, command } = choose();
const engine = await loadPhysics();
const run = dynamics(engine, [box, tray], [], 1, box, group.home, tray, group);
try {
  const start = performance.now();
  const result = run.advance(10.5, command);
  console.log(
    "G2 synchronous simulation (5250 ticks)",
    (performance.now() - start).toFixed(2),
    "ms",
  );
  if (result.fault || !result.grasped || result.stable < 1)
    throw Error(result.fault || "unstable placement");
} finally {
  run.dispose();
}

if (process.argv.includes("--browser")) {
  const { chromium } = await import("playwright-core");
  const software = process.argv.includes("--software");
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: software
      ? ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"]
      : ["--enable-gpu"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 760 },
    });
    await page.goto(pathToFileURL(resolve("dist/RUA-SIM.html")).href);
    await page.waitForSelector("#play svg");
    await page.selectOption("#speed", "2");
    await page.evaluate(() => {
      window.framesMs = [];
      let previous;
      requestAnimationFrame(function sample(now) {
        if (previous != null) window.framesMs.push(now - previous);
        previous = now;
        requestAnimationFrame(sample);
      });
      document.querySelector("#play").click();
    });
    await page
      .locator("#status", { hasText: /任务完成|task complete/i })
      .waitFor({ timeout: 60000 });
    const frames = await page.evaluate(() => window.framesMs);
    frames.sort((a, b) => a - b);
    const percentile = (p) =>
      frames[Math.floor((frames.length - 1) * p)].toFixed(2);
    console.log(
      "G2 2× Chromium frame interval",
      software ? "(SwiftShader)" : "(default renderer)",
      frames.length,
      "frames, median",
      percentile(0.5),
      "ms, p95",
      percentile(0.95),
      "ms",
    );
  } finally {
    await browser.close();
  }
}
