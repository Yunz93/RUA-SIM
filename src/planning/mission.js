// System 2 retains task semantics. Only physical intent fields and explicitly
// observed coordinates cross into the executor. Local scores never enter memory.
import { decideTask, taskChecks, resolveLandmarks } from "./task.js";

export class Mission {
  constructor(instruction, visual) {
    this.instruction = instruction;
    this.visual = visual;
  }
  observe(config, turn, feedback, frame, signal, trace, onHeaders) {
    const data = {
      ...turn,
      ...feedback,
      instruction: this.instruction,
      plan: this.plan,
      criteria: this.criteria,
      checks: this.checks,
      landmarks: this.landmarks,
      calibration: frame?.calibration,
      assistance: frame?.assistance,
    };
    return decideTask(config, data, frame?.image, signal, trace, onHeaders);
  }
  // Validate the whole update before changing any cross-round state.
  accept(decision, frame) {
    const { plan, criteria, checks, landmarks, reason, answer, ...intent } =
      decision;
    const refs =
      landmarks === undefined
        ? this.landmarks
        : resolveLandmarks(frame, landmarks, this.landmarks);
    const tests =
      checks === undefined
        ? this.checks
        : taskChecks(checks, refs, this.visual);
    this.plan = plan ?? this.plan;
    this.criteria = criteria ?? this.criteria;
    this.landmarks = refs;
    this.checks = tests;
    if (intent.action === "finish") {
      this.answer = answer?.trim() || reason.trim();
      return { action: "return_home" };
    }
    return intent;
  }
  invalidateLandmarks() {
    this.landmarks = {};
  }
  references(items) {
    if (this.visual) return this.landmarks ?? {};
    return {
      ...this.landmarks,
      ...Object.fromEntries(items.map((o) => [o.id, o.xyz_m])),
    };
  }
}
