import { PlanningInterruption } from "./transport.js";
// Decisions happen at simulation boundaries. A suspended request never owns
// the next transition, even if its transport ignores AbortSignal.
export const maxRounds = 24;
type Decision = { action: string };
type Decide<D> = (
  stage: string,
  signal: AbortSignal,
  previousFailure?: string,
) => Promise<D>;
type Report = (reason: string) => void;

export class ControlLoop<D extends Decision = Decision> {
  readonly instruction: string;
  private readonly notify: Report;
  private readonly decide: Decide<D>;
  private readonly apply: (result: D) => void;
  private readonly fail: Report;
  private controller: AbortController | null = null;
  private lastFailure?: string;
  remote = false;
  dragging = false;
  lift?: number;
  notice = "";

  round = 0;
  attempt = 1;
  history: { round: number; stage: string; action: string }[] = [];
  stage: string | null = "goal";
  paused = false;
  until = 0;
  firmAt: number | null = null;

  constructor(
    instruction: string,
    decide: Decide<D>,
    apply: (result: D) => void,
    fail: Report,
    notify: Report = () => {},
  ) {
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

  async observe(stage: string, retry = false): Promise<void> {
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
        return this.fail(e instanceof Error ? e.message : String(e));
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
