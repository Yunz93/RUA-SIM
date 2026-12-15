export function taskActions(robot) {
  return [
    "observe",
    ...(robot.look_limits_deg ? ["move_head"] : []),
    "move_tcp",
    ...(robot.can_bimanual ? ["move_dual"] : []),
    "set_gripper",
    "wait",
    "retry",
    ...(robot.can_switch_arm ? ["park_arm"] : []),
    ...(robot.can_dock ? ["move_base"] : []),
    ...(robot.postures.length > 1 ? ["set_posture"] : []),
    "finish",
    "ask_user",
    "stop",
  ];
}
