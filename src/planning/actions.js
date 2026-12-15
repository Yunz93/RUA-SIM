import { PlanningInterruption, traceCopy } from "./transport.js";
const fields = {
  observe: [],
  move_head: ["pan_deg", "tilt_deg", "duration_s"],
  move_tcp: [
    "arm",
    "posture",
    "dock_s",
    "points",
    "allow_slowdown",
    "avoid_obstacles",
  ],
  move_dual: [
    "left_arm",
    "right_arm",
    "posture",
    "dock_s",
    "allow_slowdown",
    "avoid_obstacles",
  ],
  retry: [
    "arm",
    "posture",
    "dock_s",
    "points",
    "allow_slowdown",
    "avoid_obstacles",
  ],
  set_gripper: ["arm", "width_mm", "duration_s", "allow_slowdown"],
  wait: ["duration_s"],
  park_arm: ["arm"],
  move_base: ["destination", "arm", "posture", "dock_s"],
  set_posture: ["posture", "arm", "dock_s"],
  finish: ["answer"],
  ask_user: [],
  stop: [],
};
export function taskDecision(raw, payload, key) {
  const invalid = (why) => {
    throw new PlanningInterruption(why);
  };
  // Accept a typed envelope only if its fields cannot shadow anything
  // in the outer decision. Run all usual field and capability checks after.
  if (
    raw?.action &&
    typeof raw.action === "object" &&
    !Array.isArray(raw.action)
  ) {
    const {
      action: { type, ...args },
      ...meta
    } = raw;
    if (
      Object.hasOwn(args, "action") ||
      Object.keys(args).some((k) => Object.hasOwn(meta, k))
    )
      invalid("动作参数重复，请只返回一个扁平动作对象");
    raw = { ...meta, ...args, action: type };
  }
  // A plan-only message can update memory, never command the actuators.
  if (raw?.action === "plan" && typeof raw.plan === "string" && raw.plan.trim())
    raw = { ...raw, action: "observe" };
  const action =
    raw?.action === "move"
      ? "move_tcp"
      : raw?.action === "look"
        ? "move_head"
        : raw?.action;
  if (typeof action !== "string" || !payload.robot.actions.includes(action))
    invalid("请从 robot.actions 选择一个动作");
  if (
    raw.avoid_obstacles !== undefined &&
    (typeof raw.avoid_obstacles !== "boolean" || !payload.robot.can_bimanual)
  )
    invalid("avoid_obstacles requires G2 and a boolean");
  if (action === "move_dual") {
    if (!payload.robot.can_bimanual) invalid("Unsupported move_dual");
    for (const side of ["left_arm", "right_arm"]) {
      const path = raw[side];
      if (
        !Array.isArray(path?.points) ||
        !path.points.length ||
        !Object.keys(path).every(
          (k) => k === "points" || k === "allow_slowdown",
        ) ||
        (path.allow_slowdown !== undefined &&
          typeof path.allow_slowdown !== "boolean")
      )
        invalid("Invalid " + side + " path");
    }
  }
  if (action === "park_arm" && payload.robot.can_bimanual) {
    if (
      raw.arm !== undefined &&
      !["both", "left_arm", "right_arm"].includes(raw.arm)
    )
      invalid("Invalid park_arm selector");
  } else if (action === "park_arm" && raw.arm !== undefined) {
    // Parking always acts on the bound arm. Never interpret this as a switch.
    const { arm, ...rest } = raw;
    if (typeof arm !== "string" || arm !== payload.sensors?.arm)
      invalid("park_arm 只能收回当前手臂");
    raw = rest;
  }
  if (
    ["move_tcp", "retry"].includes(action) &&
    Array.isArray(raw.points) &&
    raw.points.length
  ) {
    const { duration_s, speed_m_s, width_mm, points, ...rest } = raw;
    const shared = {};
    if (width_mm !== undefined) {
      if (
        !Number.isFinite(width_mm) ||
        points.some((p) => p?.width_mm !== undefined)
      )
        invalid("请使用统一开度或逐点开度，不要重复指定 width_mm");
      shared.width_mm = width_mm;
    }
    if (duration_s !== undefined || speed_m_s !== undefined) {
      if (
        (duration_s !== undefined && speed_m_s !== undefined) ||
        !Number.isFinite(duration_s !== undefined ? duration_s : speed_m_s) ||
        points.some(
          (p) => p?.duration_s !== undefined || p?.speed_m_s !== undefined,
        )
      )
        invalid("请使用统一时长或逐点时长，不要重复指定");
      if (duration_s !== undefined)
        shared.duration_s = duration_s / points.length;
      else shared.speed_m_s = speed_m_s;
    }
    if (Object.keys(shared).length) {
      if (points.some((p) => !p || typeof p !== "object" || Array.isArray(p)))
        invalid("路径点必须是对象");
      raw = { ...rest, points: points.map((p) => ({ ...p, ...shared })) };
    }
  }
  const allowed = [
    "action",
    "plan",
    "criteria",
    "reason",
    "landmarks",
    "checks",
    ...fields[action],
  ];
  if (!Object.keys(raw).every((k) => allowed.includes(k)))
    invalid(action + " 包含未知字段，仅允许 " + allowed.join(", "));
  for (const k of ["answer", "reason", "plan", "criteria"])
    if (
      raw[k] !== undefined &&
      (typeof raw[k] !== "string" || raw[k].length > 1000)
    )
      invalid(k + " 应为简短文本");
  if (
    raw.allow_slowdown !== undefined &&
    typeof raw.allow_slowdown !== "boolean"
  )
    invalid("allow_slowdown 需要布尔值");
  if (action === "finish" && !(raw.answer?.trim() || raw.reason?.trim()))
    invalid("请用 answer 报告结果或完成证据");
  if (
    (["wait", "set_gripper"].includes(action) ||
      (action === "move_head" && raw.duration_s !== undefined)) &&
    !(Number.isFinite(raw.duration_s) && raw.duration_s > 0)
  )
    invalid("需要正数 duration_s");
  if (action === "set_gripper" && !Number.isFinite(raw.width_mm))
    invalid("需要数值 width_mm");
  if (action === "move_base" && !["home", "dock"].includes(raw.destination))
    invalid("底盘仅支持 home 或 dock");
  if (action === "set_posture" && !payload.robot.postures.includes(raw.posture))
    invalid("请选择可用姿态");
  if (
    ["move_tcp", "retry"].includes(action) &&
    (!Array.isArray(raw.points) || !raw.points.length)
  )
    invalid("请用 points 提交路径");
  return traceCopy({ ...raw, action }, key);
}
