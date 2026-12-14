export const modes = {
  local: "离线规则",
  chat: "OpenAI 兼容",
  http: "HTTP JSON",
};
const ensure = (ok, why) => {
  if (!ok) throw Error(why);
};
export function observation(objects) {
  return objects.map((o) => ({
    id: o.id,
    name: o.name,
    role: o.kind === "tray" ? "destination" : "target",
    xyz_m: [o.x0 * 0.3, -o.z0 * 0.3, o.h * 0.15].map((v) => +v.toFixed(5)),
    size_m: [o.w * 0.3, o.d * 0.3, o.h * 0.3].map((v) => +v.toFixed(5)),
  }));
}
const synonyms = {
  方块: ["方块", "立方体", "方形块", "cube"],
  圆柱: ["圆柱", "柱体", "cylinder"],
  长方体: ["长方体", "长方块", "cuboid"],
  球体: ["球", "ball"],
  圆盘: ["圆盘", "disk"],
  托盘: ["托盘", "盘子", "tray"],
};
function offline(text, items) {
  const s = text
    .trim()
    .toLowerCase()
    .replaceAll("绿色", "青色")
    .replaceAll("绿", "青")
    .replaceAll("长方块", "长方体");
  ensure(
    /放|移|搬|送|装|put|move|place/.test(s) &&
      !/不要|别|禁止|不许|并且|然后|分别|依次|除了|保留|不能|再把|\bnot\b/.test(
        s,
      ),
    "离线模式仅支持单次抓放，例如“把橙色方块放入托盘”",
  );
  const refs = s.match(/#[a-z0-9]+/g)?.map((t) => t.slice(1)) || [];
  ensure(
    refs.every((id) => items.some((o) => o.id === id)),
    "指令引用了场景外的物体",
  );
  const shapes = Object.keys(synonyms).filter(
    (k) => k !== "托盘" && synonyms[k].some((alias) => s.includes(alias)),
  );
  const targetText = s.replace(/灰色?(?=托盘|盘子)/g, "");
  const colors = [..."橙青蓝红黄黑白粉灰棕"].filter((c) => targetText.includes(c));
  ensure(
    !/(?:白|粉|蓝|青|红|橙|黄|绿|黑|棕)色?托盘/.test(s),
    "场景中仅支持灰色托盘",
  );
  ensure(shapes.length <= 1 && colors.length <= 1, "请只指定一个抓取目标");
  function select(role) {
    let pool = items.filter((o) => o.role === role);
    const byId = pool.filter((o) => refs.includes(o.id));
    ensure(byId.length <= 1, "每次只能指定一个目标和一个托盘");
    if (byId.length) pool = byId;
    if (role === "target") {
      ensure(
        byId.length || shapes.length || colors.length,
        "请指定抓取物体的颜色、形状或 #ID",
      );
      pool = pool.filter(
        (o) =>
          (!colors.length || o.name.startsWith(colors[0])) &&
          (!shapes.length || o.name.endsWith(shapes[0])),
      );
    } else
      ensure(
        byId.length || synonyms.托盘.some((k) => s.includes(k)),
        "请指定放置托盘",
      );
    ensure(pool.length, "未找到对应物体，请检查名称或使用 #ID");
    ensure(
      pool.length === 1,
      "存在多个匹配项，请使用 " + pool.map((o) => "#" + o.id).join(" 或 "),
    );
    return pool[0].id;
  }
  return {
    skill: "pick_place",
    target: select("target"),
    destination: select("destination"),
  };
}
export function validateGoal(goal, items) {
  ensure(
    goal && goal.skill === "pick_place" && Object.keys(goal).length === 3,
    "仅允许返回 skill、target 和 destination，技能必须是 pick_place",
  );
  for (const key of ["target", "destination"])
    ensure(
      items.some((o) => o.role === key && o.id === goal[key]),
      "无效的场景引用 · " + key,
    );
  return {
    skill: goal.skill,
    target: goal.target,
    destination: goal.destination,
  };
}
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
export function validateConfig(c) {
  ensure(["local", "chat", "http"].includes(c.mode), "请选择规划方式");
  if (c.mode === "local") return;
  endpoint(c.url);
  if (c.mode === "chat") ensure(c.model.trim(), "请填写模型名");
  if (c.mode === "http")
    for (const key of ["skill", "target", "destination"])
      ensure(
        /^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)*$/.test(c[key]),
        "请填写 JSON 字段路径 · " + key,
      );
}
const pick = (a, path) =>
  path
    .split(".")
    .reduce((v, k) => (v && Object.hasOwn(v, k) ? v[k] : undefined), a);
const prompt =
  'Return ONLY one JSON object with exactly these fields: {"skill":"pick_place","target":"<target id>","destination":"<destination id>"}. Use the IDs from the supplied objects. Resolve Chinese or English instructions. If ambiguous, unsupported or impossible, return {}. Never send motion commands.';
export async function requestGoal(c, instruction, items, signal) {
  validateConfig(c);
  ensure(
    instruction.trim() && instruction.length <= 500,
    "请输入 1～500 字的任务指令",
  );
  const id = "obs_" + crypto.getRandomValues(new Uint32Array(3)).join("_");
  const payload = {
    version: "1.0",
    type: "observation",
    observation_id: id,
    instruction,
    objects: items,
    frame: "world_z_up",
    skills: ["pick_place"],
  };
  const start = performance.now();
  let candidate;
  if (c.mode === "local") candidate = offline(instruction, items);
  else {
    const chat = c.mode === "chat";
    const body = chat
      ? {
          model: c.model,
          messages: [
            { role: "system", content: prompt },
            { role: "user", content: JSON.stringify(payload) },
          ],
          stream: false,
        }
      : payload;
    const headers = { "Content-Type": "application/json" };
    if (c.key) headers.Authorization = "Bearer " + c.key;
    const ac = new AbortController();
    const stop = () => ac.abort();
    signal?.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(stop, 30000);
    try {
      const res = await fetch(endpoint(c.url), {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: ac.signal,
        redirect: "error",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      ensure(res.ok, "规划服务返回 HTTP " + res.status);
      const raw = await res.text();
      ensure(raw.length < 256000, "响应体过大");
      const json = JSON.parse(raw);
      if (chat) {
        const value = json.choices?.[0]?.message?.content;
        ensure(
          typeof value === "string",
          "响应缺少 choices[0].message.content",
        );
        candidate = JSON.parse(
          value.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""),
        );
      } else {
        ensure(
          !Object.hasOwn(json, "observation_id") || json.observation_id === id,
          "响应来自过期观测",
        );
        candidate = Object.fromEntries(
          ["skill", "target", "destination"].map((k) => [k, pick(json, c[k])]),
        );
      }
    } catch (e) {
      if (ac.signal.aborted) throw Error("规划已取消或超过 30 秒");
      if (e instanceof SyntaxError)
        throw Error("服务未返回有效 JSON，请检查模型输出");
      if (e instanceof TypeError)
        throw Error("无法连接服务，请检查地址、跨域权限或本地网关");
      throw e;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
  }
  ensure(
    !signal?.aborted && performance.now() - start <= 30000,
    "请求已取消或过期",
  );
  return {
    version: "1.0",
    type: "goal",
    observation_id: id,
    planner: c.mode,
    model: c.mode === "chat" ? c.model : undefined,
    instruction,
    latency_ms: Math.round(performance.now() - start),
    goal: validateGoal(candidate, items),
  };
}
