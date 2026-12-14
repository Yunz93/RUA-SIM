import assert from "node:assert/strict";
import { requestGoal, validateConfig } from "./src/planner.js";
import http from "node:http";
import { gateway } from "./gateway.mjs";
import { once } from "node:events";
const objects = [
  { id: "a", name: "橙色方块", role: "target" },
  { id: "b", name: "灰色托盘", role: "destination" },
  { id: "c", name: "青色圆柱", role: "target" },
];
const ask = (text, list = objects) =>
  requestGoal({ mode: "local" }, text, list);
assert.equal((await ask("把绿色圆柱放进托盘")).goal.target, "c");
assert.equal((await ask("把橙色方块放进灰色托盘")).goal.target, "a");
await assert.rejects(ask("把橙色方块放进红色托盘"), /灰色托盘/);
assert.equal((await ask("把 #a 放入 #b")).goal.target, "a");
await assert.rejects(
  ask("把方块放入托盘", [...objects, { ...objects[0], id: "w" }]),
  /多个/,
);
for (const text of [
  "把黄色方块放入托盘",
  "放 #q 到托盘",
  "不要把橙色方块放进托盘",
  "把方块和圆柱都放入托盘",
  "开灯",
])
  await assert.rejects(ask(text));
assert.throws(() =>
  validateConfig({ mode: "chat", url: "http://example.com", model: "model" }),
);
const listen = async (server) => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return "http://127.0.0.1:" + server.address().port;
};
const expected = { skill: "pick_place", target: "a", destination: "b" };
let mode = "chat";
const mock = http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  if (mode === "http") {
    assert.equal(body.type, "observation");
    return res.end(
      JSON.stringify({
        result: { action: "pick_place", a: "a", b: "b" },
        observation_id: body.observation_id,
      }),
    );
  }
  assert.equal(req.headers.authorization, "Bearer test-private");
  assert.deepEqual(JSON.parse(body.messages[1].content).objects, objects);
  assert.equal(body.model, "fixture");
  res.end(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(expected) } }],
    }),
  );
});
const url = await listen(mock);
const relay = gateway({ url, key: "test-private" });
const origin = await listen(relay);
try {
  const endpoint = origin + "/v1/chat/completions";
  const options = {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({
      messages: [{}, { content: JSON.stringify({ objects }) }],
      model: "fixture",
    }),
  };
  const out = await fetch(endpoint, options);
  assert.equal(out.status, 200);
  assert.deepEqual(
    JSON.parse((await out.json()).choices[0].message.content),
    expected,
  );
  assert.equal(
    (
      await fetch(endpoint, {
        ...options,
        headers: { ...options.headers, Origin: "https://invalid.example" },
      })
    ).status,
    403,
  );
  const c = { mode: "chat", model: "fixture", key: "test-private", url };
  const run = await requestGoal(c, "把方块放进托盘", objects);
  assert.deepEqual(run.goal, expected);
  assert.ok(!JSON.stringify(run).includes("test-private"));
  expected.target = "bad";
  await assert.rejects(requestGoal(c, "test", objects), /无效/);
  expected.target = "a";
  expected.motion = { position: 0 };
  await assert.rejects(requestGoal(c, "test", objects), /仅允许/);
  delete expected.motion;
  mode = "http";
  assert.deepEqual(
    (
      await requestGoal(
        {
          mode,
          url,
          skill: "result.action",
          target: "result.a",
          destination: "result.b",
        },
        "test",
        objects,
      )
    ).goal,
    expected,
  );
  console.log(
    "PASS · 本地指令、拒绝歧义、服务端网关、跨域限制、模型输出校验、自定义字段映射",
  );
} finally {
  mock.close();
  relay.close();
}
