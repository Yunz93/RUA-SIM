// Control integration time only. Rendering, HTTP and request deadlines stay live.
export function manualClock() {
  const original = window.setInterval.bind(window);
  window.setInterval = (fn, delay, ...args) => {
    if (delay === 16 && !window.advanceFrame) {
      window.advanceFrame = fn;
      return 0;
    }
    return original(fn, delay, ...args);
  };
}
