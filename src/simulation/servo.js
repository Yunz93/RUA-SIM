import { invalidAxis } from "../runtime/kernel.ts";
// System 0. Mechanical commands use the solver clock and are independent of tasks.
export const dt = 0.002;
export class PathError extends Error {
  constructor(message, time) {
    super(message);
    this.time = time;
  }
}

// Check the final command, including setpoints generated outside the IK solver.
export function validateSetpoint(group, cmd, time) {
  if (
    !Number.isFinite(cmd?.width) ||
    cmd.width < 0 ||
    (group && cmd.width * 0.3 > group.opening + 1e-8)
  )
    throw new PathError("夹爪指令超出行程", time);
  if (!group) {
    if (!cmd.p || ![cmd.p.x, cmd.p.y, cmd.p.z].every(Number.isFinite))
      throw new PathError("末端指令无效", time);
    return;
  }
  if (group.manual) return;
  if (group.dual) {
    if (cmd.arms?.length !== 2)
      throw new PathError("Missing dual targets", time);
    for (const [i, g] of group.dual.entries())
      validateSetpoint(g, cmd.arms[i], time);
  }
  validateJoints(group, cmd.q, time);
}
export function validateJoints(group, q, time) {
  if (q?.length !== group.active.length)
    throw new PathError("关节维度与执行组不匹配", time);
  const index = invalidAxis(group.active, q);
  if (index >= 0)
    throw new PathError("关节位置超限 · " + group.active[index].name, time);
}
