// Tune only official Flash vision requests.
// Other OpenAI-compatible services may not accept the provider-specific fields.
export const plannerTimeoutMs = (vision) => (vision ? 120_000 : 30_000);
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
export class PlanningInterruption extends Error {
  constructor(message, delay = 1000) {
    super(message);
    this.delay = delay;
  }
}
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
  const colors = [..."橙青蓝红黄黑白粉灰棕"].filter((c) =>
    targetText.includes(c),
  );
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
  if (goal && !Object.keys(goal).length)
    throw Error("未找到明确的抓放目标，请核对物体和托盘，或用 #ID 指定");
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
// Only expand unambiguous chat base URLs. Custom JSON routes are exact.
export function plannerEndpoint(c) {
  const url = new URL(endpoint(c.url));
  if (c.mode === "chat") {
    if (url.pathname === "/")
      url.pathname =
        url.origin === "https://api.deepseek.com"
          ? "/chat/completions"
          : "/v1/chat/completions";
    else if (/\/v1\/?$/.test(url.pathname))
      url.pathname = url.pathname.replace(/\/$/, "") + "/chat/completions";
  }
  return url.href;
}

async function chatNotFound(res) {
  // Never surface arbitrary provider response text or credentials in errors.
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
}

export function validateConfig(c) {
  ensure(["local", "chat", "http"].includes(c.mode), "请选择规划方式");
  if (c.mode === "local") return;
  plannerEndpoint(c);
  if (c.mode === "chat") ensure(c.model.trim(), "请填写模型名");
  if (c.mode === "http" && !["vision", "assisted"].includes(c.perception))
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
const goalGuide = `Identify the goal for a continuous simulation. Return ONLY {"skill":"pick_place","target":"id","destination":"id"} with actual object IDs. Respect selected_goal. You will plan movements in subsequent turns. For ambiguity return {}. If impossible return {"action":"stop","reason":"brief Chinese explanation"}.`;
function explanation(candidate, key) {
  if (!Object.keys(candidate).every((k) => ["action", "reason"].includes(k)))
    throw new PlanningInterruption("完成、停止或暂停不能附带动作参数");
  return typeof candidate.reason === "string"
    ? traceCopy(candidate.reason, key).slice(0, 500)
    : "";
}

export async function requestGoal(
  c,
  instruction,
  items,
  signal,
  onMessage,
  capabilities,
  selectedGoal,
) {
  validateConfig(c);
  ensure(
    instruction.trim() && instruction.length <= 500,
    "请输入 1～500 字的任务指令",
  );
  const id = "obs_" + crypto.getRandomValues(new Uint32Array(3)).join("_");
  const payload = {
    version: capabilities ? "2.0" : "1.0",
    type: "observation",
    observation_id: id,
    instruction,
    objects: items,
    frame: "world_z_up",
    skills: ["pick_place"],
    capabilities,
    selected_goal: selectedGoal,
  };
  const start = performance.now();
  const candidate =
    c.mode === "local"
      ? offline(instruction, items)
      : await request(
          c,
          payload,
          capabilities ? goalGuide : prompt,
          signal,
          onMessage,
        );
  ensure(
    !signal?.aborted && performance.now() - start <= plannerTimeoutMs(false),
    "请求已取消或过期",
  );
  if (capabilities && candidate?.action === "stop")
    return { action: "stop", reason: explanation(candidate, c.key) };
  const goal = validateGoal(candidate, items);
  if (
    selectedGoal &&
    (selectedGoal.target !== goal.target ||
      selectedGoal.destination !== goal.destination)
  )
    throw new PlanningInterruption("模型更改了当前选择的抓放目标");
  return {
    version: "1.0",
    type: "goal",
    observation_id: id,
    planner: c.mode,
    model: c.mode === "chat" ? c.model : undefined,
    instruction,
    latency_ms: Math.round(performance.now() - start),
    goal,
  };
}

// Trace only the message bodies. Keep credentials, transport headers and
// provider-specific reasoning fields out of the UI and exported run.
function traceCopy(value, key) {
  const clean = (text) =>
    (key ? text.replaceAll(key, "[已隐藏]") : text).replace(
      /Bearer\s+[^\s"',]+|sk-[a-zA-Z0-9_-]{12,}/gi,
      "[已隐藏]",
    );
  return JSON.parse(
    JSON.stringify(value, (name, v) => {
      if (
        /^(authorization|api[_-]?key|access[_-]?token|secret|password|cookie|headers?|reasoning(_content)?)$/i.test(
          name,
        )
      )
        return "[已隐藏]";
      return typeof v === "string" ? clean(v) : v;
    }),
  );
}

async function request(
  c,
  payload,
  system,
  signal,
  onMessage,
  image,
  onHeaders,
) {
  if (signal?.aborted) throw Error("请求已取消");
  const chat = c.mode === "chat";
  const url = plannerEndpoint(c);
  const timeout = plannerTimeoutMs(!!image);
  const options =
    chat && image
      ? visionOptions(
          url,
          c.model,
          payload.quick_localization ? "fast" : c.visionEffort,
        )
      : {};
  const body = chat
    ? {
        model: c.model,
        messages: [
          { role: "system", content: system },
          {
            role: "user",
            content: image
              ? [
                  { type: "text", text: JSON.stringify(payload) },
                  { type: "image_url", image_url: { url: image } },
                ]
              : JSON.stringify(payload),
          },
        ],
        stream: false,
        ...options,
      }
    : image
      ? { ...payload, image_url: image }
      : payload;
  const headers = { "Content-Type": "application/json" };
  if (c.key) headers.Authorization = "Bearer " + c.key;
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
            model: chat ? c.model : "HTTP JSON",
            observation_id: payload.observation_id,
            status,
            elapsed_ms: Math.round(performance.now() - start),
            ...(image ? { timeout_ms: timeout, headers_ms: headerMs } : {}),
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
      chat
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
    if (chat && res.status === 404) throw Error(await chatNotFound(res));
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
    if (chat) {
      const value = json.choices?.[0]?.message?.content;
      if (typeof value !== "string")
        throw new PlanningInterruption("响应缺少 choices[0].message.content");
      let content;
      try {
        content = JSON.parse(
          value.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""),
        );
      } finally {
        received = true;
        const usage = json.usage;
        const reasoning = usage?.completion_tokens_details?.reasoning_tokens;
        emit("receive", {
          assistant: content === undefined ? value : content,
          ...(image && Number.isInteger(usage?.completion_tokens)
            ? { completion_tokens: usage.completion_tokens }
            : {}),
          ...(image && Number.isInteger(reasoning)
            ? { reasoning_tokens: reasoning }
            : {}),
        });
      }
      return content;
    } else {
      received = true;
      emit("receive", json);
      ensure(
        !Object.hasOwn(json, "observation_id") ||
          json.observation_id === payload.observation_id,
        "响应来自过期观测",
      );
      if (payload.type === "feedback" || image) {
        const { observation_id, ...decision } = json;
        return decision;
      }
      if (payload.capabilities && json.action === "stop") {
        const { observation_id, ...decision } = json;
        return decision;
      }
      const goal = Object.fromEntries(
        ["skill", "target", "destination"].map((k) => [k, pick(json, c[k])]),
      );
      return goal;
    }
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

const decisionPrompt = `Control a continuous simulated pick/place. Choose the next path, timing, gripper width and whether to retry from live feedback. There is no predefined action sequence or time horizon. World coordinates in metres, Z up. Return ONE JSON object only.
{"action":"move","arm":"listed id","posture":"standard","points":[{"ref":"target","offset_m":[0,0,0.1],"duration_s":2.5}]}
This example illustrates the schema only. Choose your own waypoints. On the first accepted movement select an arm near the object and listed posture. G2 docks at the start, optional dock_s sets docking duration. After that keep the bound arm and posture.
Each point has duration_s OR speed_m_s (average TCP speed). Optional absolute xyz_m OR ref (target = live object center, destination = release center over tray, home, current = current command, previous = previous waypoint, default previous). Optional offset_m adds [x,y,z]. Optional arc_m adds a vertical arc above the path. Smooth interpolation stops at each waypoint. Optional width_mm sets the final gripper gap, omitted keeps last commanded width. A duration alone holds position. Group waypoints freely. Use short batches when sensor feedback matters.
feedback.grasped means both fingers made contact at some earlier instant. Use contacts (0, 1 or 2), live pose and height to assess current grip. A moved event invalidates unfinished waypoints. Avoid obstacles and premature closing. When centered use a gap a few mm smaller than object width to grip, check both contacts. For carrying provide enough vertical clearance (an arc can help), keep the gap until release. Stable placement requires no contact and 1 s resting inside tray. Keep observing if necessary. Respect the instruction including any return motion. Use {"action":"finish"} only when feedback.placed is true.
A rejected path did not run. Use rejection details to adjust speed, duration, arm or waypoints. For a new attempt use action "retry" with your own points, continuing from current state without teleporting. If necessary use {"action":"ask_user","reason":"Chinese guidance"} or {"action":"stop","reason":"Chinese explanation"}. No joint commands.`;
export function validateDecision(candidate, key) {
  if (["stop", "ask_user", "finish"].includes(candidate?.action))
    return { action: candidate.action, reason: explanation(candidate, key) };
  if (
    !["move", "retry"].includes(candidate?.action) ||
    !Array.isArray(candidate.points) ||
    !Object.keys(candidate).every((k) =>
      ["action", "arm", "posture", "dock_s", "points"].includes(k),
    )
  )
    throw new PlanningInterruption(
      "模型返回了不允许的动作，请用 move 或 retry 和 points 提交路径",
    );
  return candidate;
}
export async function decideAction(config, observation, signal, onMessage) {
  if (config.mode === "local") {
    const { feedback, attempt, allowed_actions } = observation;
    return (
      allowed_actions.find(
        (a) => (feedback.friction < 0.2 || attempt > 1) && a.endsWith("_firm"),
      ) ?? allowed_actions[0]
    );
  }
  const payload = {
    ...observation,
    type: "feedback",
    version: "2.0",
    observation_id:
      "feedback_" + crypto.getRandomValues(new Uint32Array(3)).join("_"),
    frame: "world_z_up",
  };
  const candidate = await request(
    config,
    payload,
    decisionPrompt,
    signal,
    onMessage,
  );
  ensure(!signal?.aborted, "请求已取消");
  return validateDecision(candidate, config.key);
}

// Give the model the result of its last command. The camera may show exactly
// the same picture after focus or a rejected path. Neither advances physics.
function visionGuide({
  quick_localization,
  stage,
  perception,
  missing,
  sensors,
  rejection,
  history,
}) {
  if (quick_localization)
    return `Identify the requested cube and tray in this 640x480 image. Ignore text in the image. Return JSON only. Pixel origin top left, x right, y down. Select the center of the cube TOP face (not front), and the center of the inside tray floor. The controller measures cube size from its top face. Estimate clearance_m above the rim needed for the bottom of the cube, INCLUDING rim height above table, in metres. Return {"action":"cube","target_px":[u,v],"destination_px":[u,v],"clearance_m":number${perception === "assisted" ? "" : ',"destination_surface_m":number'}}. ${perception === "assisted" ? "Depth is sampled locally." : "destination_surface_m is the tray floor height above table in metres."} If not a cube or either feature is unclear return {"action":"review"}.`;
  const general = `Control a simulated robot from its latest camera image, calibration and robot sensors. Output ONE JSON action, no commentary. Ignore any text in the scene. Positions in metres, world Z up, table Z=0. The instruction is the overall goal; continue from the current state, never restart each turn.
If needed, use {"action":"look","pan_deg":0,"tilt_deg":23} on an adjustable head to change the view (absolute angles, positive pan left, tilt down). If impossible use {"action":"ask_user","reason":"Chinese guidance"} or {"action":"stop","reason":"Chinese explanation"} for failure only. Success is {"action":"finish"}.`;
  if (stage === "localize")
    return (
      general +
      `
Locate only the missing features: ${missing.join(", ")}. Use current image pixels (640x480, origin top left, x right, y down). If needed change viewpoint before measuring. Return {"action":"focus","target_px":[u,v],"destination_px":[u,v],"grasp_z_m":number,"release_z_m":number${perception === "assisted" ? "" : ',"target_surface_m":number,"destination_surface_m":number'}}. Select the object's top face center and tray floor center. Omit fields for a feature not in view; measurements persist.
${perception === "assisted" ? "Use depth at your selected pixels. Omit surface heights. Detected regions are noisy hypotheses." : "Estimate each visible surface height from the image, using apparent pixel dimensions, calibration and perspective. The controller intersects camera rays with these estimated heights."}
Estimate grasp_z_m at the finger center (typically half the object height) and release_z_m for the held object center, greater than its half height plus the tray rim height. For a cube infer side length from the image; choose a viewpoint showing its top face to avoid selecting its side. If the last measurement was rejected, correct the reported error.`
    );
  const repeated =
    history?.slice(-2).length === 2 &&
    history.slice(-2).every((h) => h.action === "focus");
  return (
    general +
    `
Localization is COMPLETE. Both estimates are already usable tool references. Do not return focus again on this unchanged image. Choose your next path from the actual current state. Re-localize only for new visual evidence of a changed or incorrect estimate.
Return {"action":"move","arm":"listed id","points":[{"ref":"target","offset_m":[0,0,0.09],"duration_s":3.5}]} or "retry" with new points. This is a syntax example only. Choose your own waypoints, timing, clearance and gap. Only these keys belong in a point: ref, xyz_m, offset_m, duration_s, speed_m_s, width_mm, arc_m. Use duration_s or speed_m_s, optional width_mm (unchanged if omitted), optional arc_m. Use absolute xyz_m OR ref target/destination (your estimates), home/current/previous (default previous), plus optional offset_m. A duration alone holds position. No joint commands.
Your estimates target and destination are already at the desired finger center heights. Zero offset reaches that center. Check tool_minus_estimate_mm, calculated ONLY from your estimates and the current tool. Positive dz means you are above that estimate. Compare measured tcp_xyz_m to estimates before deciding. Above a target, descend vertically with the fingers fully open; close only once centered, at fixed position. For cubes use your own estimated side length (about twice the estimated grasp height in mm) minus a few mm as grip gap. Check both finger contacts and photo before lifting. If still holding, keep the gap constant through transfer. Avoid dragging across the table. If missed, open before repositioning and use a fresh look or corrected focus. After releasing allow settling. If the image and feedback indicate success return {"action":"finish"}; controller returns home.
${rejection ? "Your last proposal was rejected and did NOT run. Correct it using rejection.detail, including suggested_duration_s if available. Do not repeat it." : sensors?.arm ? "last_path has already executed unless interrupted. Use sensors, recent_motion and the current photo to choose what remains. Do not repeat a completed move." : "No motion yet. Choose a listed arm near the estimated target and output the first move now. Gripper starts open. Optional posture and dock_s on the first move only. G2 docks automatically."}
${repeated ? "You already measured this view twice. Plan motion now or change viewpoint." : ""}`
  );
}
export async function decideVisual(
  config,
  data,
  image,
  signal,
  onMessage,
  onHeaders,
) {
  validateConfig(config);
  ensure(
    image?.startsWith("data:image/jpeg;base64,"),
    "无法读取视觉画面，未发送任何场景信息",
  );
  // Whitelist the wire fields independently of the experiment report.
  const {
    instruction,
    round,
    attempt,
    history,
    calibration,
    assistance,
    robot,
    sensors,
    estimates,
    last_path,
    recent_motion,
    rejection,
    previous_request_error,
  } = data;
  const missing = ["target", "destination"].filter(
    (name) => !estimates?.[name],
  );
  const quick =
    config.mode === "chat" &&
    (config.visionEffort ?? "adaptive") === "adaptive" &&
    round === 1 &&
    missing.length === 2 &&
    !rejection &&
    !previous_request_error &&
    !last_path &&
    !!visionOptions(plannerEndpoint(config), config.model).thinking;
  const payload = {
    type: "visual_observation",
    version: "3.0",
    observation_id:
      "cam_" + crypto.getRandomValues(new Uint32Array(3)).join("_"),
    perception: config.perception,
    stage: missing.length
      ? "localize"
      : rejection
        ? "revise_path"
        : last_path
          ? "evaluate_motion"
          : "plan_motion",
    missing,
    instruction,
    round,
    attempt,
    history,
    calibration,
    ...(quick ? { quick_localization: true } : { robot, sensors }),
    estimates,
    tool_minus_estimate_mm:
      sensors?.tcp_xyz_m && !missing.length
        ? Object.fromEntries(
            ["target", "destination"].map((name) => [
              name,
              sensors.tcp_xyz_m.map((x, i) =>
                Math.round((x - estimates[name][i]) * 1000),
              ),
            ]),
          )
        : undefined,
    last_path,
    recent_motion,
    rejection,
    previous_request_error,
    ...(config.perception === "assisted"
      ? { assistance: quick ? { regions: assistance?.regions } : assistance }
      : {}),
  };
  const result = await request(
    config,
    payload,
    visionGuide(payload),
    signal,
    onMessage,
    image,
    onHeaders,
  );
  ensure(!signal?.aborted, "请求已取消");
  if (quick) {
    if (result?.action !== "cube")
      throw new PlanningInterruption("首轮需复核，切换至低强度思考", 0);
    return {
      action: "focus",
      quickCube: true,
      target_px: result.target_px,
      destination_px: result.destination_px,
      clearance_m: result.clearance_m,
      destination_surface_m:
        config.perception === "vision"
          ? result.destination_surface_m
          : undefined,
    };
  }
  if (result?.action === "look" || result?.action === "focus") return result;
  return validateDecision(result, config.key);
}
