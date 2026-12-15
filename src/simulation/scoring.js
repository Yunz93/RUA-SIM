// Keep the scorekeeper separate from the estimates used for path planning.
export function exchangeScore(objects, pair, ids) {
  const free = objects.filter((o) => o.kind !== "tray");
  const matches = pair.map(({ center }, i) => {
    if (ids) return free.find((o) => o.id === ids[i]);
    const distance = (o) =>
      Math.hypot(o.x * 0.3 - center[0], -o.z * 0.3 - center[1]);
    return free.slice().sort((a, b) => distance(a) - distance(b))[0];
  });
  if (!matches.every(Boolean) || matches[0] === matches[1])
    throw Error("需要两个不同的可移动物体");
  const goals = matches.map((o, i) => [
    matches[1 - i].x * 0.3,
    -matches[1 - i].z * 0.3,
    o.h * 0.15,
  ]);
  const lifted = new Set();
  return {
    matches,
    goals,
    lifted,
    passed(sim) {
      return matches.every((o, i) => lifted.has(i) && sim.settled(o, goals[i]));
    },
  };
}

// Bind only for local auditing, never for path generation or model feedback.
// Preserve identity across motion using the original scene, not the final pose.
export function evaluateChecks(checks, initial, current, visual) {
  const matched = new Set();
  return checks.map(({ object, origin, xyz_m, tolerance_m }) => {
    const distance = (x, y) => Math.hypot(...x.map((n, i) => n - y[i]));
    const source = visual
      ? initial
          .slice()
          .sort(
            (a, b) => distance(a.xyz_m, origin) - distance(b.xyz_m, origin),
          )[0]
      : initial.find((o) => o.id === object);
    if (
      !source ||
      matched.has(source.id) ||
      (visual &&
        distance(source.xyz_m, origin) > Math.max(...source.size_m) / 2)
    )
      return { object, passed: false, reason: "无法唯一匹配初始物体" };
    matched.add(source.id);
    const final = current.find((o) => o.id === source.id);
    const error_m = final ? distance(final.xyz_m, xyz_m) : Infinity;
    return {
      object,
      xyz_m,
      tolerance_m,
      error_m,
      passed: error_m <= tolerance_m,
    };
  });
}

export function settledAt(body, goal) {
  return (
    !!body &&
    Math.hypot(body.x - goal[0], -body.z - goal[1]) <= 0.012 &&
    Math.abs(body.y - goal[2]) < 0.004 &&
    body.speed < 0.01 &&
    body.angularSpeed < 0.15
  );
}

// Offline benchmarks have target identities, phase windows and placement rules.
// The solver reports physical measurements only.
export function placementMonitor(target, destination, continuous) {
  let landing, watch;
  let state;
  const reset = () => {
    state = {
      peak: 0,
      stable: 0,
      contacts: 0,
      grasped: false,
      held: false,
      settledFor: 0,
      height: 0,
      speed: 0,
      angularSpeed: 0,
    };
  };
  reset();
  const still = (b) => b.speed < 0.01 && b.angularSpeed < 0.15;
  const settled = settledAt;
  return {
    settled,
    reset,
    read: () => state,
    select(object, goal) {
      target = object;
      landing = goal;
      reset();
    },
    watch(checks) {
      watch = checks;
      state.settledFor = 0;
    },
    disturb() {
      state.stable = 0;
    },
    sample(time, dt, body, pads) {
      if (watch)
        state.settledFor =
          !pads && watch.every(([item, goal]) => settled(body(item), goal))
            ? state.settledFor + dt
            : 0;
      if (landing && pads === 2) state.held = true;
      const b = body(target);
      if (!b) return;
      state.contacts = b.contacts;
      if (b.contacts === 2 && (continuous || (time >= 4 && time <= 7.3)))
        state.grasped = true;
      state.height = b.y - target.h * 0.15;
      state.peak = Math.max(state.peak, state.height);
      state.speed = b.speed;
      state.angularSpeed = b.angularSpeed;
      const placed = landing
        ? settled(b, landing)
        : destination &&
          (continuous || time > 7.85) &&
          Math.abs(b.x / 0.3 - destination.x) <
            (destination.w - target.w) / 2 - 0.05 &&
          Math.abs(b.z / 0.3 - destination.z) <
            (destination.d - target.d) / 2 - 0.05 &&
          Math.abs(state.height / 0.3 - 0.059) < 0.006 &&
          still(b);
      state.stable = !b.contacts && placed ? state.stable + dt : 0;
    },
  };
}
