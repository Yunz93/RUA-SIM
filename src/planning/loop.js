import { PlanningInterruption } from "./planner.js";
// Decisions happen at simulation boundaries. A suspended request never owns
// the next transition, even if its transport ignores AbortSignal.
export const maxRounds = 24;
export const labels = {
  goal: "解析指令",
  look: "转头观察",
  focus: "视觉定位",
  move: "执行自定义路径",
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

export function actionsFor(stage, feedback) {
  switch (stage) {
    case "dock":
      return ["approach", "stop"];
    case "moved":
      return ["replan", "stop"];
    case "aligned":
      return ["grip", "grip_firm", "stop"];
    case "closed":
      return feedback.contacts === 2
        ? ["carry", "carry_low", "carry_firm", "stop"]
        : ["carry_firm", "stop"];
    case "transfer":
      return ["release", "stop"];
    case "failed":
      return ["retry", "stop"];
    default:
      throw Error("未知闭环阶段");
  }
}

export function liveObservation(objects) {
  return objects.map((o) => ({
    id: o.id,
    name: o.name,
    role: o.kind === "tray" ? "destination" : "target",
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
