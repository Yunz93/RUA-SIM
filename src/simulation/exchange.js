import { compileMotion, returnPath, xyz } from "./motion.js";
import { PathError } from "./servo.js";

// Slots are surfaces in world metres. A and B never move with their occupants.
export function exchangeState(pair, tray) {
  const [a, b] = pair;
  const gap = Math.max(...pair.map((p) => p.depth)) + 0.014;
  const x = (a.center[0] + b.center[0]) / 2;
  const y = (a.center[1] + b.center[1]) / 2;
  // A small tray localization error should not put the handoff out of
  // reach of one arm. Prefer the midpoint only near the observed centre.
  const margin = Math.min(a.width, b.width) / 2;
  const column = Math.abs(tray[0] - x) < margin ? x : tray[0];
  // Align the relay with the observed work row when it crosses the tray.
  const row = Math.abs(tray[1] - y) < gap / 2 ? y : tray[1];
  const slots = {
    A: [...a.center.slice(0, 2), a.center[2] - a.height / 2],
    B: [...b.center.slice(0, 2), b.center[2] - b.height / 2],
    P: [column, row - gap * 0.8, tray[2]],
    Q: [column, row + gap * 0.2, tray[2]],
  };
  return { pair, slots, at: ["A", "B"], moves: [], failed: new Set() };
}
export const exchanged = (s) => s.at[0] === "B" && s.at[1] === "A";
const center = (state, index, slot) => {
  const [x, y, z] = state.slots[slot];
  return [x, y, z + state.pair[index].height / 2];
};
const lift = (p, z) => [p[0], p[1], z];
function compileTimed(groups, arm, points, time, docked) {
  return compileMotion(
    groups,
    { arm, points, allow_slowdown: true },
    { time, docked },
  );
}
function reaches(group, p, z) {
  // Use the same seeded IK continuation as execution. A single IK
  // solve at the endpoint can reject a valid redundant elbow configuration.
  const above = lift(p, z);
  try {
    compileTimed(
      [group],
      group.id,
      [
        { xyz_m: above, duration_s: 4 },
        { xyz_m: p, duration_s: 2 },
      ],
      0,
      true,
    );
    return true;
  } catch (e) {
    if (!(e instanceof PathError)) throw e;
    return false;
  }
}
function height(state) {
  return (
    Math.max(...Object.values(state.slots).map((p) => p[2])) +
    Math.max(...state.pair.map((p) => p.height)) * 1.7
  );
}
const link = (i, from, to, arm) => [i, from, to, arm].join(":");
export function rememberRejection(state, move) {
  // Only prune an unmodified edge from automatic suggestions. Explicit
  // overrides, including another route through the same slots, remain valid.
  if (
    ["source_xyz_m", "via_m", "lift_z_m", "speed_m_s", "width_mm"].some(
      (k) => move[k] != null,
    )
  )
    return;
  const { from, to, arm } = move;
  const i = state.at.indexOf(from);
  if (i >= 0 && Object.hasOwn(state.slots, to) && !state.at.includes(to))
    state.failed.add(link(i, from, to, arm));
}
// Breadth-first search over the two labelled objects and the currently empty
// surfaces. No script of arm changes: single-arm swaps can use just one buffer.
export function routes(state, groups) {
  if (exchanged(state)) return [];
  const links = (state.links ??= new Map());
  function possible(i, from, to, g) {
    if (state.failed.has(link(i, from, to, g.id))) return false;
    const can = (key) => {
      const id = [g.id, state.pair[i].height, key].join(":");
      if (!links.has(id))
        links.set(id, reaches(g, center(state, i, key), height(state)));
      return links.get(id);
    };
    return state.pair[i].width <= g.opening && can(from) && can(to);
  }
  function choices(at) {
    const moves = [];
    for (const [i, from] of at.entries()) {
      for (const to of Object.keys(state.slots)) {
        if (at.includes(to)) continue;
        for (const g of groups) {
          if (!possible(i, from, to, g)) continue;
          const next = at.slice();
          next[i] = to;
          moves.push({ from, to, arm: g.id, next });
        }
      }
    }
    return moves;
  }
  function distance(at) {
    const queue = [[at, 0]],
      seen = new Set([at.join("")]);
    for (const [slots, cost] of queue) {
      if (exchanged({ at: slots })) return cost;
      for (const { next } of choices(slots)) {
        const id = next.join("");
        if (!seen.has(id)) {
          seen.add(id);
          queue.push([next, cost + 1]);
        }
      }
    }
    return Infinity;
  }
  return choices(state.at)
    .map(({ next, ...move }) => ({ ...move, remaining: distance(next) }))
    .filter((m) => Number.isFinite(m.remaining))
    .sort((a, b) => a.remaining - b.remaining);
}

export function compileTransfer(state, groups, move, time, docked) {
  const { from, to, arm } = move;
  const i = state.at.indexOf(from),
    group = groups.find((g) => g.id === arm);
  if (
    i < 0 ||
    !Object.hasOwn(state.slots, to) ||
    state.at.includes(to) ||
    !group
  )
    throw new PathError("请选择有物体的起点、空闲落点及可用手臂", time);
  const source = move.source_xyz_m ?? center(state, i, from),
    goal = center(state, i, to);
  if (
    !Array.isArray(source) ||
    source.length !== 3 ||
    !source.every(Number.isFinite)
  )
    throw new PathError("请提供有效的抓取中心坐标（米）", time);
  const speed = move.speed_m_s ?? 0.085;
  const gap = move.width_mm ?? Math.round(state.pair[i].width * 1000 - 4);
  const top = move.lift_z_m ?? height(state);
  if (
    !Number.isFinite(speed) ||
    speed <= 0 ||
    !Number.isFinite(top) ||
    !Number.isFinite(gap)
  )
    throw new PathError("请检查速度、抬升高度和夹爪开度", time);
  const waypoints = move.via_m ?? [];
  if (
    !Array.isArray(waypoints) ||
    waypoints.length > 5 ||
    waypoints.some(
      (p) => !Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite),
    )
  )
    throw new PathError("请提供至多 5 个三维中间点", time);
  let last = xyz(group.home);
  const travel = (p, v = speed) => {
    const distance = Math.hypot(...p.map((x, k) => x - last[k]));
    last = p;
    return { xyz_m: p, duration_s: Math.max(0.25, distance / v) };
  };
  const grip = (width_mm) => ({
    width_mm,
    duration_s: Math.max(
      0.65,
      (1.55 * Math.abs(group.opening - gap / 1000)) / (group.gapSpeed ?? 0.06),
    ),
  });
  const above = lift(source, top),
    vertical = Math.min(speed, 0.066);
  const points = [
    travel(above),
    travel(source, vertical),
    grip(gap),
    travel(above, vertical),
    ...waypoints.map((p) => travel(p)),
    travel(lift(goal, top)),
    travel(goal, vertical),
    grip(group.opening * 1000),
  ];
  // Compile both carrying and clearing the arm before any physical step.
  const path = compileTimed(groups, arm, points, time, docked);
  const park = returnPath(group, path.until, path.command(path.until), null);
  return {
    ...path,
    points: points.map((p, i) => ({
      ...p,
      duration_s:
        path.timings.find((t) => t.point_index === i)?.duration_s ??
        p.duration_s,
    })),
    object: i,
    goal,
    until: park.until,
    trace: [...path.trace, ...park.trace],
    command: (t) => (t <= path.until ? path.command(t) : park.command(t)),
  };
}
