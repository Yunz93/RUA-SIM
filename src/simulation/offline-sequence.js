import { settledAt } from "./scoring.js";

const atHeight = ([x, y], z) => [x, y, z];
const point = (xyz_m, duration_s) => ({ xyz_m, duration_s });
const near = (a, b, tolerance) =>
  Math.hypot(...a.map((v, i) => v - b[i])) <= tolerance;

function landing(tray, object, scene, shared) {
  const [x, y] = tray.xyz_m;
  const margin = (tray.wall_thickness_m ?? 0.0162) + 0.004;
  const half = tray.size_m
    .slice(0, 2)
    .map((size, i) => (size - object.size_m[i]) / 2 - margin);
  if (half.some((v) => v < 0)) throw Error("物体放不进指定托盘");
  const center = [x, y];
  const side = Math.sign(object.xyz_m[0] - x) || 1;
  const offset = Math.min(
    half[0],
    Math.max(0.065, object.size_m[0] / 2 + 0.02),
  );
  const sides = [
    [x + side * offset, y],
    [x - side * offset, y],
    [x + side * half[0], y],
    [x - side * half[0], y],
    [x, y + half[1]],
    [x, y - half[1]],
  ];
  const choices = shared ? [...sides, center] : [center, ...sides];
  const match = choices.find((p) =>
    scene.every(
      (o) =>
        o.kind === "tray" ||
        o.id === object.id ||
        p.some(
          (v, i) =>
            Math.abs(v - o.xyz_m[i]) >=
            (object.size_m[i] + o.size_m[i]) / 2 + 0.008,
        ),
    ),
  );
  if (!match) throw Error("托盘内没有足够的空位");
  return [...match, (tray.support_z_m ?? 0.0177) + object.size_m[2] / 2];
}

export function* executeSequence(steps, runner, scene, report) {
  const checks = new Map();
  for (const [index, step] of steps.entries()) {
    const i = index + 1;
    const { skill, target, destination } = step;
    const items = scene();
    const object = items.find((o) => o.id === target);
    const { xyz_m: start, size_m: size } = object;
    const arm =
      runner.groups.length === 1
        ? runner.group
        : runner.groups[start[0] < 0 ? 1 : 0];
    const opening = arm.opening * 1000;
    const width = size[0] * 1000;
    const sensors = () => {
      const reading = runner.feedback().sensors;
      return reading.arms?.[arm.id] ?? reading;
    };
    const measured = () => scene().find((o) => o.id === target).xyz_m;
    const move = (points) => ({
      action: "move_tcp",
      arm: arm.id,
      points,
      allow_slowdown: true,
    });
    const require = (ok, message) => {
      if (!ok) throw Error(`离线步骤 ${i} · ${message}`);
    };
    require(opening >= width + 6, "物体超出夹爪开度");
    let goal = start;
    if (destination) {
      try {
        goal = landing(
          items.find((o) => o.id === destination),
          object,
          items,
          steps.some((s, j) => j !== index && s.destination === destination),
        );
      } catch (error) {
        require(false, error.message);
      }
    }
    const hover = skill === "hover";
    const top = hover
      ? start[2] + step.height_m
      : Math.max(0.146, start[2] + 0.085, goal[2] + 0.085);
    const lifted = atHeight(start, top);
    const liftLabel = { step: i, skill, object: target, goal };
    report("offline_step_start", liftLabel);
    yield move([
      {
        ...point(atHeight(start, Math.max(0.12, top)), 3.8),
        width_mm: opening,
      },
      point(start, 1.5),
      { width_mm: Math.max(0, width - 4), duration_s: 0.85 },
      point(lifted, 1.6),
    ]);
    require(sensors().contacts === 2 &&
      near(measured(), lifted, 0.015), "未能稳定抬起指定物体");
    if (hover) {
      yield { action: "wait", arm: arm.id, duration_s: step.duration_s };
      const hold = runner.recent.at(-1);
      require(hold.both_pads_ms >= Math.round(step.duration_s * 1000) - 4 &&
        near(measured(), lifted, 0.015), "悬停期间未保持夹持或高度");
      report("offline_hold", {
        step: i,
        object: target,
        height_m: top,
        held_ms: hold.both_pads_ms,
      });
    }
    const above = atHeight(goal, top);
    yield move([
      ...(!hover ? [point(above, 3)] : []),
      point(goal, 1.5),
      { width_mm: opening, duration_s: 0.85 },
      point(above, 1.4),
    ]);
    require(sensors().contacts === 0 &&
      settledAt(runner.objectState(target), goal), "物体未在指定位置稳定落放");
    checks.set(target, { object: target, xyz_m: goal, tolerance_m: 0.012 });
    if (runner.capabilities.can_switch_arm)
      yield { action: "park_arm", arm: arm.id };
    report("offline_step_end", liftLabel);
  }
  yield {
    action: "finish",
    answer: "离线序列验收通过",
    checks: [...checks.values()],
  };
}
