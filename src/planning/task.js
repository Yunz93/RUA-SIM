import { taskActions } from "../robots/capabilities.js";
import { taskDecision } from "./actions.js";
import { request } from "./transport.js";
import { validateConfig, supportsQuickVision } from "./providers/index.js";
import { vector } from "./tasks/locate.js";
export { resolveLandmarks } from "./tasks/locate.js";
import { maxRounds } from "./loop.js";
import { robotObservation } from "./visual-observation.js";

export function taskObservation(config, data) {
  const { robot, sensors } = robotObservation(data);
  const visual = config.perception !== "truth";
  const observation = {
    version: "4.0",
    type: visual ? "visual_observation" : "task_observation",
    observation_id:
      "task_" + crypto.getRandomValues(new Uint32Array(3)).join("_"),
    perception: config.perception,
    frame: "world_z_up",
    instruction: data.instruction,
    stage: data.stage,
    sim_ms: data.sim_ms,
    round: data.round,
    remaining_requests: maxRounds - data.round,
    attempt: data.attempt,
    robot: { ...robot, actions: robot.actions ?? taskActions(robot) },
    sensors,
    history: (data.history ?? []).map(({ round, stage, action }) => ({
      round,
      stage,
      action,
    })),
    plan: data.plan,
    criteria: data.criteria,
    checks: data.checks?.map(({ object, xyz_m, tolerance_m }) => ({
      object,
      xyz_m,
      tolerance_m,
    })),
    landmarks: data.landmarks,
    last_path: data.last_path,
    recent_motion: data.recent_motion,
    previous_path_interrupted: data.interrupted || undefined,
    rejection: data.rejection,
    previous_request_error: data.previous_request_error,
  };
  if (!visual)
    return {
      ...observation,
      objects: data.objects,
      friction: data.robot.friction,
    };
  return {
    ...observation,
    calibration: data.calibration,
    ...(config.perception === "assisted"
      ? { assistance: data.assistance }
      : {}),
    ...((config.visionEffort ?? "adaptive") === "adaptive" &&
    data.round === 1 &&
    !data.rejection &&
    !data.previous_request_error &&
    !data.landmarks &&
    supportsQuickVision(config)
      ? { quick_localization: true }
      : {}),
  };
}

function guide({ robot, perception }) {
  const has = (a) => robot.actions.includes(a);
  return [
    "你控制仿真机器人。按原始 instruction 自主定义完成标准、拆解和执行任务。每轮只返回一个 JSON 动作对象，action 取 robot.actions。可附 plan、criteria 字符串记录后续步骤和可观测验收条件，勿输出思维过程。动作执行后会收到新观测。根据实际反馈决定继续、调整或重试，不能把已发命令当成已完成。坐标为米，Z 向上，桌面 z=0。observe 获取新观测。",
    perception === "truth"
      ? "objects 给出物体中心与尺寸，id 可直接作为 ref。"
      : "根据当前相机图像、标定和传感器自主识别。任一动作可附 landmarks 数组，元素为 {name,px:[u,v],surface_m,offset_m}，像素原点左上，surface_m 为像素所在表面估计的世界高度，offset_m 为可选三维偏移。" +
        (perception === "assisted" ? "可省略 surface_m 直接采样深度。" : "") +
        '可选 measure:"cube" 测量桌面正方体中心，此时 px 指向物体且无需 surface_m。也可用 {name,xyz_m:[x,y,z]}。同轮即可按名称引用，后续同名覆盖，坐标不会跟随物体更新。',
    perception === "truth" &&
      "可附 landmarks:[{name,xyz_m:[x,y,z]}] 保存任意固定参考点。物体 id 始终指向最新中心，引用原位请另取名称。",
    has("move_head") && "move_head 用绝对 pan_deg、tilt_deg，正倾角向下。",
    "move_tcp 或 retry 指定 arm 和 points 数组。每个点用 xyz_m:[x,y,z] 或 ref，附可选 offset_m:[dx,dy,dz]、arc_m、width_mm，必须指定 duration_s 或运动均速 speed_m_s 二选一。ref 可用 home、current、previous(默认上一点)、自定义地标。位置指夹爪中心。宽度保持到下次改变。静止点须用时长。recent_motion 中 both_pads_ms 是该段双指同时接触的累计采样时长，接触传感器采样间隔 10 毫秒。对时长无硬性要求时，可在 move_tcp、retry、set_gripper 顶层设 allow_slowdown:true，允许本地仅对超速段延长时间，实际调整见 last_path.timings。否则严格按指定时长校验。拒绝后参考 rejection.detail 修改路径。set_gripper 指定 width_mm、duration_s。wait 指定 duration_s，按仿真时间保持当前命令。",
    robot.arms.length > 1 &&
      !has("park_arm") &&
      "首段选定手臂后，本轮运行保持同一手臂。",
    has("park_arm") &&
      "切换手臂前先 park_arm 松爪收臂，再指定另一 arm。单次仅驱动一臂。",
    has("move_base") &&
      "底盘只支持 move_base 指定 destination 为 dock 或 home，退回前会先松爪收臂。首次操作臂自动停靠。可指定 dock_s。" +
        (has("set_posture")
          ? "底盘在 home 时可用 set_posture 指定 posture 并停靠，或在首次操作臂时指定 posture。"
          : ""),
    "finish 必须附 answer 或 reason 报告观测结果或完成证据，随后自动松爪回初始位姿。对落点要求可在运动前附 checks 数组，每项 {object,xyz_m:[x,y,z],tolerance_m}，object 为初始物体中心地标名或真值模式的 id，回位后本地独立核对。仅观察也可直接回答。需人工协助用 ask_user，无法完成用 stop，均附 reason。",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function decideTask(
  config,
  data,
  image,
  signal,
  trace,
  onHeaders,
) {
  validateConfig(config);
  const payload = taskObservation(config, data);
  const visual = config.perception !== "truth";
  if (visual && !image?.startsWith("data:image/jpeg;base64,"))
    throw Error("无法读取视觉画面，未发送场景信息");
  const system = guide(payload);
  if (config.mode === "http") payload.instructions = system;
  const raw = await request(
    config,
    payload,
    system,
    signal,
    trace,
    visual ? image : undefined,
    onHeaders,
  );
  signal?.throwIfAborted();
  return taskDecision(raw, payload, config.key);
}

export function taskChecks(checks, landmarks, visual) {
  if (!Array.isArray(checks) || !checks.length || checks.length > 32)
    throw Error("请提供 1～32 项位置验收条件");
  return checks.map(({ object, xyz_m, tolerance_m }) => {
    const origin = landmarks?.[object];
    if (
      typeof object !== "string" ||
      !object ||
      (visual && !vector(origin)) ||
      !vector(xyz_m) ||
      !Number.isFinite(tolerance_m) ||
      tolerance_m <= 0
    )
      throw Error("位置验收需指定物体、三维落点及正数容差");
    return { object, origin, xyz_m, tolerance_m };
  });
}
