import { offline } from "./tasks/offline.js";
export { decideTask } from "./task.js";
import { providerFor, validateConfig } from "./providers/index.js";
import { request, plannerTimeoutMs } from "./transport.js";
import { prompt } from "./tasks/pick-place.js";
export {
  endpoint,
  plannerEndpoint,
  modes,
  validateConfig,
} from "./providers/index.js";
export { visionOptions } from "./providers/deepseek.js";
export {
  PlanningInterruption,
  plannerTimeoutMs,
  testConnection,
} from "./transport.js";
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
export async function requestGoal(c, instruction, items, signal, onMessage) {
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
  const candidate =
    c.mode === "local"
      ? offline(instruction, items)
      : await request(c, payload, prompt, signal, onMessage);
  ensure(
    !signal?.aborted && performance.now() - start <= plannerTimeoutMs(false),
    "请求已取消或过期",
  );
  const goal = validateGoal(candidate, items);
  return {
    version: "1.0",
    type: "goal",
    observation_id: id,
    planner: c.mode,
    model: c.mode !== "local" && !providerFor(c).raw ? c.model : undefined,
    instruction,
    latency_ms: Math.round(performance.now() - start),
    goal,
  };
}

// The standalone pick preview and offline demo retain their original goal contract.
export function offlineAction(observation) {
  const { feedback, attempt, allowed_actions } = observation;
  return (
    allowed_actions.find(
      (a) => (feedback.friction < 0.2 || attempt > 1) && a.endsWith("_firm"),
    ) ?? allowed_actions[0]
  );
}
