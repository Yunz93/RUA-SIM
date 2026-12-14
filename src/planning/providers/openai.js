export const openai = {
  label: "OpenAI 兼容",
  placeholder: "例如 https://api.deepseek.com",
  endpoint(url) {
    if (url.pathname === "/") url.pathname = "/v1/chat/completions";
    else if (/\/v1\/?$/.test(url.pathname))
      url.pathname = url.pathname.replace(/\/$/, "") + "/chat/completions";
  },
  build({ model, key }, system, payload, image, options) {
    const text = JSON.stringify(payload);
    return {
      headers: key ? { Authorization: "Bearer " + key } : {},
      body: {
        model,
        messages: [
          { role: "system", content: system },
          {
            role: "user",
            content: image
              ? [
                  { type: "text", text },
                  { type: "image_url", image_url: { url: image } },
                ]
              : text,
          },
        ],
        stream: false,
        ...options,
      },
    };
  },
  read(json) {
    const content = json?.choices?.[0]?.message?.content;
    return {
      text: Array.isArray(content)
        ? content
            .filter((p) => p.type === "text")
            .map((p) => p.text)
            .join("")
        : content,
      missing: "响应缺少 choices[0].message.content",
      completion_tokens: json?.usage?.completion_tokens,
      reasoning_tokens:
        json?.usage?.completion_tokens_details?.reasoning_tokens,
    };
  },
  async notFound(res) {
    const body = await res.json().catch(() => null);
    const error = body?.error;
    const code = error?.code ?? body?.code ?? error?.type;
    const message = typeof error === "string" ? error : error?.message;
    if (
      /^(model_not_found|ModelNotFound|DeploymentNotFound)$/i.test(code) ||
      (typeof message === "string" &&
        /\bmodel\b.{0,160}\b(not found|does not exist)\b/i.test(message))
    )
      return "HTTP 404 · 模型或部署不可用，请在「配置服务」核对模型 ID 和访问权限。";
    return "HTTP 404 · 请在「配置服务」核对 Chat Completions 的 POST 地址（通常以 /chat/completions 结尾）和模型 ID。";
  },
};
