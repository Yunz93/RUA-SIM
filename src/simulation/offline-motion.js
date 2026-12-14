import { pickBinding } from "./resources.js";
import { compilePath } from "./trajectory.js";
import { PathError } from "./servo.js";
// Local demonstration trajectory. The autonomous executor never imports this timeline.
export const ends = [0, 1, 3.4, 4.2, 7.3, 8.7, 10.5];
const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => x * x * (3 - 2 * x);
function mix(a, b, u) {
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    z: a.z + (b.z - a.z) * u,
  };
}
export function carry(start, end, u, lift = 0.74) {
  const p = mix(start, end, smooth(u));
  p.y += lift * Math.sin(u * Math.PI) ** 2;
  return p;
}
export function trajectory(
  time,
  home,
  start,
  end,
  w,
  replan,
  open = 0.46,
  lift,
  reachFraction = 0.58,
) {
  let p = home,
    width = open;
  const closed = w - 0.012;
  if (time >= 1 && time < 3.4) {
    const u = clamp((time - (replan?.t ?? 1)) / (3.4 - (replan?.t ?? 1)));
    const from = replan?.p || home;
    p = mix(from, start, smooth(clamp(u / reachFraction)));
    p.y = from.y + (start.y - from.y) * smooth(clamp((u - 0.35) / 0.65));
  } else if (time >= 3.4 && time < 4.2) {
    p = start;
    width += (closed - width) * smooth(clamp((time - 3.4) / 0.72));
  } else if (time >= 4.2 && time < 7.3) {
    p = carry(start, end, (time - 4.2) / 3.1, lift);
    width = closed;
  } else if (time >= 7.3 && time < 8.7) {
    p = end;
    width = closed + (open - closed) * smooth(clamp((time - 7.3) / 0.55));
  } else if (time >= 8.7) {
    const u = clamp((time - 8.7) / 1.8);
    p = mix(end, home, smooth(clamp((u - 0.45) / 0.55)));
    p.y = end.y + (home.y - end.y) * smooth(clamp(u / 0.7));
  }
  return { p, width };
}

const scale = 0.3;
const at = (x, y, z) => ({ x, y, z });
const finalTime = ends.at(-1);
function requireValue(ok, message) {
  if (!ok) throw Error(message);
}
export function openingCheck(groups, width) {
  const available = Math.max(0, ...groups.map((g) => g.opening * 1000));
  const required = width * scale * 1000 + 6;
  return {
    fits: required <= available + 1e-9,
    required: Math.ceil(required - 1e-9),
    available: Math.floor(available + 1e-9),
  };
}

// Offline pick demo only. Replanning keeps the locked group.
export function planPick(
  groups,
  objects,
  target,
  dest,
  locked,
  from = 0,
  replan = null,
  prevQ = null,
  lift = undefined,
  reachFraction = undefined,
) {
  requireValue(target && dest, "请选择抓取目标和放置托盘");
  requireValue(
    !groups.some(({ base: [x, z] }) =>
      [target, dest].some(
        (o) =>
          Math.abs(o.x - x) < 0.39 + o.w / 2 &&
          Math.abs(o.z - z) < 0.39 + o.d / 2,
      ),
    ),
    "目标或托盘与底座重叠",
  );
  requireValue(
    !objects.some(
      (o) =>
        o !== target &&
        o !== dest &&
        Math.abs(o.x - dest.x) < (o.w + target.w) / 2 &&
        Math.abs(o.z - dest.z) < (o.d + target.d) / 2,
    ),
    "托盘中心已被占用",
  );
  const start = at(target.x, target.h / 2, target.z);
  const end = at(dest.x, target.h / 2 + 0.144, dest.z);
  const cost = ({ base: [x, z] }) =>
    Math.hypot(x - target.x, z - target.z) + Math.hypot(x - dest.x, z - dest.z);
  const available = groups
    .filter((g) => !locked || locked === g.id)
    .sort((a, b) => cost(a) - cost(b));
  requireValue(available.length, "CAPABILITY_MISSING · 没有可用的执行组");
  const { required, available: maximum } = openingCheck(available, target.w);
  const failures = [];
  for (const group of available) {
    if (!openingCheck([group], target.w).fits) continue;
    const motion = (t) =>
      trajectory(
        t,
        group.home,
        start,
        end,
        target.w,
        replan,
        group.opening / scale,
        lift,
        reachFraction,
      );
    try {
      const command = compilePath(group, from, motion, prevQ, finalTime, {
        firstFault: true,
      });
      return {
        group,
        arm: groups.indexOf(group),
        command,
        binding: pickBinding(groups, group),
      };
    } catch (e) {
      failures.push(e);
    }
  }
  if (!failures.length)
    throw Error(
      `CAPABILITY_MISSING · 夹爪最大开度 ${maximum} mm，需 ${required} mm（含 6 mm 余量）`,
    );
  const other = failures.find((e) => !(e instanceof PathError));
  if (other) throw other;
  // Report the arm that got furthest, retaining the nearer arm on ties.
  throw failures.reduce((best, next) => (next.time > best.time ? next : best));
}

export function demoCommand(plan, time, firmAt) {
  const cmd = plan.command(time);
  if (plan.group.whole && time > finalTime) {
    const u = Math.min(1, (time - finalTime) / 0.95);
    cmd.q = cmd.q.map(
      (v, i) => v + (plan.group.initial[i] - v) * u * u * (3 - 2 * u),
    );
  }
  if (firmAt != null) {
    // Add at most 2 mm of compression, blending in and out at release.
    const weight = clamp((time - firmAt) / 0.3) * clamp((7.85 - time) / 0.55);
    cmd.width = Math.max(0, cmd.width - (weight * 0.002) / 0.3);
  }
  return cmd;
}
