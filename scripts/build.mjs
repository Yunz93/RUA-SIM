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
fs.writeFileSync(
  "dist/RUA-SIM.html",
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
  "dist/RUA-SIM.html",
  "\n<!--\n" +
    ["three", "lucide"]
      .map((p) => read("node_modules/" + p + "/LICENSE"))
      .join("\n") +
    "\nMuJoCo WASM · Google DeepMind · https://github.com/google-deepmind/mujoco\n" +
    read("licenses/APACHE-2.0.txt") +
    "\n" +
    read("assets/g2/NOTICE.md").replaceAll("--", "—") +
    "\n-->",
);

if (process.argv.includes("--desktop")) {
  // Keep executable code and WASM binary external for CSP compliance and fast startup.
  const html = read("dist/RUA-SIM.html");
  const wasmTag = '<script type="application/octet-stream" id="mujoco">';
  const wasmStart = html.indexOf(wasmTag);
  const wasmEnd = html.indexOf("</script>", wasmStart);
  const withoutWasm =
    wasmStart >= 0 && wasmEnd >= 0
      ? html.slice(0, wasmStart) + html.slice(wasmEnd + 9)
      : html;
  const start = withoutWasm.indexOf("<script>");
  const end = withoutWasm.indexOf("</script>", start);
  if (start < 0 || end < 0) throw new Error("Missing workbench script");
  fs.writeFileSync("dist/workbench.js", withoutWasm.slice(start + 8, end));
  fs.writeFileSync(
    "dist/index.html",
    withoutWasm.slice(0, start) +
      '<script src="workbench.js">' +
      withoutWasm.slice(end),
  );
  fs.copyFileSync(
    "node_modules/@mujoco/mujoco/mujoco.wasm",
    "dist/mujoco.wasm",
  );
  fs.copyFileSync(
    "assets/g2/THIRD_PARTY_NOTICES",
    "dist/THIRD_PARTY_NOTICES.txt",
  );
}
