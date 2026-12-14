import { PlanningInterruption, traceCopy } from "./transport.js";
const fields = {
  observe: [],
  move_head: ["pan_deg", "tilt_deg"],
  move_tcp: ["arm", "posture", "dock_s", "points", "allow_slowdown"],
  retry: ["arm", "posture", "dock_s", "points", "allow_slowdown"],
  set_gripper: ["arm", "width_mm", "duration_s", "allow_slowdown"],
  wait: ["duration_s"],
  park_arm: [],
  move_base: ["destination", "arm", "posture", "dock_s"],
  set_posture: ["posture", "arm", "dock_s"],
  finish: ["answer"],
  ask_user: [],
  stop: [],
};
export function taskDecision(raw, payload, key) {
  const action =
    { move: "move_tcp", look: "move_head" }[raw?.action] ?? raw?.action;
  const invalid = (why) => {
    throw new PlanningInterruption(why);
  };
  if (!payload.robot.actions.includes(action))
    invalid("请从 robot.actions 选择一个动作");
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
    invalid("动作包含未知字段，请按协议重发");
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
    ["wait", "set_gripper"].includes(action) &&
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
