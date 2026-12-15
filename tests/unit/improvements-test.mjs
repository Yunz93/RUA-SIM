import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { parseModelJSON } from "../../src/planning/transport.js";
import { UndoStack } from "../../src/ui/history.js";
import { gateway } from "../../server/gateway.mjs";

// 1. Robust JSON extraction from model replies.
assert.deepEqual(parseModelJSON('{"action":"observe"}'), { action: "observe" });
assert.deepEqual(parseModelJSON('```json\n{"action":"finish","answer":"ok"}\n```'), {
  action: "finish",
  answer: "ok",
});
assert.deepEqual(
  parseModelJSON(
    'Sure! Here is the next action:\n{"action":"finish","answer":"brace } inside string"}\nLet me know if you need more.',
  ),
  { action: "finish", answer: "brace } inside string" },
);
assert.throws(() => parseModelJSON("No JSON here at all"), SyntaxError);

// 2. Undo / Redo stack semantics.
const stack = new UndoStack(3);
assert.equal(stack.canUndo, false);
stack.push({ x: 1 });
stack.push({ x: 1 }); // deduplicated
stack.push({ x: 2 });
stack.push({ x: 3 });
stack.push({ x: 4 }); // trims oldest ({ x: 1 })
assert.deepEqual(stack.undo({ x: 5 }), { x: 4 });
assert.deepEqual(stack.undo({ x: 4 }), { x: 3 });
assert.deepEqual(stack.redo({ x: 3 }), { x: 4 });
assert.deepEqual(stack.redo({ x: 4 }), { x: 5 });
assert.equal(stack.redo({ x: 5 }), null);
stack.push({ x: 6 });
assert.equal(stack.canRedo, false);

// 3. Gateway localhost host/origin support + malformed upstream JSON guard.
let malformed = false;
const upstream = http.createServer(async (req, res) => {
  for await (const _ of req) {}
  res.setHeader("Content-Type", "application/json");
  if (malformed) return res.end(JSON.stringify({ error: "unexpected" }));
  res.end(JSON.stringify({ choices: [{ message: { content: '{"action":"observe"}' } }] }));
});
upstream.listen(0, "127.0.0.1");
await once(upstream, "listening");
const relay = gateway({
  url: "http://127.0.0.1:" + upstream.address().port,
  key: "test-key",
});
relay.listen(0, "127.0.0.1");
await once(relay, "listening");
const port = relay.address().port;
try {
  const res = await fetch(`http://localhost:${port}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: `http://localhost:${port}`,
    },
    body: JSON.stringify({
      model: "fixture",
      messages: [{ role: "system", content: "hi" }, { role: "user", content: "{}" }],
    }),
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.choices[0].message.content, '{"action":"observe"}');

  malformed = true;
  const bad = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: `http://127.0.0.1:${port}`,
    },
    body: JSON.stringify({
      model: "fixture",
      messages: [{ role: "system", content: "hi" }, { role: "user", content: "{}" }],
    }),
  });
  assert.equal(bad.status, 502);
} finally {
  relay.close();
  upstream.close();
}

console.log("PASS · JSON 提取、撤销重做栈、网关 localhost 与异常上游容错");
