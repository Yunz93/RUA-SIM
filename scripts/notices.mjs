import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";

const read = (path) =>
  readFileSync(new URL("../" + path, import.meta.url), "utf8");

export function reviewNotices() {
  return {
    LICENSE: read("LICENSE"),
    NOTICE: read("NOTICE"),
    "three.js": read("node_modules/three/LICENSE"),
    "AgiBot G2": ["NOTICE.md", "LICENSE", "THIRD_PARTY_NOTICES"]
      .map((file) => read("assets/g2/" + file))
      .join("\n\n"),
  };
}

export function workbenchNotices() {
  const version = JSON.parse(
    read("node_modules/@mujoco/mujoco/package.json"),
  ).version;
  return {
    ...reviewNotices(),
    "THIRD_PARTY_NOTICES.md": read("THIRD_PARTY_NOTICES.md"),
    "Lucide & Feather":
      read("node_modules/lucide/LICENSE") + "\n" + read("licenses/feather.txt"),
    MuJoCo: read(`licenses/mujoco-${version}.txt`),
  };
}

export function asText(sections) {
  return Object.entries(sections)
    .map(([name, body]) => `=== ${name} ===\n\n${body}`)
    .join("\n\n");
}

// Some crates ship license files only in the parent repository.
function licenseTexts(pkg, mpl) {
  const dir = dirname(pkg.manifest_path);
  const files = readdirSync(dir, { withFileTypes: true })
    .filter(
      (file) =>
        file.isFile() &&
        /^(copying|licen[sc]e|notice|copyright|unlicense|third.party)/i.test(
          file.name,
        ),
    )
    .map((file) => file.name)
    .sort();
  if (files.length)
    return files.map((file) => readFileSync(join(dir, file), "utf8"));
  const { name, license } = pkg;
  if (name === "alloc-stdlib") return [read("licenses/alloc-stdlib.txt")];
  if (name.startsWith("dlopen2")) return [read("licenses/dlopen2.txt")];
  if (name.startsWith("webview2-com"))
    return [read("licenses/webview2-com.txt")];
  if (name.startsWith("objc2") || name === "block2" || name === "dispatch2")
    return [read("licenses/objc2.md"), read("licenses/objc2-MIT.txt")];
  if (license === "MPL-2.0" && mpl)
    return [readFileSync(join(dirname(mpl.manifest_path), "LICENSE"), "utf8")];
  if (license?.split(/ OR |\//).includes("Apache-2.0"))
    return [read("LICENSE")];
  throw new Error(`Missing third-party license for ${name} ${pkg.version}`);
}

export function desktopNotices(
  target = process.env.TAURI_ENV_TARGET_TRIPLE ||
    process.env.CARGO_BUILD_TARGET,
) {
  target ||= execFileSync("rustc", ["-vV"], { encoding: "utf8" }).match(
    /^host: (.+)$/m,
  )[1];
  const { packages } = JSON.parse(
    execFileSync(
      "cargo",
      [
        "metadata",
        "--locked",
        "--format-version",
        "1",
        "--manifest-path",
        "src-tauri/Cargo.toml",
        "--features",
        "custom-protocol",
        "--filter-platform",
        target,
      ],
      { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
    ),
  );
  const mpl = packages.find(
    (pkg) => pkg.name === "cssparser" && pkg.license === "MPL-2.0",
  );
  const texts = new Map();
  const rows = [];
  for (const pkg of packages.filter((pkg) => pkg.source)) {
    const refs = licenseTexts(pkg, mpl).map((raw) => {
      const text = raw.replaceAll("\r\n", "\n").trim();
      if (!text) throw new Error("Empty license for " + pkg.name);
      if (!texts.has(text)) texts.set(text, texts.size + 1);
      return "[" + texts.get(text) + "]";
    });
    const source = `https://crates.io/api/v1/crates/${pkg.name}/${pkg.version}/download`;
    rows.push(
      `${pkg.name} ${pkg.version} · ${pkg.license || pkg.license_file} · ${refs.join(" ")}\n${source}`,
    );
  }
  return [
    `Rust dependencies and sources · ${target} (including build dependencies)`,
    ...rows,
    ...Array.from(texts, ([body, id]) => `[${id}]\n${body}`),
  ].join("\n\n");
}
