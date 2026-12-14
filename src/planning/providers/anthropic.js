export const anthropic = {
  label: "Anthropic Messages",
  defaultURL: "https://api.anthropic.com",
  endpoint(url) {
    if (url.pathname === "/") url.pathname = "/v1/messages";
    else if (/\/v1\/?$/.test(url.pathname))
      url.pathname = url.pathname.replace(/\/$/, "") + "/messages";
  },
  build({ model, key }, system, payload, image) {
    const content = [];
    if (image)
      content.push({
        type: "image",
        source: {
          type: "base64",
          media_type: "image/jpeg",
          data: image.split(",")[1],
        },
      });
    content.push({ type: "text", text: JSON.stringify(payload) });
    return {
      headers: {
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
        ...(key ? { "x-api-key": key } : {}),
      },
      body: {
        model,
        max_tokens: 4096,
        system,
        messages: [{ role: "user", content }],
      },
    };
  },
  read(json) {
    return {
      text: json?.content
        ?.filter((p) => p.type === "text")
        .map((p) => p.text)
        .join(""),
      completion_tokens: json?.usage?.output_tokens,
      missing: "Messages 响应缺少文本内容",
    };
  },
};
