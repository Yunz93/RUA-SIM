import assert from "node:assert/strict";
const credentials = new Map();
let data = null,
  writes = 0;
globalThis.localStorage = {
  setItem(_, value) {
    data = value;
  },
  getItem() {
    return data;
  },
  removeItem() {
    data = null;
  },
};
globalThis.window = {
  __TAURI__: {
    core: {
      async invoke(command, { mode, value }) {
        if (command === "read_planner_key") return credentials.get(mode) ?? "";
        assert.equal(command, "write_planner_key");
        writes++;
        if (value) credentials.set(mode, value);
        else credentials.delete(mode);
      },
    },
  },
};
const load = (n) => import("../../src/planning/connections.js?session=" + n);
const first = await load(1);
const c = {
  ...first.defaults,
  mode: "chat",
  url: "https://api.deepseek.com",
  model: "deepseek-flash",
  key: "test-only",
};
assert.equal(first.defaults.perception, "vision");
await first.saveConnection({ ...c, perception: "assisted" }, true);
assert.equal(
  (await (await load("saved")).restoreConnections()).perception,
  "assisted",
);
await first.saveConnection({ ...c, visionEffort: "fast" }, true);
assert.equal(writes, 1);
assert.equal(
  (await (await load("fast")).restoreConnections()).visionEffort,
  "fast",
);
const legacy = JSON.parse(data);
delete legacy.profiles.chat.visionEffort;
delete legacy.profiles.chat.perception;
data = JSON.stringify(legacy);
assert.ok(!data.includes(c.key));
const second = await load(2);
assert.equal((await second.restoreConnections()).key, c.key);
assert.equal(second.profile("chat").perception, "vision");
assert.equal(second.profile("chat").visionEffort, "adaptive");
await second.saveConnection(second.defaults, false);
const third = await load(3);
assert.equal((await third.restoreConnections()).mode, "local");
assert.equal(third.profile("chat").key, c.key);
await third.saveConnection(c, true);
data = data.replace(c.url, "https://other.invalid");
const fourth = await load(4);
const changed = await fourth.restoreConnections();
assert.equal(changed.key, "");
assert.ok(changed.unavailable);
await fourth.saveConnection(c, false);
assert.equal(credentials.size, 0);
assert.equal((await (await load(5)).restoreConnections()).key, "");
await fourth.saveConnection(c, true);
for (const mode of ["anthropic", "gemini", "deepseek"]) {
  const next = {
    ...fourth.profile(mode),
    model: "fixture",
    key: "fixture-" + mode,
  };
  await fourth.saveConnection(next, true);
  assert.ok(!data.includes(next.key));
}
const fifth = await load("multi");
await fifth.restoreConnections();
for (const mode of ["anthropic", "gemini", "deepseek"])
  assert.equal(fifth.profile(mode).key, "fixture-" + mode);
assert.equal(fifth.profile("chat").key, c.key);
assert.equal(credentials.size, 4);
await fifth.clearConnections();
assert.equal(data, null);
assert.equal(credentials.size, 0);
console.log(
  "PASS desktop planner credential binding, offline mode, opt-out and deletion",
);
