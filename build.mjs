import { execFileSync } from "node:child_process";
execFileSync(
  process.env.PYTHON || (process.platform === "win32" ? "python" : "python3"),
  ["g2/compile.py"],
  { stdio: "inherit" },
);
await import("./field/export.mjs");
import { build } from "esbuild";
import fs from "node:fs";
const code = (
  await build({
    loader: { ".urdf": "text" },
    external: ["module"],
    define: { "import.meta.url": "document.baseURI" },
    entryPoints: ["src/app.js"],
    minify: true,
    bundle: true,
    write: false,
    legalComments: "inline",
  })
).outputFiles[0].text;
const read = (p) => fs.readFileSync(p, "utf8");
fs.writeFileSync(
  "RUA-SIM.html",
  read("src/index.html")
    .replace("/*wasm*/", () =>
      fs
        .readFileSync("node_modules/@mujoco/mujoco/mujoco.wasm")
        .toString("base64"),
    )
    .replace("/*styles*/", () => read("src/style.css"))
    .replace("/*script*/", () => code.replace(/<\/script/gi, "<\\/script")),
);
fs.appendFileSync(
  "RUA-SIM.html",
  "\n<!--\n" +
    ["three", "lucide"]
      .map((p) => read("node_modules/" + p + "/LICENSE"))
      .join("\n") +
    "\nMuJoCo WASM · Google DeepMind · https://github.com/google-deepmind/mujoco\n" +
    read("APACHE-2.0.txt") +
    "\n" +
    read("g2/NOTICE.md").replaceAll("--", "—") +
    "\n-->",
);
