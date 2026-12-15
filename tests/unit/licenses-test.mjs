import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file) => readFileSync(file, "utf8");
const pkg = JSON.parse(read("package.json"));
const { bundle } = JSON.parse(read("src-tauri/tauri.conf.json"));
assert.equal(pkg.license, "Apache-2.0");
assert.equal(bundle.license, pkg.license);
for (const file of ["core/Cargo.toml", "src-tauri/Cargo.toml"])
  assert.match(read(file), /^license = "Apache-2.0"$/m);
for (const file of ["README.md", "README.zh-CN.md"])
  for (const target of ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"])
    assert.ok(read(file).includes(`](${target})`));

function sections(file) {
  const [, json] = read(file).match(
    /<script type="application\/json" id="licenses">([^<]+)<\/script>/,
  );
  const data = JSON.parse(json);
  assert.equal(data.version, pkg.version);
  return data.sections;
}
const web = sections("dist/RUA-SIM.html");
const desktop = sections("dist/index.html");
const text = read("dist/THIRD_PARTY_NOTICES.txt");
for (const file of ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"])
  assert.equal(web[file], read(file));
for (const file of [
  "node_modules/three/LICENSE",
  "node_modules/lucide/LICENSE",
  "licenses/feather.txt",
  "assets/g2/NOTICE.md",
  "assets/g2/LICENSE",
  "assets/g2/THIRD_PARTY_NOTICES",
  "licenses/mujoco-4.1.0.txt",
])
  assert.ok(
    Object.values(web).some((body) => body.includes(read(file))),
    file,
  );
for (const [name, body] of Object.entries(web)) {
  assert.equal(desktop[name], body);
  assert.ok(text.includes(body), name);
}
assert.ok(!web["Rust / Tauri"]);
const rust = desktop["Rust / Tauri"];
assert.match(rust, /\ntauri 2\./);
assert.match(rust, /Mozilla Public License Version 2.0/);
assert.ok(text.includes(rust));
for (const file of ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.txt"])
  assert.ok(Object.values(bundle.resources).includes("licenses/" + file));
console.log("PASS Apache-2.0 metadata, offline notices and desktop resources");
