import { openai } from "./openai.js";
import { deepseek } from "./deepseek.js";
import { anthropic } from "./anthropic.js";
import { gemini } from "./gemini.js";
import { custom } from "./custom.js";
export const providers = {
  chat: openai,
  deepseek,
  anthropic,
  gemini,
  http: custom,
};
export const remoteModes = Object.keys(providers);
export const modes = {
  local: "离线规则",
  ...Object.fromEntries(remoteModes.map((k) => [k, providers[k].label])),
};
export function providerFor(c) {
  if (!Object.hasOwn(providers, c.mode)) throw Error("请选择规划方式");
  // Existing direct DeepSeek connections keep their chat keychain account.
  if (
    c.mode === "chat" &&
    new URL(endpoint(c.url)).origin === deepseek.defaultURL
  )
    return deepseek;
  return providers[c.mode];
}
const ensure = (ok, message) => {
  if (!ok) throw Error(message);
};
export function endpoint(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw Error("请填写完整的服务 URL");
  }
  ensure(
    !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      (u.protocol === "https:" ||
        (u.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname))),
    "请使用 HTTPS 或本机 HTTP 地址，不要在 URL 中附带密钥",
  );
  return u.href;
}

export function plannerEndpoint(c) {
  const url = new URL(endpoint(c.url));
  providerFor(c).endpoint?.(url, c);
  return url.href;
}
export function validateConfig(c) {
  if (c.mode === "local") return;
  const provider = providerFor(c);
  if (!provider.raw && (typeof c.model !== "string" || !c.model.trim()))
    throw Error("请填写模型名");
  plannerEndpoint(c);
  provider.validate?.(c);
}
export function supportsQuickVision(c) {
  return !!providerFor(c).visionOptions?.(plannerEndpoint(c), c.model).thinking;
}
