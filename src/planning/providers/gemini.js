export const gemini = {
  label: "Gemini generateContent",
  defaultURL: "https://generativelanguage.googleapis.com",
  endpoint(url, { model }) {
    const id = model?.replace(/^models\//, "");
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(id || ""))
      throw Error("请填写有效的 Gemini 模型 ID");
    const base = url.pathname.replace(/\/$/, "");
    if (base.endsWith(":generateContent")) {
      if (!base.endsWith("/models/" + id + ":generateContent"))
        throw Error("请求地址与 Gemini 模型 ID 不一致");
      url.pathname = base;
    } else
      url.pathname = (base || "/v1beta") + "/models/" + id + ":generateContent";
  },
  build({ key }, system, payload, image) {
    const parts = [{ text: JSON.stringify(payload) }];
    if (image)
      parts.push({
        inlineData: { mimeType: "image/jpeg", data: image.split(",")[1] },
      });
    return {
      headers: key ? { "x-goog-api-key": key } : {},
      body: {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts }],
        generationConfig: { responseMimeType: "application/json" },
      },
    };
  },
  read(json) {
    const parts = json?.candidates?.[0]?.content?.parts;
    return {
      text: parts
        ?.filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join(""),
      completion_tokens: json?.usageMetadata?.candidatesTokenCount,
      reasoning_tokens: json?.usageMetadata?.thoughtsTokenCount,
      missing: "Gemini 响应缺少候选文本",
    };
  },
};
