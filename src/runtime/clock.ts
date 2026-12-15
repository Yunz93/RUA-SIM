// Scheduling is independent of requestAnimationFrame. A slow worker applies
// backpressure instead of accumulating a queue of obsolete setpoints.
export class SimulationClock {
  private previous = performance.now();
  private pending = false;
  private revision = 0;
  restart() {
    this.previous = performance.now();
    this.revision++;
  }
  async tick(
    now: number,
    run: (seconds: number, current: () => boolean) => Promise<void>,
  ) {
    if (this.pending) return;
    const revision = this.revision;
    const elapsed = Math.max(0, Math.min(0.15, (now - this.previous) / 1000));
    this.previous = now;
    this.pending = true;
    try {
      await run(elapsed, () => this.revision === revision);
    } finally {
      this.pending = false;
    }
  }
  start(run: (seconds: number, current: () => boolean) => Promise<void>) {
    // The timer requests batches, it never changes MuJoCo's 2 ms timestep.
    return setInterval((now = performance.now()) => this.tick(now, run), 16);
  }
}
