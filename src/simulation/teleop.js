import { bodyProgram, jointNames, tree } from "./g2.js";
import { createPlant } from "./plant.js";
import { recorder } from "./teleop-recorder.js";
import { dt } from "./servo.js";

// One floating base and one contact solver. Each hand has its own IK seed,
// Cartesian target, opening command and measured contact state.
const ticksPerUpdate = 5;
const interval = ticksPerUpdate * dt;
const speed = 0.15; // m/s at full deflection
const physicalScale = 0.3;
function hand(group, other, dockSeconds) {
  const { command } = bodyProgram(
    {
      ...group,
      dockSeconds,
      rig: {
        gazeAt: (time) => ({
          pan: 0,
          tilt: 0.44 * Math.min(1, time / dockSeconds),
        }),
      },
    },
    other,
  );
  return {
    group,
    command,
    target: { ...group.home },
    q: group.initial.slice(),
    next: group.initial.slice(),
    motion: [0, 0, 0],
    yaw: 0,
    turn: 0,
    gap: group.opening,
    width: group.opening,
    closed: false,
    contacts: 0,
    hold: 0,
    limited: false,
  };
}

function move(h) {
  const [right, forward, up] = h.motion;
  h.limited = false;
  h.q = h.next;
  const length = Math.hypot(right, forward, up);
  if (!length && !h.turn) return;
  // Robot-relative. In the rear overhead view, world +X points left.
  // Limit target wind-up when a pad hits the worktop or an object.
  if (h.xyz) {
    const delta = [
      h.xyz[0] - h.target.x * physicalScale,
      h.xyz[1] + h.target.z * physicalScale,
      h.target.y * physicalScale - h.xyz[2],
    ];
    if (
      delta[0] * right + delta[1] * forward + delta[2] * up >
      0.008 * length
    ) {
      h.limited = true;
      return;
    }
  }
  const step = (speed * interval) / (physicalScale * Math.max(1, length));
  for (let scale = step; scale >= step / 16; scale /= 2) {
    const p = {
      x: h.target.x - right * scale,
      z: h.target.z + forward * scale,
      y: h.target.y + up * scale,
    };
    const yaw = h.yaw + h.turn * 0.6 * interval * (scale / step);
    const q = h.group.solvePose(
      p,
      h.q,
      yaw ? [0, 0, Math.sin(yaw / 2), Math.cos(yaw / 2)] : undefined,
    );
    if (
      !q ||
      q.some(
        (v, j) =>
          !Number.isFinite(v) ||
          Math.abs(v - h.q[j]) > h.group.active[j].velocity * interval,
      )
    )
      continue;
    h.yaw = yaw;
    h.target = p;
    h.next = q;
    return;
  }
  h.limited = true;
}

export function createTeleop(mj, groups, objects, friction, replay) {
  const dockSeconds = Math.max(1.2, ...groups.map((g) => g.minDock));
  const hands = groups.map((g, i) => hand(g, groups[1 - i], dockSeconds));
  const right = tree
    .filter((j) => j.child.startsWith("gripper_r") && j.type !== "fixed")
    .map((j) => jointNames.indexOf(j.name))
    .concat(groups[1].names.map((n) => jointNames.indexOf(n)));
  let ticks = 0;
  function command(h, t, phase) {
    if (!phase && t > dockSeconds) move(h);
    // Sweep the full calibrated G2 actuator range, including the extra
    // clearance beyond the nominal 94 mm setpoint.
    const goal = h.closed ? h.hold : 0.77 * 0.144;
    const delta = Math.min(0.05, h.group.gapSpeed) * dt;
    h.width += Math.max(-delta, Math.min(delta, goal - h.width));
    const q = h.q.map(
      (v, j) => v + ((h.next[j] - v) * (phase + 1)) / ticksPerUpdate,
    );
    return h.command(t, q, h.width / physicalScale);
  }
  const group = {
    ...groups[0],
    manual(t) {
      const phase = ticks++ % ticksPerUpdate;
      const leftCmd = command(hands[0], t, phase);
      const rightCmd = command(hands[1], t, phase);
      for (const index of right) leftCmd[index] = rightCmd[index];
      return leftCmd;
    },
    onGrip(i, gap, contacts, q) {
      const h = hands[i];
      h.xyz = h.group.measure(q);
      h.gap = gap;
      h.contacts = contacts;
      // Only opposing pads on the same free body count. Maintain a small
      // compliant preload, leaving all object movement to MuJoCo.
      if (h.closed && contacts === 2 && !h.hold)
        h.hold = Math.max(0, h.width - 0.0036);
    },
  };
  const sim = createPlant(mj, { objects, group, home: group.home, friction });
  const recording = recorder(
    sim,
    hands,
    structuredClone(objects),
    objects,
    friction,
  );
  const inputs = replay?.inputs_100hz ?? replay?.steps.map((s) => s.input);
  const initial = replay?.meta.initial;
  if (initial) {
    sim.restore(initial.plant);
    hands.forEach((h, i) =>
      Object.assign(h, structuredClone(initial.hands[i])),
    );
    ticks = initial.plant.tick;
  }
  let elapsed = 0,
    frame = 0;
  const read = () => sim.advance(ticks * dt, () => ({ width: 0 }));
  let reading = read();
  return {
    recording,
    get replaying() {
      return !!replay;
    },
    get finished() {
      return frame === inputs?.length;
    },
    get progress() {
      return frame * interval;
    },
    hands,
    get ready() {
      return ticks * dt >= dockSeconds;
    },
    grip(i) {
      const h = hands[i];
      h.closed = !h.closed;
      h.hold = 0;
    },
    advance(seconds) {
      elapsed += seconds;
      while (
        frame < Math.floor(elapsed / interval + 1e-8) &&
        !this.finished &&
        !reading.fault
      ) {
        if (inputs) {
          const { left, right } = inputs[frame];
          [left, right].forEach(({ motion, closed, turn }, i) => {
            hands[i].turn = turn ?? 0;
            hands[i].motion = motion;
            if (closed !== hands[i].closed) this.grip(i);
          });
        }
        reading = sim.advance((ticks + ticksPerUpdate) * dt, () => ({
          width: 0,
        }));
        frame++;
        for (const h of hands) h.xyz = h.group.measure(reading.whole.body);
        recording.sample(reading);
      }
      return reading;
    },
    dispose: sim.dispose,
  };
}
