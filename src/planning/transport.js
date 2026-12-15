import { providerFor, plannerEndpoint } from "./providers/index.js";
export const plannerTimeoutMs = (vision) => (vision ? 120_000 : 30_000);
export class PlanningInterruption extends Error {
  constructor(message, delay = 1000) {
    super(message);
    this.delay = delay;
  }
}
const ensure = (ok, why) => {
  if (!ok) throw Error(why);
};
// Trace only the message bodies. Keep credentials, transport headers and
// provider-specific reasoning fields out of the UI and exported run.
export function traceCopy(value, key) {
  const clean = (text) =>
    (key ? text.replaceAll(key, "[已隐藏]") : text).replace(
      /Bearer\s+[^\s"',]+|sk-[a-zA-Z0-9_-]{12,}/gi,
      "[已隐藏]",
    );
  return JSON.parse(
    JSON.stringify(value, (name, v) => {
      if (
        /^(authorization|x-(goog-)?api-key|api[_-]?key|access[_-]?token|secret|password|cookie|headers?|thought|thinking|reasoning(_content)?)$/i.test(
          name,
        )
      )
        return "[已隐藏]";
      return typeof v === "string" ? clean(v) : v;
    }),
  );
}

export function parseModelJSON(text) {
  const cleaned = text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, "");
  try {
    return JSON.parse(cleaned);
  } catch (original) {
    // Fallback: extract the first balanced top-level JSON object when a model wraps JSON in prose.
    let start = -1,
      depth = 0,
      inString = false,
      escaped = false;
    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') {
        inString = true;
        continue;
      }
      if (ch === "{") {
        if (depth === 0) start = i;
        depth++;
      } else if (ch === "}") {
        if (depth > 0) depth--;
        if (depth === 0 && start >= 0) {
          try {
            return JSON.parse(cleaned.slice(start, i + 1));
          } catch {
            start = -1;
          }
        }
      }
    }
    throw original;
  }
}

export async function testConnection(c, signal) {
  const payload = {
    version: "4.0",
    type: "connection_check",
    observation_id:
      "ping_" + crypto.getRandomValues(new Uint32Array(2)).join("_"),
    instruction: "Respond with {\"action\":\"observe\"}.",
    robot: { actions: ["observe"] },
  };
  const system =
    'Connectivity test. Reply with ONLY the flat JSON object {"action":"observe"}.';
  const start = performance.now();
  await request(c, payload, system, signal);
  return { latency_ms: Math.round(performance.now() - start) };
}

export async function request(
  c,
  payload,
  system,
  signal,
  onMessage,
  image,
  onHeaders,
) {
  if (signal?.aborted) throw Error("请求已取消");
  const provider = providerFor(c);
  const url = plannerEndpoint(c);
  const options = image
    ? (provider.visionOptions?.(
        url,
        c.model,
        payload.quick_localization ? "fast" : c.visionEffort,
      ) ?? {})
    : payload.type === "task_observation"
      ? (provider.taskOptions?.(url, c.model, payload) ?? {})
      : {};
  // A reasoning response can deliver HTTP headers well before the JSON.
  // Avoid starting another paid request while Flash is still generating.
  const timeout =
    !image && options.thinking?.type === "enabled"
      ? 90000
      : plannerTimeoutMs(!!image);
  const { headers, body } = provider.build(c, system, payload, image, options);
  headers["Content-Type"] = "application/json";
  const ac = new AbortController();
  const stop = () => ac.abort();
  signal?.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, timeout);
  const start = performance.now();
  let status,
    headerMs,
    received = false;
  function emit(direction, message) {
    if (!onMessage) return;
    try {
      onMessage(
        traceCopy(
          {
            direction,
            model: provider.raw ? provider.label : c.model,
            observation_id: payload.observation_id,
            status,
            elapsed_ms: Math.round(performance.now() - start),
            timeout_ms: timeout,
            headers_ms: headerMs,
            message,
          },
          c.key,
        ),
      );
    } catch {
      // A display failure must never interrupt simulation or trigger a paid retry.
    }
  }
  try {
    emit(
      "send",
      !provider.raw
        ? {
            system,
            user: payload,
            ...options,
            ...(image ? { image: "JPEG 640×480" } : {}),
          }
        : { ...payload, ...(image ? { image: "JPEG 640×480" } : {}) },
    );
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: ac.signal,
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    status = res.status;
    headerMs = Math.round(performance.now() - start);
    if (res.ok) onHeaders?.();
    if (image && [408, 504].includes(status))
      throw new PlanningInterruption("视觉规划服务超时 · HTTP " + status, null);
    if (status === 401)
      throw Error("规划服务鉴权失败 · HTTP 401，请检查模型服务的 API Key");
    if (image && [400, 413, 415, 422].includes(res.status))
      throw Error(
        "视觉请求被拒绝 · HTTP " +
          res.status +
          "，请确认模型和接口支持图片输入。未发送仿真真值。",
      );
    if (!provider.raw && res.status === 404)
      throw Error(
        (await provider.notFound?.(res)) ??
          "HTTP 404 · 请核对服务地址、模型 ID 和访问权限",
      );
    if ([408, 429, 500, 502, 503, 504].includes(res.status)) {
      const after = res.headers.get("Retry-After");
      const delay =
        after &&
        (/^\d+$/.test(after)
          ? Number(after) * 1000
          : Date.parse(after) - Date.now());
      throw new PlanningInterruption(
        "规划服务返回 HTTP " + res.status,
        Math.max(1000, delay || 0),
      );
    }
    ensure(res.ok, "规划服务返回 HTTP " + res.status);
    const raw = await res.text();
    ac.signal.throwIfAborted();
    ensure(raw.length < 256000, "响应体过大");
    if (signal?.aborted) throw Error("请求已取消");
    const json = JSON.parse(raw);
    if (provider.raw) {
      received = true;
      emit("receive", json);
      return provider.read(json, c, payload);
    }
    const { text, missing, completion_tokens, reasoning_tokens } =
      provider.read(json);
    if (typeof text !== "string" || !text.trim())
      throw new PlanningInterruption(missing);
    let content;
    try {
      content = parseModelJSON(text);
    } finally {
      received = true;
      emit("receive", {
        assistant: content === undefined ? text : content,
        ...(image && Number.isInteger(completion_tokens)
          ? { completion_tokens }
          : {}),
        ...(image && Number.isInteger(reasoning_tokens)
          ? { reasoning_tokens }
          : {}),
      });
    }
    return content;
  } catch (e) {
    const expired = ac.signal.aborted && !signal?.aborted;
    const timeoutMessage = image
      ? "视觉规划超时 · " +
        timeout / 1000 +
        " 秒" +
        (status ? "内未收完模型回复" : "内未收到响应头")
      : "规划请求超过 " + timeout / 1000 + " 秒";
    if (!received)
      emit(
        "error",
        signal?.aborted
          ? "请求已取消"
          : expired
            ? timeoutMessage
            : e instanceof PlanningInterruption
              ? e.message
              : !status
                ? "连接失败"
                : status >= 400
                  ? "服务请求失败"
                  : "响应格式异常",
      );
    if (signal?.aborted) throw Error("请求已取消");
    if (expired)
      throw new PlanningInterruption(timeoutMessage, image ? null : 1000);
    if (e instanceof SyntaxError)
      throw new PlanningInterruption("服务未返回有效 JSON，请检查模型输出");
    if (e instanceof TypeError)
      throw new PlanningInterruption(
        "无法连接服务，请检查地址、跨域权限或本地网关",
      );
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}
