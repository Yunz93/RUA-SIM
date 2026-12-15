import assert from "node:assert/strict";
import {
  decideTask,
  plannerEndpoint,
  requestGoal,
  validateConfig,
} from "../../src/planning/planner.js";
import http from "node:http";
import { gateway } from "../../server/gateway.mjs";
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
await assert.rejects(ask("Put the orange cube in the red tray"), /灰色托盘/);
await assert.rejects(ask("把橙色方块放进红色托盘"), /灰色托盘/);
assert.equal((await ask("把 #a 放入 #b")).goal.target, "a");
const demo = [
  objects[0],
  objects[1],
  { id: "c", name: "蓝色小方块", role: "target" },
];
for (const text of [
  "Move #c into tray #b",
  "Put the small blue cube in the gray tray",
  "Move the blue block into the grey tray",
  "把蓝色小方块放到灰色托盘里",
]) {
  assert.deepEqual((await ask(text, demo)).goal, {
    skill: "pick_place",
    target: "c",
    destination: "b",
  });
}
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
const chatUrl = (url) => plannerEndpoint({ mode: "chat", url });
const deepseek = "https://api.deepseek.com";
for (const suffix of ["", "/", "/chat/completions"])
  assert.equal(chatUrl(deepseek + suffix), deepseek + "/chat/completions");
const base = "https://mock.invalid";
for (const suffix of ["", "/", "/v1", "/v1/", "/v1/chat/completions"])
  assert.equal(chatUrl(base + suffix), base + "/v1/chat/completions");
assert.equal(chatUrl(base + "/proxy/v1/"), base + "/proxy/v1/chat/completions");
assert.equal(chatUrl(base + "/custom"), base + "/custom");
assert.equal(
  plannerEndpoint({ mode: "http", url: base + "/v1" }),
  base + "/v1",
);
assert.throws(() => chatUrl(base + "?key=secret"));
const listen = async (server) => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return "http://127.0.0.1:" + server.address().port;
};
const expected = { skill: "pick_place", target: "a", destination: "b" };
let mode = "chat",
  refusedImages = 0;
const mock = http.createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  if (req.url === "/no-images") {
    refusedImages++;
    const [text, pic] = body.messages[1].content;
    const payload = JSON.parse(text.text);
    assert.equal(payload.type, "visual_observation");
    assert.ok(!payload.objects && !payload.assistance && !payload.goal);
    assert.equal(pic.type, "image_url");
    res.statusCode = 400;
    return res.end();
  }
  if (req.url === "/camera") {
    assert.equal(body.type, "visual_observation");
    assert.match(body.image_url, /^data:image\/jpeg;base64,/);
    assert.equal(body.objects, undefined);
    return res.end(
      JSON.stringify({
        action: "look",
        pan_deg: 15,
        tilt_deg: 20,
        observation_id: body.observation_id,
      }),
    );
  }
  if (req.url === "/wrong" || req.url === "/missing-model") {
    res.statusCode = 404;
    return res.end(
      req.url === "/wrong"
        ? "<html>test-private</html>"
        : JSON.stringify({
            error: { code: "model_not_found", message: "test-private" },
          }),
    );
  }
  if (mode === "http") {
    assert.equal(body.type, "observation");
    return res.end(
      JSON.stringify({
        api_key: "sensitive-fixture",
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
      choices: [
        {
          message: {
            reasoning_content: "hidden-fixture",
            content: JSON.stringify(expected),
          },
        },
      ],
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
  const scene = {
    instruction: "寻找方块",
    robot: { arms: [], postures: [], look_limits_deg: {} },
    objects,
    goal: expected,
    assistance: { depth_mm: [[10]] },
  };
  const frame = "data:image/jpeg;base64,dGVzdA==";
  await assert.rejects(
    decideTask(
      { ...c, perception: "vision", url: url + "/no-images" },
      scene,
      frame,
    ),
    /400.*图片输入/,
  );
  assert.equal(refusedImages, 1);
  assert.equal(
    (
      await decideTask(
        { mode: "http", perception: "vision", url: url + "/camera" },
        scene,
        frame,
      )
    ).action,
    "move_head",
  );
  const messages = [];
  const record = (message) => messages.push(message);
  for (const [path, expected] of [
    ["/wrong", /404.*POST/],
    ["/missing-model", /404.*模型或部署不可用/],
  ]) {
    await assert.rejects(
      requestGoal(
        { ...c, url: url + path },
        "test",
        objects,
        undefined,
        record,
      ),
      (e) => expected.test(e.message) && !e.message.includes("test-private"),
    );
  }
  assert.equal(messages.at(-1).direction, "error");
  assert.equal(messages.at(-1).status, 404);
  const run = await requestGoal(
    c,
    "把方块放进托盘",
    objects,
    undefined,
    record,
  );
  assert.deepEqual(messages.at(-2).message.user.objects, objects);
  assert.ok(messages.at(-2).message.system.includes("pick_place"));
  assert.deepEqual(messages.at(-1).message.assistant, expected);
  assert.equal(messages.at(-1).observation_id, run.observation_id);
  assert.equal(messages.at(-1).status, 200);
  assert.ok(messages.at(-1).elapsed_ms >= 0);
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
        undefined,
        record,
      )
    ).goal,
    expected,
  );
  assert.equal(messages.at(-1).message.result.a, "a");
  assert.doesNotMatch(
    JSON.stringify(messages),
    /sensitive-fixture|hidden-fixture|test-private/,
  );
  console.log(
    "PASS · 本地指令、拒绝歧义、服务端网关、跨域限制、模型输出校验、自定义字段映射",
  );
} finally {
  mock.close();
  relay.close();
}
