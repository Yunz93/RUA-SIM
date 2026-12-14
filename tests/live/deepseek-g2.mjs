import { pathToFileURL } from "node:url";

// Match exactly one requested version and tier. Never silently switch models.
export function selectModel(ids, requested) {
  const matches = requested
    ? ids.filter((id) => id === requested)
    : ids.filter((id) => /^deepseek-(?:v?4\.1-flash|flash-v?4\.1)$/i.test(id));
  if (matches.length !== 1)
    throw new Error(
      "未能唯一匹配 " +
        (requested || "DeepSeek 4.1 Flash") +
        "。请先核对模型，再通过 EL_MODEL 指定完整 ID。账户可用模型为 " +
        ids.join(", "),
    );
  return matches[0];
}

async function main() {
  const key = process.env.EL_API_KEY?.trim();
  if (!key) throw new Error("请在密钥设置中绑定 EL_API_KEY。");
  const origin = "https://api.deepseek.com";
  const response = await fetch(origin + "/models", {
    headers: { Authorization: "Bearer " + key },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error("查询 DeepSeek 模型列表失败，HTTP " + response.status);
  const ids = (await response.json()).data.map((m) => m.id);
  process.env.EL_MODEL = selectModel(ids, process.env.EL_MODEL);
  process.env.EL_API_KEY = key;
  process.env.EL_CHAT_URL = origin + "/chat/completions";
  process.env.EL_OUT ||= "artifacts/live/G2-DeepSeek-" + Date.now();
  await import("./g2-llm.mjs");
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
