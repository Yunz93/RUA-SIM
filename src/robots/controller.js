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
      const span = Math.max(
        0.3,
        ...Object.keys(to).map(
          (axis) =>
            (Math.abs(from[axis] - to[axis]) * 1.5) /
            driver.headSpeed(camera.joints[axis]),
        ),
      );
      return {
        duration: span + 0.2,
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
        arms: arms.map(describe),
        postures: binding ? [binding.posture] : Object.keys(postures),
        can_switch_arm: !!driver.switchArm && arms.length > 1,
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
