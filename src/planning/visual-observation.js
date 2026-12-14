// Even a caller that accidentally passes a full physics reading must not
// expose the score, object state or contact labels in the visual channel.
function select(source, keys) {
  if (!source) return;
  return Object.fromEntries(
    keys.filter((k) => Object.hasOwn(source, k)).map((k) => [k, source[k]]),
  );
}
const sensorKeys = [
  "pan_deg",
  "tilt_deg",
  "arm",
  "measured_arm",
  "posture",
  "tcp_xyz_m",
  "commanded_xyz_m",
  "gap_mm",
  "commanded_gap_mm",
  "contacts",
  "joints",
  "base",
  "parked",
];
export function robotObservation({ robot: capabilities, sensors }) {
  const robot = select(capabilities, [
    "robot",
    "arms",
    "postures",
    "can_dock",
    "can_switch_arm",
    "forward_arms",
    "shared_ik",
    "camera",
    "look_limits_deg",
    "actions",
    "max_points",
    "max_path_s",
    "simulation_step_s",
  ]);
  return { robot, sensors: select(sensors, sensorKeys) };
}
