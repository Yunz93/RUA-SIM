import { openai } from "./openai.js";
export const deepseek = {
  ...openai,
  label: "DeepSeek",
  defaultURL: "https://api.deepseek.com",
  endpoint(url) {
    if (url.origin === this.defaultURL && url.pathname === "/")
      url.pathname = "/chat/completions";
    else openai.endpoint(url);
  },
  visionOptions,
};
export function visionOptions(endpoint, model, effort = "low") {
  if (
    new URL(endpoint).origin !== "https://api.deepseek.com" ||
    ![
      "deepseek-flash",
      "deepseek-v4-flash",
      "deepseek-v4-flash-vision-exp",
    ].includes(model)
  )
    return {};
  return effort === "fast"
    ? { thinking: { type: "disabled" } }
    : { thinking: { type: "enabled" }, reasoning_effort: "low" };
}
