import fs from "node:fs";
import { build } from "esbuild";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const here = fileURLToPath(new URL(".", import.meta.url));
const dir = process.argv[2] || join(here, "rua-results");
const read = (...names) => fs.readFileSync(join(dir, ...names), "utf8");
const lines = (...names) =>
  read(...names)
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((s) => JSON.parse(s));
const data = JSON.parse(read("scores.json")).map((score, i) => {
  const root = String(i),
    plant = JSON.parse(read(root, "plant.json"));
  const rows = lines(root, "telemetry.jsonl").map(
    ({ pose, truth, t, phase, pads, wheels, move }) => ({
      pose: pose.map((x) => +x.toFixed(6)),
      truth,
      t,
      phase,
      pads,
      wheels,
      move,
    }),
  );
  const events = lines(root, "events.jsonl");
  const pics = events
    .filter((e) => e.event === "observation")
    .map(({ data: d }) => d.frame);
  const images = Object.fromEntries(
    [...new Set([pics[0], pics.at(-1)])]
      .filter(Boolean)
      .map((f) => [
        f,
        "data:image/png;base64," +
          fs.readFileSync(join(dir, root, f)).toString("base64"),
      ]),
  );
  return { score, plant, rows, events, images };
});
const js = (
  await build({
    entryPoints: [join(here, "review.js")],
    minify: true,
    bundle: true,
    external: ["module"],
    define: { "import.meta.url": "document.baseURI" },
    write: false,
  })
).outputFiles[0].text;
let html = fs
  .readFileSync(join(here, "review.html"), "utf8")
  .replace("/*results*/", () => JSON.stringify(data).replaceAll("<", "\\u003c"))
  .replace("/*script*/", () => js.replace(/<\/script/gi, "<\\/script"));
for (const file of [
  "../../node_modules/three/LICENSE",
  "../../assets/g2/NOTICE.md",
  "../../licenses/APACHE-2.0.txt",
])
  html +=
    "\n<!--" +
    fs.readFileSync(join(here, file), "utf8").replaceAll("--", "—") +
    "-->";
fs.writeFileSync(join(dir, "review.html"), html);
