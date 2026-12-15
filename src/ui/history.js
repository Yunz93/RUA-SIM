const RUNS_KEY = "el-physics-runs";

export function loadRunHistory() {
  try {
    const saved = JSON.parse(localStorage.getItem(RUNS_KEY) || "[]");
    if (Array.isArray(saved))
      return saved
        .filter(
          (h) =>
            h &&
            [h.robot, h.task, h.at, h.result].every(
              (v) => typeof v === "string" && !/[<>]/.test(v),
            ) &&
            [h.corrections, h.peak, h.friction].every(Number.isFinite),
        )
        .slice(0, 100);
  } catch {}
  return [];
}

export function saveRunHistory(list) {
  try {
    localStorage.setItem(RUNS_KEY, JSON.stringify(list.slice(0, 100)));
  } catch {}
}

export function clearRunHistory() {
  try {
    localStorage.removeItem(RUNS_KEY);
  } catch {}
}

export class UndoStack {
  #past = [];
  #future = [];
  #limit;

  constructor(limit = 40) {
    this.#limit = limit;
  }

  push(snapshot) {
    const serialized = JSON.stringify(snapshot);
    if (this.#past.at(-1) === serialized) return;
    this.#past.push(serialized);
    if (this.#past.length > this.#limit) this.#past.shift();
    this.#future = [];
  }

  undo(current) {
    if (!this.#past.length) return null;
    this.#future.push(JSON.stringify(current));
    return JSON.parse(this.#past.pop());
  }

  redo(current) {
    if (!this.#future.length) return null;
    this.#past.push(JSON.stringify(current));
    return JSON.parse(this.#future.pop());
  }

  clear() {
    this.#past = [];
    this.#future = [];
  }

  get canUndo() {
    return this.#past.length > 0;
  }

  get canRedo() {
    return this.#future.length > 0;
  }
}
