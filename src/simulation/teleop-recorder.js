import { jointNames } from "./g2.js";
import { xyz } from "./motion.js";

const rate = 100;
const sides = ["left", "right"];
function state({
  q,
  next,
  target,
  closed,
  width,
  gap,
  hold,
  contacts,
  xyz,
  yaw,
}) {
  return structuredClone({
    q,
    next,
    target,
    closed,
    width,
    gap,
    hold,
    contacts,
    xyz,
    yaw,
  });
}

// The initial solver snapshot also supports starting mid-grasp. JPEGs and
// observations follow the command that produced them, at the end of the tick.
export function recorder(sim, hands, layout, objects, friction) {
  const names = hands.flatMap((h) => h.group.names);
  const indices = names.map((n) => jointNames.indexOf(n));
  let episode, capture;
  return {
    get active() {
      return episode?.meta.status === "recording";
    },
    get episode() {
      return episode;
    },
    start(camera) {
      if (this.active) return;
      capture = camera;
      episode = {
        schema: "rua.episode/1",
        meta: {
          robot: "AgiBot-G2",
          joint_names: names,
          body_joint_names: jointNames,
          layout,
          friction,
          rate_hz: rate,
          status: "recording",
          instruction: "",
          camera_hz: camera ? 10 : 0,
          initial: { plant: sim.snapshot(), hands: hands.map(state) },
        },
        steps: [],
        frames_jpeg: [],
      };
    },
    stop(status = "complete") {
      if (this.active) {
        episode.meta.status = status;
        capture = null;
      }
      return episode;
    },
    sample(reading) {
      if (!this.active) return;
      const { steps, frames_jpeg, meta } = episode;
      const input = Object.fromEntries(
        hands.map((h, i) => [
          sides[i],
          { motion: h.motion.slice(), closed: h.closed, turn: h.turn },
        ]),
      );
      const [l, r] = hands;
      const index = steps.length;
      steps.push({
        t_s: (index + 1) / rate,
        input,
        action: {
          q_cmd: hands.flatMap((h) => h.next),
          grip_cmd: hands.map((h) => h.width),
          yaw_rad: hands.map((h) => h.yaw),
          tcp_target_l: xyz(l.target),
          tcp_target_r: xyz(r.target),
        },
        obs: {
          body_qpos: reading.whole.body,
          q_meas: indices.map((i) => reading.whole.body[7 + i]),
          tcp_l: l.xyz,
          tcp_r: r.xyz,
          gap_l: l.gap,
          gap_r: r.gap,
          contacts: hands.map((h) => h.contacts),
          objects: objects
            .filter((o) => o.kind !== "tray")
            .map((o) => {
              const [x, y, z, w] = o.rotation;
              return {
                id: o.id,
                xyz_m: xyz({ ...o, y: o.y + o.h / 2 }),
                quat: [x, -z, y, w],
              };
            }),
        },
      });
      if (capture && steps.length % 10 === 0) {
        const { image, calibration } = capture(reading);
        meta.camera ??= calibration;
        frames_jpeg.push({ frame_index: index, calibration, image });
      }
      if (reading.fault) this.stop("interrupted");
      else if (steps.length >= 60 * rate) this.stop("limit");
    },
  };
}

export function exportEpisode(episode, hz = 100, instruction = "") {
  if (
    !episode?.steps.length ||
    episode.meta.status === "recording" ||
    ![20, 50, 100].includes(hz)
  )
    throw Error("Invalid episode export");
  const stride = rate / hz;
  // Retain all inputs for physics replay, even for a decimated training set.
  const steps = episode.steps.filter((_, i) => (i + 1) % stride === 0);
  if (steps.at(-1) !== episode.steps.at(-1)) steps.push(episode.steps.at(-1));
  return {
    ...episode,
    meta: { ...episode.meta, instruction, rate_hz: hz, control_hz: rate },
    steps,
    ...(stride > 1 ? { inputs_100hz: episode.steps.map((s) => s.input) } : {}),
    frames_jpeg: episode.frames_jpeg.map((f) => ({
      ...f,
      frame_index: Math.floor(f.frame_index / stride),
    })),
  };
}

// Play the measured trajectory without re-integrating or mutating the live scene.
export function recordedPlayback(episode, objects) {
  const { steps, meta } = episode;
  const hands = structuredClone(meta.initial.hands);
  const free = objects.filter((o) => o.kind !== "tray");
  let time = 0,
    index = -1;
  return {
    hands,
    ready: true,
    replaying: true,
    recording: { active: false, stop() {} },
    get finished() {
      return index === steps.length - 1;
    },
    get progress() {
      return time;
    },
    advance(seconds) {
      time = Math.min(time + seconds, steps.at(-1).t_s);
      while (index + 1 < steps.length && steps[index + 1].t_s <= time + 1e-8)
        index++;
      if (index < 0)
        return {
          whole: {
            body: meta.initial.plant.qpos.slice(0, 7 + jointNames.length),
          },
        };
      const { obs, input } = steps[index];
      hands.forEach((h, i) => {
        h.closed = input[sides[i]].closed;
        h.contacts = obs.contacts[i];
        h.xyz = i ? obs.tcp_r : obs.tcp_l;
        h.gap = i ? obs.gap_r : obs.gap_l;
      });
      obs.objects.forEach(({ xyz_m, quat }, i) => {
        const [x, y, z, w] = quat;
        Object.assign(free[i], {
          x: xyz_m[0] / 0.3,
          y: xyz_m[2] / 0.3 - free[i].h / 2,
          z: -xyz_m[1] / 0.3,
          rotation: [x, z, -y, w],
        });
      });
      return { whole: { body: obs.body_qpos } };
    },
    dispose() {},
  };
}
