import { rpy } from "../simulation/orientation.js";
import { taskActions } from "./capabilities.js";
import { robots } from "./catalog.js";
import { groups } from "../simulation/control.js";
import { planPick } from "../simulation/offline-motion.js";
import { PathError } from "../simulation/servo.js";
import {
  compileMotion,
  motionLimits,
  measuredTCP,
  xyz,
} from "../simulation/motion.js";
import { g2 } from "./agibot-g2.js";
const fixed = {
  preview(groups, objects, target, tray) {
    return { groups, plan: planPick(groups, objects, target, tray) };
  },
  postures(type, custom) {
    return { standard: groups(type, custom) };
  },
  drive(group) {
    return group.active ? group : null;
  },
  homeError(reading, group) {
    const home = xyz(group.home);
    return {
      position: Math.hypot(...xyz(reading.p).map((x, i) => x - home[i])),
      joint: Math.max(
        0,
        ...(group.initial ?? []).map((q, i) => Math.abs(q - reading.q[i])),
      ),
    };
  },
};
const drivers = { analytic: fixed, serial: fixed, g2 };

function describe(g) {
  return {
    id: g.id,
    orientation_control: g.orientation_control ?? "fixed",
    opening_mm: Math.round(g.opening * 1000),
    home_xyz_m: xyz(g.home),
    min_dock_s: g.minDock,
    max_gap_speed_mm_s: g.gapSpeed ? Math.round(1000 * g.gapSpeed) : undefined,
    velocity_limits: g.active?.map((j) => ({
      joint: j.name,
      max: j.velocity,
      unit: j.type === "prismatic" ? "m/s" : "rad/s",
    })),
  };
}

// Sample the overlap of the arms' kinematic workspaces in the docked
// frame. No scene geometry, identities, targets or task labels are used.
// Check a continuous approach and descent from each home. Obstacles are
// unknown here and every actual request still needs its own path check.
function sharedColumns(arms) {
  const homes = arms.map((g) => xyz(g.home));
  const mid = homes[0].map(
    (_, i) => homes.reduce((s, p) => s + p[i], 0) / homes.length,
  );
  const spacing = Math.min(...arms.map((g) => g.opening)) / 2;
  const z = Array.from(
    { length: 5 },
    (_, i) => +(spacing + (i * (mid[2] - spacing)) / 6).toFixed(4),
  );
  const columns = [];
  for (const dx of [0, -1, 1])
    for (const dy of [0, -1, -2, 1, 2]) {
      const x = +(mid[0] + dx * spacing).toFixed(4);
      const y = +(mid[1] + dy * spacing).toFixed(4);
      if (
        arms.every((g) => {
          try {
            compileMotion(
              arms,
              {
                arm: g.id,
                allow_slowdown: true,
                points: [...z]
                  .reverse()
                  .map((h) => ({ xyz_m: [x, y, h], speed_m_s: 0.18 })),
              },
              { time: 0, docked: true },
            );
            return true;
          } catch (err) {
            if (!(err instanceof PathError)) throw err;
            return false;
          }
        })
      )
        columns.push([x, y]);
    }
  if (columns.length) return { xy_m: columns, z_m: z };
}

// System 1 passes a binding when the active group must remain fixed.
// Capabilities and compilation use the same groups and camera limits.
export function createController(type, custom = null) {
  const profile = robots[type];
  const driver = drivers[profile.controller];
  const postures = driver.postures(type, custom);
  const standard = postures.standard;
  const initial = driver.initial?.(standard) ?? [];
  const camera = profile.camera;
  const limits = camera.limits;
  let shared;
  return {
    standard,
    initial,
    station: driver.station,
    preview: (objects, target, tray) =>
      driver.preview(standard, objects, target, tray),
    drive: (group, rig, seconds) => driver.drive(group, rig, seconds),
    pose: (gaze) => (gaze ? driver.pose(initial, gaze) : initial),
    fault: (reading) => driver.fault?.(reading) ?? "",
    docked: (reading) => driver.docked?.(reading) ?? true,
    homeError: (reading, group) => driver.homeError(reading, group, initial),
    readouts: (body) =>
      Object.entries(profile.poseReadouts ?? {}).map(([label, name]) => [
        label,
        driver.jointDegrees(body, name).toFixed(1) + "°",
      ]),
    rig: (visual) => (visual && limits ? { gaze: { pan: 0, tilt: 0 } } : {}),
    scan({ pan_deg, tilt_deg }) {
      if (!limits) return null;
      const to = {};
      for (const [axis, value] of Object.entries({
        pan: pan_deg,
        tilt: tilt_deg,
      })) {
        const [min, max] = limits[axis];
        if (!Number.isFinite(value) || value < min || value > max) return null;
        to[axis] = (value * Math.PI) / 180;
      }
      return to;
    },
    headPath(from, intent, start) {
      const to = this.scan(intent);
      if (!to) return null;
      const minimum = Math.max(
        0.3,
        ...Object.keys(to).map(
          (axis) =>
            (Math.abs(from[axis] - to[axis]) * 1.5) /
            driver.headSpeed(camera.joints[axis]),
        ),
      );
      // Include servo settling in the requested total, just like the default.
      const duration = intent.duration_s ?? minimum + 0.2;
      if (!Number.isFinite(duration) || duration < minimum + 0.2 - 1e-9) {
        const err = new PathError(
          "转头时长不足，请放慢或省略 duration_s",
          start,
        );
        err.detail = {
          suggested_duration_s: Math.ceil((minimum + 0.2) * 100) / 100,
        };
        throw err;
      }
      const span = duration - 0.2;
      return {
        duration,
        at(time) {
          const u = Math.max(0, Math.min(1, (time - start) / span)),
            v = u * u * (3 - 2 * u);
          return {
            pan: from.pan + (to.pan - from.pan) * v,
            tilt: from.tilt + (to.tilt - from.tilt) * v,
          };
        },
      };
    },
    capabilities(binding, visual) {
      const arms = binding ? [binding.group] : standard;
      const capabilities = {
        robot: profile.code,
        orientation_control: arms[0].orientation_control ?? "fixed",
        can_bimanual: !!driver.bimanual && arms.length === 2,
        arms: arms.map(describe),
        postures: binding ? [binding.posture] : Object.keys(postures),
        can_switch_arm: !!driver.switchArm && arms.length > 1,
        shared_ik:
          !binding && driver.switchArm && standard.length > 1
            ? (shared ??= sharedColumns(standard))
            : undefined,
        can_dock: !binding && arms.some((g) => g.minDock !== undefined),
        forward_arms: !binding
          ? postures.forward?.map((g) => ({
              id: g.id,
              home_xyz_m: xyz(g.home),
              min_dock_s: g.minDock,
            }))
          : undefined,
        ...(visual ? { camera: camera.kind, look_limits_deg: limits } : {}),
        ...motionLimits,
      };
      return { ...capabilities, actions: taskActions(capabilities) };
    },
    sensors({ reading, command, binding, rig }) {
      const angles = {};
      if (limits && rig.gaze)
        for (const [axis, name] of Object.entries(camera.joints)) {
          const deg = reading?.whole?.body
            ? driver.jointDegrees(reading.whole.body, name)
            : (rig.gaze[axis] * 180) / Math.PI;
          angles[axis + "_deg"] = +deg.toFixed(2);
        }
      return {
        ...angles,
        arm: binding?.group.id,
        posture: binding?.posture,
        tcp_rpy_deg: reading
          ? binding.group.measuredRotation
            ? rpy(
                binding.group.measuredRotation(
                  reading.whole?.body ?? reading.q,
                ),
              )
            : [0, 0, reading.yaw_deg ?? 0]
          : undefined,
        tcp_xyz_m: reading ? measuredTCP(binding.group, reading) : undefined,
        commanded_xyz_m: command ? xyz(command.p) : undefined,
        gap_mm: reading ? Math.round(reading.width * 300) : undefined,
        commanded_gap_mm: command ? Math.round(command.width * 300) : undefined,
        contacts: reading?.fingerContacts ?? 0,
        joints: reading?.q,
      };
    },
    compile(proposal, binding, context) {
      const { posture, arm, dock_s } = proposal;
      const candidates = Object.hasOwn(postures, posture)
        ? postures[posture]
        : null;
      const group = candidates?.find((g) => g.id === arm);
      if (
        !group ||
        (binding && (binding.group !== group || binding.posture !== posture)) ||
        (dock_s !== undefined && (binding || group.minDock === undefined))
      )
        throw new PathError(
          "请使用当前可用的手臂与姿态，仅支持停靠的构型可在首次运动指定停靠时长",
          context.time,
        );
      return {
        candidates,
        next: compileMotion(candidates, proposal, {
          ...context,
          docked: !!binding || context.docked,
        }),
      };
    },
  };
}
