import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";

const [, , target, bundles] = process.argv;
const files =
  target === "web"
    ? ["dist/RUA-SIM.html"]
    : bundles.split(",").map((kind) => {
        const dir = join("src-tauri/target", target, "release/bundle", kind);
        const suffix = {
          dmg: ".dmg",
          nsis: ".exe",
          deb: ".deb",
          appimage: ".AppImage",
        }[kind];
        const hits = readdirSync(dir).filter((name) => name.endsWith(suffix));
        if (hits.length !== 1)
          throw new Error("Expected one installer in " + dir);
        return join(dir, hits[0]);
      });

const output = join("artifacts", "release", target);
mkdirSync(output, { recursive: true });
const sums = files.map((file) => {
  const name = basename(file);
  const dest = join(output, name);
  copyFileSync(file, dest);
  const bytes = readFileSync(dest);
  if (!bytes.length) throw new Error("Empty artifact " + name);
  return createHash("sha256").update(bytes).digest("hex") + "  " + name + "\n";
});
writeFileSync(join(output, "SHA256SUMS"), sums.join(""));
