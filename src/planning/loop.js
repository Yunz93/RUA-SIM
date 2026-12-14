import { PlanningInterruption } from "./transport.js";
// Decisions happen at simulation boundaries. A suspended request never owns
// the next transition, even if its transport ignores AbortSignal.
export const maxRounds = 24;
export const labels = {
  goal: "解析指令",
  move_head: "转头观察",
  move_tcp: "移动末端",
  set_gripper: "调整夹爪",
  wait: "保持姿态",
  move_base: "移动底盘",
  set_posture: "调整姿态",
  park_arm: "收回手臂",
  pair: "定位交换物体",
  transfer: "交换搬运",
  observe: "重新观察",
  finish: "确认完成",
  ask_user: "等待调整",
  approach: "接近目标",
  replan: "重新定位",
  grip: "标准抓取",
  grip_firm: "加强夹持",
  carry: "抬升搬运",
  carry_low: "降低搬运弧高",
  carry_firm: "收紧后搬运",
  release: "释放并返回",
  retry: "从当前位置重试",
  stop: "终止",
};

export { actionsFor } from "./tasks/offline.js";

export function liveObservation(objects, neutral = false) {
  return objects.map((o) => ({
    id: o.id,
    name: o.name,
    ...(neutral
      ? {
          kind: o.kind,
          support_z_m: o.support_z_m,
          wall_thickness_m: o.wall_thickness_m,
          mass_kg: o.kind === "tray" ? undefined : (o.mass ?? 0.12),
        }
      : { role: o.kind === "tray" ? "destination" : "target" }),
    xyz_m: [o.x * 0.3, -o.z * 0.3, (o.y + o.h / 2) * 0.3].map(
      (n) => +n.toFixed(5),
    ),
    size_m: [o.w, o.d, o.h].map((n) => +(n * 0.3).toFixed(5)),
  }));
}

export class ControlLoop {
  round = 0;
  attempt = 1;
  history = [];
  stage = "goal";
  paused = false;
  controller = null;
  until = 0;
  firmAt = null;

  constructor(instruction, decide, apply, fail, notify = () => {}) {
    this.notify = notify;
    this.instruction = instruction;
    this.decide = decide;
    this.apply = apply;
    this.fail = fail;
  }

  cancel() {
    this.controller?.abort();
    this.controller = null;
  }

  async observe(stage, retry = false) {
    this.notice = "";
    this.cancel();
    this.stage = stage;
    if (this.paused) return;
    if (this.round >= maxRounds) return this.fail("已达到闭环决策上限");
    const controller = (this.controller = new AbortController());
    this.round++;
    try {
      const result = await this.decide(
        stage,
        controller.signal,
        retry ? this.lastFailure : undefined,
      );
      if (controller.signal.aborted) return;
      this.controller = null;
      this.stage = null;
      this.history.push({ round: this.round, stage, action: result.action });
      this.apply(result);
    } catch (e) {
      if (controller.signal.aborted) return;
      if (
        !(e instanceof PlanningInterruption) ||
        !this.stage ||
        this.round >= maxRounds
      )
        return this.fail(e.message);
      this.lastFailure = e.message;
      // A null delay requests manual retry (e.g. a long vision timeout).
      this.paused = retry || e.delay === null || e.delay > 5000;
      this.notice =
        e.message + (this.paused ? "，已暂停，可点击继续重试" : "，即将重试");
      this.notify(this.notice);
      if (this.paused) return;
      const timer = setTimeout(() => {
        if (!controller.signal.aborted) this.observe(stage, true);
      }, e.delay);
      controller.signal.addEventListener("abort", () => clearTimeout(timer), {
        once: true,
      });
    }
  }
}
