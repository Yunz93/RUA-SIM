// A proposal is atomic. Check every segment before advancing the simulator.
// Planner coordinates are metres, Z up. The viewport uses 0.3 m units, Y up.
import { waypointRotation, interpolateRotation } from "./orientation.js";
import { compilePath } from "./trajectory.js";
import { PathError, dt } from "./servo.js";
import { motionBinding } from "./resources.js";
const scale = 0.3;
export const xyz = (p) =>
  [p.x * scale, -p.z * scale, p.y * scale].map((x) => +x.toFixed(6));
const point = ([x, y, z]) => ({ x: x / scale, z: -y / scale, y: z / scale });
const vector = (v) =>
  Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
export function measuredTCP(group, reading) {
  if (!group.whole) return xyz(reading.p);
  // Use the measured floating base, torso and arm, including tracking error.
  return group.measure(reading.whole.body);
}
const check = (ok, message) => {
  if (!ok) throw new PathError(message, 0);
};
const smooth = (u) => u * u * (3 - 2 * u);
const interpolate = (a, b, v) => a + (b - a) * v;
const clamp = (u) => Math.max(0, Math.min(1, u));
export const motionLimits = {
  max_points: 12,
  max_path_s: 60,
  simulation_step_s: dt,
};
export function compileMotion(
  groups,
  proposal,
  { time, previous, docked = false, references },
) {
  const { arm, points } = proposal;
  const group = groups.find((g) => g.id === arm);
  check(group, "请选择可用的机械臂");
  check(
    Array.isArray(points) &&
      points.length &&
      points.length <= motionLimits.max_points,
    "每段路径需 1～12 个点",
  );
  let start = previous ?? {
    p: group.home,
    width: group.opening / scale,
    q: group.initial,
  };
  const refs = {
    ...references,
    home: xyz(group.home),
    current: xyz(start.p),
  };
  const timings = [];
  const paths = [],
    trace = [start.p];
  const dock = group.whole && !docked ? (proposal.dock_s ?? 1.2) : 0;
  if (group.whole && !docked)
    check(
      Number.isFinite(dock) && dock >= group.minDock && dock <= 30,
      "停靠时长需在 " + group.minDock + "～30 秒之间",
    );
  const dockSeconds = Math.ceil(dock / dt) * dt;
  let from = time + dockSeconds;
  for (const [i, wp] of points.entries()) {
    try {
      check(
        wp &&
          typeof wp === "object" &&
          !Array.isArray(wp) &&
          Object.keys(wp).every((k) =>
            [
              "ref",
              "xyz_m",
              "offset_m",
              "duration_s",
              "speed_m_s",
              "width_mm",
              "arc_m",
              "yaw_deg",
              "rpy_deg",
            ].includes(k),
          ),
        "路径点字段无效",
      );
      check(
        !(wp.ref !== undefined && wp.xyz_m !== undefined),
        "请选择坐标或参考点",
      );
      check(
        wp.ref === undefined || typeof wp.ref === "string",
        "参考点名称无效",
      );
      const origin =
        wp.xyz_m ??
        (wp.ref === undefined || wp.ref === "previous"
          ? xyz(start.p)
          : Object.hasOwn(refs, wp.ref)
            ? refs[wp.ref]
            : null);
      const delta = wp.offset_m ?? [0, 0, 0];
      check(vector(origin) && vector(delta), "参考点或三维坐标无效");
      const end = point(origin.map((v, n) => v + delta[n]));
      const arc = wp.arc_m ?? 0;
      check(Number.isFinite(arc), "弧高无效");
      check(
        wp.width_mm === undefined || Number.isFinite(wp.width_mm),
        "夹爪开度必须是数值",
      );
      const gap = wp.width_mm === undefined ? start.width : wp.width_mm / 300;
      check(
        gap >= 0 && gap <= group.opening / scale + 1e-8,
        "夹爪宽度超出行程 0～" + Math.round(group.opening * 1000) + " mm",
      );
      const a = start;
      const rot = waypointRotation(wp, group.orientation_control, a.rot);
      const path = (u) => {
        const v = smooth(u);
        return {
          p: {
            x: interpolate(a.p.x, end.x, v),
            z: interpolate(a.p.z, end.z, v),
            y:
              interpolate(a.p.y, end.y, v) +
              (arc / scale) * Math.sin(Math.PI * u) ** 2,
          },
          ...(rot ? { rot: interpolateRotation(a.rot, rot, v) } : {}),
          width: interpolate(a.width, gap, v),
        };
      };
      let length = 0,
        last = a.p;
      for (let n = 1; n <= 32; n++) {
        const p = path(n / 32).p;
        length += scale * Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z);
        last = p;
        trace.push(p);
      }
      check(Number.isFinite(length), "路径长度无效");
      const seconds =
        wp.duration_s ??
        (Number.isFinite(wp.speed_m_s) && wp.speed_m_s > 0
          ? length / wp.speed_m_s
          : NaN);
      check(
        !(wp.duration_s !== undefined && wp.speed_m_s !== undefined) &&
          Number.isFinite(seconds) &&
          seconds >= dt,
        "每个点需给出有效的 duration_s 或移动均速 speed_m_s",
      );
      const minGapTime =
        (1.5 * Math.abs(gap - a.width) * scale) / (group.gapSpeed ?? Infinity);
      const begin = from;
      let span = Math.ceil(seconds / dt) * dt,
        until,
        command;
      // Time scaling is opt-in. Keep the geometric path, seed and endpoint
      // unchanged. Only a speed violation can lengthen this segment.
      for (let pass = 0; ; pass++) {
        until = Math.round((from + span) / dt) * dt;
        check(
          until - time - dockSeconds <= motionLimits.max_path_s + 1e-8,
          "单次路径超过 60 秒，请拆分",
        );
        try {
          if (span < minGapTime) {
            const e = new PathError("夹爪速度超限", from);
            e.detail = {
              suggested_duration_s: Math.ceil(minGapTime * 100) / 100,
            };
            throw e;
          }
          command = compilePath(
            group,
            from,
            (t) => path(clamp((t - begin) / span)),
            a.q,
            until,
          );
          break;
        } catch (e) {
          const suggestion = e.detail?.suggested_duration_s;
          if (
            !(e instanceof PathError) ||
            proposal.allow_slowdown !== true ||
            pass >= 3 ||
            !(suggestion > span)
          )
            throw e;
          span = Math.ceil(suggestion / dt) * dt;
        }
      }
      if (span > seconds + dt)
        timings.push({
          point_index: i,
          requested_s: seconds,
          duration_s: span,
        });
      paths.push({ until, command, begin });
      start = command(until);
      from = until;
    } catch (e) {
      if (e instanceof PathError) {
        e.detail = { point_index: i, ...e.detail };
        if (e.detail.failed_tcp_xyz_m) {
          e.detail.segment_start_xyz_m = xyz(start.p);
          const base =
            wp.xyz_m ??
            (!wp.ref || wp.ref === "previous" ? xyz(start.p) : refs[wp.ref]);
          e.detail.requested_end_xyz_m = base.map(
            (x, j) => x + (wp.offset_m?.[j] ?? 0),
          );
        }
      }
      throw e;
    }
  }
  const initial = previous ?? {
    p: group.home,
    width: group.opening / scale,
    q: group.initial,
  };
  return {
    arm: groups.indexOf(group),
    group,
    binding: motionBinding(groups, group, proposal.action),
    timings,
    trace,
    until: from,
    dockSeconds,
    segments: paths.map(({ begin, until }) => ({ begin, until })),
    command(t) {
      if (t <= time + dockSeconds) return initial;
      return (paths.find((p) => t <= p.until) ?? paths.at(-1)).command(t);
    },
  };
}

// The arm clears the work surface before the chassis reverses the docking
// movement. Keep the same simulator, object velocities and joint setpoints.
export function returnPath(group, time, previous, rig) {
  const current = xyz(previous.p);
  const open = group.opening * 1000;
  const lift = Math.max(0, Math.min(0.16, xyz(group.home)[2] - current[2]));
  const start = [
    {
      width_mm: open,
      duration_s: Math.max(
        0.65,
        (1.55 * group.opening) / (group.gapSpeed ?? Infinity),
      ),
    },
  ];
  let result, failure;
  for (const via of [lift, lift * 0.55, 0]) {
    const points = [
      ...start,
      ...(via > 0 ? [{ offset_m: [0, 0, via], duration_s: 1.6 }] : []),
      { ref: "home", duration_s: 3.5, ...(previous.rot ? { yaw_deg: 0 } : {}) },
    ];
    try {
      result = compileMotion(
        [group],
        { arm: group.id, points, allow_slowdown: true },
        { time, previous, docked: true },
      );
    } catch (e) {
      failure = e;
    }
    if (result) break;
  }
  if (!result) throw failure;
  // A redundant IK solution can put the tool at home with a different
  // elbow configuration. Settle the actual joints before reversing the base.
  if (group.initial) {
    const pathCommand = result.command;
    const from = result.until;
    const q = pathCommand(from).q;
    const duration = Math.max(
      0.55,
      ...group.initial.map(
        (v, i) => (1.55 * Math.abs(v - q[i])) / group.active[i].velocity,
      ),
    );
    result.command = (t) => {
      if (t <= from) return pathCommand(t);
      const u = smooth(clamp((t - from) / duration));
      return {
        p: group.home,
        width: group.opening / scale,
        q: q.map((v, i) => interpolate(v, group.initial[i], u)),
      };
    };
    result.until += duration;
  }
  if (group.whole && rig) {
    rig.withdraw = result.until + 0.2;
    rig.reverseSeconds = Math.max(1.4, group.minDock);
    result.until = rig.withdraw + rig.reverseSeconds + 0.6;
  } else result.until += 0.5;
  return result;
}
