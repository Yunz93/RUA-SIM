import { build } from "esbuild";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
execFileSync(
  process.env.PYTHON || (process.platform === "win32" ? "python" : "python3"),
  ["assets/g2/compile.py"],
  { stdio: "inherit" },
);
fs.mkdirSync("dist", { recursive: true });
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
  // Keep executable code external so the WebView can disallow inline scripts.
  const html = read("dist/RUA-SIM.html");
  const start = html.indexOf("<script>");
  const end = html.indexOf("</script>", start);
  if (start < 0 || end < 0) throw new Error("Missing workbench script");
  fs.writeFileSync("dist/workbench.js", html.slice(start + 8, end));
  fs.writeFileSync(
    "dist/index.html",
    html.slice(0, start) + '<script src="workbench.js">' + html.slice(end),
  );
  fs.copyFileSync(
    "assets/g2/THIRD_PARTY_NOTICES",
    "dist/THIRD_PARTY_NOTICES.txt",
  );
}
