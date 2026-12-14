const fields = ["skill", "target", "destination"];
const pick = (a, path) =>
  path
    .split(".")
    .reduce((v, k) => (v && Object.hasOwn(v, k) ? v[k] : undefined), a);
export const custom = {
  label: "HTTP JSON",
  raw: true,
  placeholder: "https://…/plan",
  validate(c) {
    if (c.perception === undefined)
      for (const key of fields)
        if (
          typeof c[key] !== "string" ||
          !/^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)*$/.test(c[key])
        )
          throw Error("请填写 JSON 字段路径 · " + key);
  },
  build({ key }, system, payload, image) {
    return {
      headers: key ? { Authorization: "Bearer " + key } : {},
      body: image ? { ...payload, image_url: image } : payload,
    };
  },
  read(json, c, payload) {
    if (!json || typeof json !== "object" || Array.isArray(json))
      throw Error("服务未返回 JSON 对象");
    if (
      Object.hasOwn(json, "observation_id") &&
      json.observation_id !== payload.observation_id
    )
      throw Error("响应来自过期观测");
    if (
      payload.type !== "observation" ||
      (payload.capabilities && json.action === "stop")
    ) {
      const { observation_id, ...decision } = json;
      return decision;
    }
    return Object.fromEntries(fields.map((k) => [k, pick(json, c[k])]));
  },
};
