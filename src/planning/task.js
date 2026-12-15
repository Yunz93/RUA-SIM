import { taskActions } from "../robots/capabilities.js";
import { taskDecision } from "./actions.js";
import { request } from "./transport.js";
import { validateConfig, supportsQuickVision } from "./providers/index.js";
import { vector } from "./tasks/locate.js";
export { resolveLandmarks } from "./tasks/locate.js";
import { maxRounds } from "./loop.js";
import { robotObservation } from "./visual-observation.js";
import { locale } from "../ui/i18n/index.js";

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
      initial_xyz_m: data.initial_xyz_m,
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
  if (locale === "en") {
    return [
      'You control a simulated robot. Follow the original instruction, define completion criteria, plan, and execute autonomously. Return exactly one flat JSON object per round (e.g. {"action":"observe"}) where action is a string in robot.actions—no nesting or prose. Optionally include plan and criteria strings; do not output chain-of-thought. After each motion you receive a fresh observation; verify outcomes from feedback instead of assuming commands succeeded. Units are meters, Z-up, table surface z=0. Each round includes the latest observation; observe does not advance time. recent_motion records completed segments and actual duration_ms. Use an explicit wait for requested hold times (motion and inference time do not count). Do not repeat satisfied steps.',
      perception === "truth"
        ? "objects lists current centers and outer size_m; object ids work directly as ref. support_z_m is the tray inner floor height and wall_thickness_m is the rim thickness. Check full object footprints (center ± half size) for support and obstacles before moving. If an exact target conflicts with an obstacle, explain and use ask_user rather than silently altering the goal. Full scene data is provided; moving the head adds no new information."
        : "Perceive objects from the camera image, calibration, and sensor feedback. Any action may attach a landmarks array of {name,px:[u,v],surface_m,offset_m} (pixel origin top-left, surface_m estimated world Z, optional 3D offset_m)." +
          (perception === "assisted"
            ? " You may omit surface_m to sample depth directly."
            : "") +
          ' Optional measure:"cube" measures a tabletop cube center from px without surface_m. You may also store {name,xyz_m:[x,y,z]}. Landmarks are usable immediately in the same round, overwrite on duplicate name, and stay fixed in world coordinates.',
      perception === "truth" &&
        "You may store fixed reference points via landmarks:[{name,xyz_m:[x,y,z]}]. Object ids always refer to current centers; initial_xyz_m gives starting centers for relative offsets.",
      has("move_head") &&
        "move_head takes absolute pan_deg and tilt_deg within robot.look_limits_deg (positive tilt looks down); duration is computed automatically.",
      "Waypoints accept yaw_deg about world Z or rpy_deg:[roll,pitch,yaw] in degrees (ZYX, full arms only), never both. Use robot.orientation_control. Omission holds orientation. Read tcp_rpy_deg.",
      "move_tcp or retry takes arm and points. Each point specifies xyz_m:[x,y,z] or ref (home, current, previous, or a landmark), optional offset_m, arc_m, width_mm, and either duration_s or speed_m_s (or one top-level duration_s/speed_m_s). Positions refer to the gripper center. Merge consecutive waypoints (including gripper open/close) into one points array until new feedback is needed. width_mm persists as the command; gap_mm is the measured pad gap. Verify contacts==2 while carrying. If tcp_xyz_m stays above commanded_xyz_m while pressing down, you may have hit a surface. Stationary points require duration_s. both_pads_ms in recent_motion is cumulative dual-pad contact time (10 ms sampling). Unless strict timing is needed, set allow_slowdown:true at top level so segments exceeding speed limits can be automatically retimed (see last_path.timings). On rejection, inspect rejection.detail and revise. set_gripper takes width_mm and duration_s. wait holds the current command for duration_s of simulation time.",
      robot.arms.length > 1 &&
        !has("park_arm") &&
        "After choosing an arm on the first move, keep using the same arm for this run.",
      robot.shared_ik &&
        "robot.shared_ik lists xy_m and z_m samples reachable by both arms in standard posture (kinematic reachability only, not free-space guarantee). Use a clear intermediate spot for cross-arm handovers and watch remaining_requests.",
      has("move_dual") &&
        "Use move_dual with left_arm:{points:[...]} and right_arm:{points:[...]} to move simultaneously. The shorter path holds. Single-arm commands hold the other arm. Check sensors.arms. park_arm accepts arm left_arm/right_arm/both, default active. For move_tcp/retry/move_dual set avoid_obstacles:true to allow local detours.",
      has("move_base") &&
        "move_base accepts destination:'dock' or 'home' (returning home opens the gripper and parks the arm first). The first arm motion docks automatically. Optional dock_s." +
          (has("set_posture")
            ? " While base=home, use set_posture or specify posture on the first arm motion."
            : ""),
      "An unreachable path has not moved the arm. In rejection.detail, compare the failed sample with the requested endpoint. Use a different approach or lower an excessive arc without changing an exact requested object destination. Do not resubmit the rejected path unchanged.",
      "finish must include answer or reason reporting observed results or completion evidence, then automatically releases and returns home. Attach checks:[{object,xyz_m:[x,y,z],tolerance_m}] before moving when target placements should be verified locally after returning home. Observation-only tasks may finish directly. Use ask_user if human adjustment is required, or stop if impossible (with reason).",
    ]
      .filter(Boolean)
      .join("\n");
  }
  return [
    '你控制仿真机器人。按原始 instruction 自主定义完成标准、拆解和执行任务。每轮只返回一个扁平 JSON，如 {"action":"observe"}，action 是 robot.actions 中的字符串，勿嵌套。可附 plan、criteria 字符串记录后续步骤和可观测验收条件，勿输出思维过程。动作执行后会收到新观测。根据实际反馈决定继续、调整或重试，不能把已发命令当成已完成。坐标为米，Z 向上，桌面 z=0。每轮已提供最新观测，observe 不推进时间。recent_motion 记录已执行的动作及实测结果，duration_ms 是该段实际时长。明确要求的静止时长使用完整 wait，移动和推理时间不能计入。已满足的步骤不要重复。',
    perception === "truth"
      ? "objects 给出最新中心与尺寸，id 可直接作为 ref。size_m 是外尺寸，support_z_m 是内底高度，wall_thickness_m 是四周侧壁厚度。移动前用目标中心±半尺寸检查整个物体的占地、支撑和障碍，勿仅检查中心。若精确目标与障碍相交且无法满足指令，说明冲突并 ask_user，勿擅改落点或反复尝试。已提供完整场景，转头不增加信息。"
      : "根据当前相机图像、标定和传感器自主识别。任一动作可附 landmarks 数组，元素为 {name,px:[u,v],surface_m,offset_m}，像素原点左上，surface_m 为像素所在表面估计的世界高度，offset_m 为可选三维偏移。" +
        (perception === "assisted" ? "可省略 surface_m 直接采样深度。" : "") +
        '可选 measure:"cube" 测量桌面正方体中心，此时 px 指向物体且无需 surface_m。也可用 {name,xyz_m:[x,y,z]}。同轮即可按名称引用，后续同名覆盖，坐标不会跟随物体更新。',
    perception === "truth" &&
      "可附 landmarks:[{name,xyz_m:[x,y,z]}] 保存任意固定参考点。物体 id 始终指向最新中心。initial_xyz_m 是初始中心，按原位计算相对位移，勿重复累加。",
    has("move_head") &&
      "move_head 用 robot.look_limits_deg 范围内的绝对 pan_deg、tilt_deg，正倾角向下，时长自动计算。",
    "按 orientation_control 选择姿态。路径点可选 yaw_deg（世界 Z 偏航）或 rpy_deg:[滚转,俯仰,偏航]（度，ZYX，仅 full），二选一，省略保持。实测 tcp_rpy_deg。",
    "move_tcp 或 retry 指定 arm 和 points 数组。每个点用 xyz_m:[x,y,z] 或 ref，附可选 offset_m:[dx,dy,dz]、arc_m、width_mm，逐点指定 duration_s 或 speed_m_s 二选一。也可只在动作顶层给统一均速或均分的总时长。ref 可用 home、current、previous(默认上一点)、自定义地标。位置指夹爪中心。将连续运动合并到一个 points，开闭夹爪也可作为独立路径点，直到需要新反馈再分轮。width_mm 是开度指令并持续生效，gap_mm 是实测指垫最小间距，可能小于指令值。闭合前确认夹持位置与物体高度重合。contacts 为接触指垫数，搬运中注意核实双指接触。若已下压但 tcp_xyz_m 高于 commanded_xyz_m，可能已接触支撑面，避免反复下压。静止点须用时长。recent_motion 中 both_pads_ms 是该段双指同时接触的累计采样时长，接触传感器采样间隔 10 毫秒。对时长无硬性要求时，建议在 move_tcp、retry、set_gripper 顶层设 allow_slowdown:true，允许本地仅对超速段延长时间，实际调整见 last_path.timings。否则严格按指定时长校验。拒绝后参考 rejection.detail 修改路径。set_gripper 指定 width_mm、duration_s。wait 指定 duration_s，按仿真时间保持当前命令。",
    robot.arms.length > 1 &&
      !has("park_arm") &&
      "首段选定手臂后，本轮运行保持同一手臂。",
    robot.shared_ik &&
      "robot.shared_ik 为标准姿态下各臂都能逆解的采样点，可组合任一 xy_m 和 z_m。仅表示运动学可达，非空位保证。跨臂搬运可自行选择双方可达的空位中转。注意物体间距，保存需要记住的原位。多步骤任务可用 plan 记下分工、落点与进度，注意剩余轮数。",
    has("move_dual") &&
      "move_dual 传 left_arm:{points:[...]} 和 right_arm:{points:[...]} 同时运动，短路径末端保持。单臂动作时另一臂保持夹持和位姿。分别读 sensors.arms。park_arm 的 arm 可选 left_arm/right_arm/both，默认当前臂。move_tcp/retry/move_dual 可用 avoid_obstacles:true 允许局部绕行。",
    has("move_base") &&
      "底盘只支持 move_base 指定 destination 为 dock 或 home，退回前会先松爪收臂。首次操作臂自动停靠。可指定 dock_s。" +
        (has("set_posture")
          ? "底盘在 home 时可用 set_posture 指定 posture 并停靠，或在首次操作臂时指定 posture。"
          : ""),
    "路径不可达时手臂尚未移动。对照 rejection.detail 的失败采样点和请求终点。可以修改接近路径或降低过高弧线，保留指令要求的物体落点。不要原样重复被拒绝的路径。",
    "finish 必须附 answer 或 reason 报告观测结果或完成证据，随后自动松爪回初始位姿。按指令检查实际位置、时长和接触记录。对落点要求可在运动前附 checks 数组，每项 {object,xyz_m:[x,y,z],tolerance_m}，object 为初始物体中心地标名或真值模式的 id，回位后本地独立核对。仅观察也可直接回答。需人工协助用 ask_user，无法完成用 stop，均附 reason。",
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
