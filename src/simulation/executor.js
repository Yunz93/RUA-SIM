// System 1. Compile one bounded intent at a time. Only accepted plans own
// the plant. Neither the planner nor rendering supplies per-tick commands.
import { rpy } from "./orientation.js";
import { combinePlans, repair } from "./bimanual.js";
import { returnPath } from "./motion.js";
import { PathError, dt } from "./servo.js";

export function atHome(error) {
  return (
    error.position <= 0.005 &&
    error.joint <= 0.035 &&
    (error.rotation ?? 0) <= 0.01
  );
}

export class MotionExecutor {
  #open;
  #plant;
  #controller;
  #segment;
  #contactStart = 0;
  reading = null;
  parked = false;
  parkedArms = [true, true];
  posture = "standard";
  recent = [];
  arm = 0;
  dockEnd = 0;
  constructor(controller, openPlant) {
    this.#controller = controller;
    this.#open = openPlant;
    this.groups = controller.standard;
    this.rig = controller.rig(true);
    this.capabilities = controller.capabilities(null, true);
  }
  get time() {
    return this.reading?.time ?? 0;
  }
  get docked() {
    return !!this.#plant && !this.rig.atHome;
  }
  get group() {
    return this.groups[this.arm];
  }
  get active() {
    return !!this.#segment;
  }
  get canDisturb() {
    return (
      this.docked &&
      this.time >= this.dockEnd &&
      !this.reading?.fingerContacts &&
      !this.reading?.arms?.some((a) => a.contacts) &&
      (!this.active ||
        ["move_tcp", "move_dual", "set_gripper", "wait", "retry"].includes(
          this.#segment.action,
        ))
    );
  }
  get binding() {
    return this.#plant ? { group: this.group, posture: this.posture } : null;
  }
  feedback() {
    const robot = this.capabilities.can_switch_arm
      ? this.capabilities
      : this.#controller.capabilities(this.binding, true);
    const sensors = this.#controller.sensors({
      binding: this.binding,
      reading: this.reading,
      command: this.plan?.command(this.time),
      rig: this.rig,
    });
    if (robot.can_bimanual && this.reading) {
      const body = this.reading.whole.body;
      sensors.arms = Object.fromEntries(
        this.groups.map((g, i) => [
          g.id,
          {
            ...this.reading.arms[i],
            tcp_xyz_m: g.measure(body),
            tcp_rpy_deg: rpy(g.measuredRotation(body)),
            parked: this.parkedArms[i],
          },
        ]),
      );
    }
    if (robot.can_dock) {
      sensors.base = this.docked ? "dock" : "home";
      // The IK target is expressed for the docked torso, never at the parked base.
      if (!this.docked) {
        delete sensors.commanded_xyz_m;
        // Looking around at home does not bind the next motion to the
        // driver’s default arm. Keep the actual joint readings identifiable.
        if (sensors.arm) sensors.measured_arm = sensors.arm;
        delete sensors.arm;
      }
    }
    sensors.parked = this.parked || (robot.can_dock && !this.docked);
    return {
      robot,
      sensors,
      sim_ms: Math.round(this.time * 1000),
      recent_motion: this.recent.slice(),
      last_path: this.last,
    };
  }
  submit(intent, references = {}) {
    try {
      return this.#submit(intent, references);
    } catch (error) {
      if (intent.avoid_obstacles !== true || !error.detail) throw error;
      for (const candidate of repair(intent, error.detail)) {
        try {
          const result = this.#submit(candidate, references);
          this.last.adjusted = true;
          return result;
        } catch (retry) {
          if (!(retry instanceof PathError)) throw retry;
        }
      }
      throw error;
    }
  }
  #submit(intent, references) {
    const { action } = intent;
    const time = this.time;
    if (!this.#open) throw Error("执行器已释放");
    if (this.fault) throw Error(this.fault);
    if (this.active) throw new Error("当前动作尚未结束");
    const home =
      action === "return_home" ||
      (action === "move_base" && intent.destination === "home");
    const park = action === "park_arm";
    const docking =
      action === "set_posture" || (action === "move_base" && !home);
    const scan =
      action === "move_head" ||
      (home &&
        !this.docked &&
        this.rig.gaze &&
        (this.rig.gaze.pan || this.rig.gaze.tilt));
    if (
      action !== "return_home" &&
      (!this.capabilities.actions.includes(action) ||
        ["observe", "ask_user", "stop", "finish"].includes(action))
    )
      throw new PathError("当前构型不支持该动作", time);
    if (home && !this.docked && !scan) {
      if (action === "return_home") return null;
      throw new PathError("底盘已经在初始位姿", time);
    }
    const rig = { ...this.rig };
    const dual = this.capabilities.can_bimanual;
    const both = action === "move_dual";
    const previous = this.docked ? this.plan.command(time) : null;
    const holds = previous?.arms;
    let sibling;
    let next,
      groups = this.groups,
      posture = this.posture,
      arm = this.arm;
    if (park || (home && !scan)) {
      if (!this.docked) throw new PathError("当前已在初始位姿", time);
      if (dual) {
        if (park && intent.arm && intent.arm !== "both")
          arm = groups.findIndex((g) => g.id === intent.arm);
        if (arm < 0) throw new PathError("Invalid arm", time);
        next = returnPath(groups[arm], time, holds[arm]);
        if (home || intent.arm === "both")
          sibling = returnPath(groups[1 - arm], time, holds[1 - arm]);
        if (home) {
          rig.withdraw = Math.max(next.until, sibling.until);
          rig.reverseSeconds = Math.max(1.4, groups[arm].minDock);
          next.until = rig.withdraw + rig.reverseSeconds + 0.6;
        }
      } else next = returnPath(this.group, time, previous, home ? rig : null);
    } else {
      if (docking && this.docked)
        throw new PathError("已停靠，如需改姿态请先 move_base 到 home", time);
      const holding = action === "wait" || scan;
      const selected = both ? groups[0].id : (intent.arm ?? this.group.id);
      const switching = this.#plant && selected !== this.group.id;
      if (switching && !this.capabilities.can_switch_arm)
        throw new PathError("当前构型运行中仅能控制已选手臂", time);
      if (!dual && this.docked && switching && !this.parked)
        throw new PathError("切换机械臂前请先 park_arm", time);
      if (
        this.docked &&
        (intent.dock_s !== undefined ||
          (intent.posture && intent.posture !== this.posture))
      )
        throw new PathError("改变停靠时长或姿态前请先退回", time);
      posture = intent.posture ?? posture;
      let points;
      if (scan) {
        const gaze = this.#controller.headPath(
          rig.gaze,
          home ? { pan_deg: 0, tilt_deg: 0 } : intent,
          time,
        );
        if (!gaze) {
          const error = new PathError(
            "相机不支持该角度，请检查 look_limits_deg",
            time,
          );
          error.detail = { look_limits_deg: this.capabilities.look_limits_deg };
          throw error;
        }
        rig.gazeAt = gaze.at;
        points = [{ duration_s: gaze.duration }];
      } else if (docking) points = [{ duration_s: 0.5 }];
      else if (action === "wait") points = [{ duration_s: intent.duration_s }];
      else if (action === "set_gripper")
        points = [{ width_mm: intent.width_mm, duration_s: intent.duration_s }];
      else if (both) points = intent.left_arm?.points;
      else if (action === "move_tcp" || action === "retry")
        points = intent.points;
      else throw new PathError("需要运动动作", time);
      const idle = this.capabilities.can_dock && !this.docked && holding;
      const index = groups.findIndex((g) => g.id === selected);
      const bound = this.docked && (dual || !switching);
      const binding = bound ? { group: groups[index], posture } : null;
      const compiled = this.#controller.compile(
        {
          action: scan ? "move_head" : action,
          arm: selected,
          posture,
          dock_s: intent.dock_s,
          allow_slowdown:
            (both ? intent.left_arm?.allow_slowdown : undefined) ??
            intent.allow_slowdown,
          points,
        },
        binding,
        {
          time,
          previous: bound ? (holds?.[index] ?? previous) : undefined,
          docked: idle || this.docked,
          references,
        },
      );
      next = compiled.next;
      groups = compiled.candidates;
      arm = next.arm;
      if (both) {
        sibling = this.#controller.compile(
          {
            action,
            arm: groups[1].id,
            posture,
            dock_s: intent.dock_s,
            allow_slowdown:
              intent.right_arm?.allow_slowdown ?? intent.allow_slowdown,
            points: intent.right_arm?.points,
          },
          bound ? { group: groups[1], posture } : null,
          { time, previous: holds?.[1], docked: this.docked, references },
        ).next;
      }
      if (this.capabilities.can_dock && !this.docked) {
        rig.atHome = idle;
        rig.dockStart = time;
        rig.dockSeconds = next.dockSeconds;
      }
    }
    // Commit after the entire path, including every waypoint, has compiled.
    const first = !this.#plant;
    if (dual) next = combinePlans(groups, arm, next, sibling, holds);
    const drive = this.#controller.drive(next.group, rig, next.dockSeconds);
    if (dual) drive.dual = groups;
    const plant =
      this.#plant ??
      this.#open({
        home: next.group.home,
        group: drive,
        bases: groups.map((g) => g.base),
      });
    try {
      if (dual && action !== "wait") plant.preflight?.(next, drive, time);
    } catch (e) {
      if (first) plant.dispose();
      throw e;
    }
    if (first) {
      this.#plant = plant;
      this.rig = rig;
    } else {
      // After withdrawal the default posture is already standard, but the
      // drive can still be bound to the previous forward kinematic chain.
      if (groups[arm] !== this.group) this.#plant.selectArm(groups[arm]);
      Object.assign(this.rig, rig);
    }
    this.arm = arm;
    this.groups = groups;
    this.posture = posture;
    this.dockEnd = (rig.dockStart ?? 0) + (rig.dockSeconds ?? 0);
    if (dual) {
      if (home || docking) this.parkedArms = [true, true];
      else if (!scan && action !== "wait") {
        this.parkedArms[arm] = park;
        if (sibling) this.parkedArms[1 - arm] = park;
      }
      this.parked = this.parkedArms[arm];
    } else this.parked = !!((action === "wait" || scan) && this.parked);
    this.plan = next;
    this.#contactStart = this.reading?.bothPadsMs ?? 0;
    this.#segment = { action, home, park, scan: !!scan, start: time };
    if (!scan)
      this.last = {
        ...intent,
        ...(both ? {} : { arm: intent.arm ?? this.group.id }),
        posture,
        ...(next.timings?.length ? { timings: next.timings } : {}),
      };
    return { plan: next, first, scan: !!scan };
  }
  prepare(until) {
    if (this.active)
      return this.#plant.prepare?.(
        Math.min(until, this.plan.until),
        this.plan.command,
      );
  }
  advance(until) {
    if (!this.active && this.reading && until <= this.time + dt / 2)
      return this.reading;
    if (!this.active) throw Error("没有待执行的路径");
    try {
      this.reading = this.#plant.advance(
        Math.min(until, this.plan.until),
        this.plan.command,
      );
      const fault = this.reading.fault || this.#controller.fault(this.reading);
      if (fault) throw new Error(fault);
    } catch (e) {
      this.#segment = null;
      this.fault = e.message;
      throw e;
    }
    return this.reading;
  }
  homeError() {
    return this.#controller.homeError(this.reading, this.group);
  }
  objectState(id) {
    return this.#plant?.body(id);
  }
  checkpoint() {
    if (!this.active || this.time + dt / 2 < this.plan.until)
      throw Error("尚未到达动作终点");
    const { action, home, park, scan, start } = this.#segment;
    this.#segment = null;
    if (scan) {
      this.rig.gaze = this.rig.gazeAt(this.time);
      delete this.rig.gazeAt;
    }
    if (park) {
      const unsettled = this.reading.arms?.some(
        (reading, i) =>
          this.parkedArms[i] &&
          (reading.contacts ||
            this.groups[i].initial.some(
              (v, j) => Math.abs(v - reading.joints[j]) > 0.035,
            )),
      );
      if (
        unsettled ||
        this.reading.fingerContacts ||
        this.group.initial.some(
          (v, i) => Math.abs(v - this.reading.q[i]) > 0.035,
        )
      )
        throw new PathError("收臂未到位，请检查指垫接触与关节反馈", this.time);
      this.parked = true;
    }
    const deviation = home ? this.homeError() : undefined;
    if (home && atHome(deviation) && this.capabilities.can_dock) {
      this.rig.atHome = true;
      delete this.rig.withdraw;
      this.rig.gaze = { pan: 0, tilt: 0 };
      this.posture = "standard";
    }
    // Record only completed segments. A head or base action has no
    // meaningful arm target, but its measured result is part of the task.
    const { sensors } = this.feedback();
    this.recent.push({
      action,
      sim_ms: Math.round(this.time * 1000),
      duration_ms: Math.round((this.time - start) * 1000),
      ...(scan
        ? { pan_deg: sensors.pan_deg, tilt_deg: sensors.tilt_deg }
        : action === "move_base" || action === "set_posture"
          ? { base: sensors.base, posture: sensors.posture }
          : {
              arm: this.group.id,
              tcp_xyz_m: sensors.tcp_xyz_m,
              gap_mm: sensors.gap_mm,
            }),
      ...(action === "move_dual" ? { arms: sensors.arms } : {}),
      both_pads_ms: this.reading.bothPadsMs - this.#contactStart,
      contacts: this.reading.fingerContacts,
    });
    if (this.recent.length > 5) this.recent.shift();
    return { stage: scan ? "observe" : "feedback", deviation };
  }
  moveTarget(object) {
    if (!this.canDisturb) throw Error("当前动作无法扰动");
    this.#plant.moveTarget(object);
    const hold = this.plan.command(this.time);
    this.plan = {
      ...this.plan,
      command: () => hold,
      trace: [],
      otherTrace: [],
    };
    this.#segment = null;
  }
  dispose() {
    this.#plant?.dispose();
    this.#open = null;
    this.#plant = null;
    this.#segment = null;
  }
}
