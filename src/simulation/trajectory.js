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
  for (let i = 0; i <= n; i++) {
    const time = from + i * dt,
      { p } = motion(time);
    const q = group.solvePose ? group.solvePose(p, seed) : group.reachable(p);
    if (!q) {
      const e = new PathError(
        "UNREACHABLE · " + time.toFixed(2) + " 秒处路径不可达",
        time,
      );
      e.detail = {
        arm: group.id,
        failed_tcp_xyz_m: xyz(p).map((v) => +v.toFixed(6)),
      };
      throw e;
    }
    if (group.active) {
      validateJoints(group, q, time);
      if (i)
        group.active.forEach((j, k) => {
          const delta = Math.abs(q[k] - seed[k]);
          if (!(delta <= j.velocity * dt + (firstFault ? 0.0002 : 1e-9))) {
            // Offline previews report the first failure. A model can use the
            // worst ratio across a reachable segment to choose its new duration.
            if (firstFault)
              throw new PathError(
                "速度超限 · " + j.name + " @ " + time.toFixed(2) + " s",
                time,
              );
            const ratio = delta / dt / j.velocity;
            if (!worst || ratio > worst.ratio)
              worst = {
                ratio,
                time,
                joint: j.name,
                required_velocity: delta / dt,
                max_velocity: j.velocity,
                unit: j.type === "prismatic" ? "m/s" : "rad/s",
              };
          }
        });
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
