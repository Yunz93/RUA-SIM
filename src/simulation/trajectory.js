import { speedViolation } from "../runtime/kernel.ts";
// System 1 resolves Cartesian requests into bounded joint trajectories.
import { PathError, validateJoints } from "./servo.js";
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const xyz = (p) => [0.3 * p.x, -0.3 * p.z, 0.3 * p.y];
export function compilePath(
  group,
  from,
  motion,
  prevQ,
  until,
  { firstFault = false } = {},
) {
  const n = Math.max(8, Math.ceil((until - from) / 0.02)),
    dt = (until - from) / n;
  if (!Number.isFinite(dt) || dt <= 0)
    throw new PathError("无效的轨迹时长", from);
  let worst = null;
  const knots = [];
  let seed = prevQ || group.initial;
  let lastReachable;
  for (let i = 0; i <= n; i++) {
    const time = from + i * dt,
      { p, rot } = motion(time);
    const q = group.solvePose
      ? group.solvePose(p, seed, rot)
      : group.reachable(p);
    if (!q) {
      const e = new PathError(
        "UNREACHABLE · " + time.toFixed(2) + " 秒处路径不可达",
        time,
      );
      e.detail = {
        arm: group.id,
        failed_tcp_xyz_m: xyz(p).map((v) => +v.toFixed(6)),
        last_reachable_tcp_xyz_m:
          lastReachable && xyz(lastReachable).map((v) => +v.toFixed(6)),
        path_fraction: +(i / n).toFixed(4),
      };
      throw e;
    }
    lastReachable = p;
    if (group.active) {
      validateJoints(group, q, time);
      const excess = i && speedViolation(group.active, seed, q, dt, firstFault);
      if (excess) {
        if (firstFault)
          throw new PathError(
            "速度超限 · " + excess.joint + " @ " + time.toFixed(2) + " s",
            time,
          );
        if (!worst || excess.ratio > worst.ratio) worst = { ...excess, time };
      }
      knots.push(q);
      seed = q;
    }
  }
  if (worst) {
    const e = new PathError(
      "速度超限 · " + worst.joint + " @ " + worst.time.toFixed(2) + " s",
      worst.time,
    );
    e.detail = {
      ...worst,
      duration_s: until - from,
      suggested_duration_s: Math.ceil((until - from) * worst.ratio * 105) / 100,
    };
    throw e;
  }
  if (!group.active) return (t) => motion(clamp(t, from, until));
  return (t) => {
    t = clamp(t, from, until);
    const f = clamp((t - from) / dt, 0, n),
      i = Math.min(n - 1, Math.floor(f));
    return {
      ...motion(t),
      q: knots[i].map((x, k) => x + (knots[i + 1][k] - x) * (f - i)),
    };
  };
}
