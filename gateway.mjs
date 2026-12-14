import http from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { endpoint } from "./src/planner.js";

// Loopback only. One fixed upstream, no browser-supplied destination or forwarded credentials.
export function gateway({
  url = process.env.EL_CHAT_URL,
  key = process.env.EL_API_KEY,
  onCompletion,
} = {}) {
  const html = readFileSync(new URL("./RUA-SIM.html", import.meta.url));
  const upstream = url && endpoint(url);
  return http.createServer(async (req, res) => {
    const origin = "http://127.0.0.1:" + req.socket.localPort;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Frame-Options", "DENY");
    const reject = (status) => {
      res.writeHead(status);
      res.end();
    };
    if (req.headers.host !== origin.slice(7)) return reject(403);
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(html);
    }
    if (req.method !== "POST" || req.url !== "/v1/chat/completions")
      return reject(404);
    if (
      req.headers.origin !== origin ||
      !req.headers["content-type"]?.startsWith("application/json")
    )
      return reject(403);
    if (!upstream) return reject(503);
    try {
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 64000) return reject(413);
      }
      const { messages, model } = JSON.parse(body);
      if (
        !Array.isArray(messages) ||
        typeof model !== "string" ||
        messages.length !== 2
      )
        return reject(400);
      const headers = { "Content-Type": "application/json" };
      if (key) headers.Authorization = "Bearer " + key;
      const out = await fetch(upstream, {
        method: "POST",
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(29000),
        body: JSON.stringify({ model, messages, stream: false }),
      });
      if (!out.ok) return reject(out.status);
      const data = await out.json();
      // Opt-in test observer, after inference. Never forward credentials or headers.
      onCompletion?.({
        model,
        messages,
        response_id: data.id,
        response_model: data.model,
        content: data.choices[0].message.content,
        usage: data.usage,
        finish_reason: data.choices[0].finish_reason,
        timings: data.timings,
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: data.choices[0].message.content } }],
        }),
      );
    } catch {
      reject(502);
    }
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const port = Number(process.env.PORT || 8787);
  gateway().listen(port, "127.0.0.1", () =>
    console.log(
      "RUA SIM http://127.0.0.1:" +
        port +
        " · " +
        (process.env.EL_CHAT_URL ? "已设置上游" : "离线模式"),
    ),
  );
}
