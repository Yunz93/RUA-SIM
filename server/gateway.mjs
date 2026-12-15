import http from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  endpoint,
  plannerTimeoutMs,
  visionOptions,
} from "../src/planning/planner.js";

// Loopback only. One fixed upstream, no browser-supplied destination or forwarded credentials.
export function gateway({
  url = process.env.EL_CHAT_URL,
  key = process.env.EL_API_KEY,
  onCompletion,
} = {}) {
  const html = readFileSync(new URL("../dist/RUA-SIM.html", import.meta.url));
  const upstream = url && endpoint(url);
  return http.createServer(async (req, res) => {
    const port = req.socket.localPort;
    const allowedHosts = new Set(["127.0.0.1:" + port, "localhost:" + port]);
    const allowedOrigins = new Set([
      "http://127.0.0.1:" + port,
      "http://localhost:" + port,
    ]);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Frame-Options", "DENY");
    const reject = (status) => {
      if (!res.writableEnded && !res.destroyed) {
        res.writeHead(status);
        res.end();
      }
    };
    if (!allowedHosts.has(req.headers.host)) return reject(403);
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(html);
    }
    if (req.method !== "POST" || req.url !== "/v1/chat/completions")
      return reject(404);
    if (
      !allowedOrigins.has(req.headers.origin) ||
      !req.headers["content-type"]?.startsWith("application/json")
    )
      return reject(403);
    if (!upstream) return reject(503);
    let deadline;
    try {
      const chunks = [];
      let totalBytes = 0;
      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += buf.length;
        if (totalBytes > 1024 * 1024) {
          reject(413);
          req.destroy();
          return;
        }
        chunks.push(buf);
      }
      const { messages, model } = JSON.parse(
        Buffer.concat(chunks).toString("utf8"),
      );
      if (
        !Array.isArray(messages) ||
        typeof model !== "string" ||
        messages.length !== 2
      )
        return reject(400);
      const content = messages[1]?.content;
      const vision =
        Array.isArray(content) &&
        content.some((part) => part?.type === "image_url");
      const options = vision ? visionOptions(upstream, model) : {};
      const headers = { "Content-Type": "application/json" };
      if (key) headers.Authorization = "Bearer " + key;
      const disconnected = new AbortController();
      if (res.destroyed) return;
      res.once("close", () => disconnected.abort());
      // Leave enough time for the client to receive an explicit 504.
      deadline = AbortSignal.timeout(
        plannerTimeoutMs(vision) - (vision ? 5000 : 1000),
      );
      const out = await fetch(upstream, {
        method: "POST",
        headers,
        redirect: "error",
        signal: AbortSignal.any([disconnected.signal, deadline]),
        body: JSON.stringify({ model, messages, stream: false, ...options }),
      });
      if (!out.ok) return reject(out.status);
      const data = await out.json();
      const replyContent = data?.choices?.[0]?.message?.content;
      if (typeof replyContent !== "string" && !Array.isArray(replyContent)) {
        console.error("[gateway] malformed upstream payload: missing choices[0].message.content");
        return reject(502);
      }
      // Opt-in test observer, after inference. Never forward credentials or headers.
      onCompletion?.({
        model,
        messages,
        response_id: data.id,
        response_model: data.model,
        content: replyContent,
        usage: data.usage,
        finish_reason: data.choices[0].finish_reason,
        timings: data.timings,
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: replyContent } }],
        }),
      );
    } catch (err) {
      if (!deadline?.aborted) {
        console.error("[gateway] upstream error:", err?.name || "Error");
      }
      if (!res.destroyed) reject(deadline?.aborted ? 504 : 502);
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
