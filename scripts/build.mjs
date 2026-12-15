import { asText, desktopNotices, workbenchNotices } from "./notices.mjs";
import { build } from "esbuild";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
execFileSync(
  process.env.PYTHON || (process.platform === "win32" ? "python" : "python3"),
  ["assets/g2/compile.py"],
  { stdio: "inherit" },
);
execFileSync(
  "cargo",
  [
    "build",
    "--manifest-path",
    "core/Cargo.toml",
    "--target",
    "wasm32-unknown-unknown",
    "--release",
    "--locked",
    "--target-dir",
    "core/target",
  ],
  { stdio: "inherit" },
);
const motion = JSON.stringify(
  fs
    .readFileSync("core/target/wasm32-unknown-unknown/release/rua_motion.wasm")
    .toString("base64"),
);
fs.mkdirSync("dist", { recursive: true });
const worker = (
  await build({
    entryPoints: ["src/runtime/physics-worker.ts"],
    external: ["module"],
    define: { "import.meta.url": "self.location.href", __RUA_MOTION__: motion },
    minify: true,
    bundle: true,
    write: false,
    legalComments: "inline",
  })
).outputFiles[0].text;
const code = (
  await build({
    loader: { ".urdf": "text" },
    external: ["module"],
    define: {
      "import.meta.url": "document.baseURI",
      __RUA_MOTION__: motion,
      __RUA_WORKER__: JSON.stringify(worker),
    },
    entryPoints: ["src/app.js"],
    minify: true,
    bundle: true,
    write: false,
    legalComments: "inline",
  })
).outputFiles[0].text;
const read = (p) => fs.readFileSync(p, "utf8");
const version = JSON.parse(read("package.json")).version;
const sections = workbenchNotices();
const template = read("src/index.html").replace("/*styles*/", () =>
  read("src/style.css"),
);
function render(notices) {
  return template.replace("/*licenses*/", () =>
    JSON.stringify({ version, sections: notices }).replaceAll("<", "\\u003c"),
  );
}
const wasm = "node_modules/@mujoco/mujoco/mujoco.wasm";
fs.writeFileSync(
  "dist/RUA-SIM.html",
  render(sections)
    .replace("/*wasm*/", () => fs.readFileSync(wasm).toString("base64"))
    .replace("/*script*/", () => code.replace(/<\/script/gi, "<\\/script")),
);

if (process.argv.includes("--desktop")) {
  // Keep executable code and WASM external for the desktop CSP.
  const desktop = { ...sections, "Rust / Tauri": desktopNotices() };
  fs.writeFileSync("dist/THIRD_PARTY_NOTICES.txt", asText(desktop));
  fs.writeFileSync(
    "dist/index.html",
    render(desktop)
      .replace(
        '<script type="application/octet-stream" id="mujoco">/*wasm*/</script>',
        "",
      )
      .replace(
        "<script>/*script*/</script>",
        '<script src="workbench.js"></script>',
      ),
  );
  fs.writeFileSync("dist/workbench.js", code);
  fs.copyFileSync(wasm, "dist/mujoco.wasm");
}
