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
  "tcp_rpy_deg",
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
    "orientation_control",
    "can_bimanual",
    "forward_arms",
    "shared_ik",
    "camera",
    "look_limits_deg",
    "actions",
    "max_points",
    "max_path_s",
    "simulation_step_s",
  ]);
  const safe = select(sensors, sensorKeys);
  if (sensors?.arms)
    safe.arms = Object.fromEntries(
      ["left_arm", "right_arm"].map((id) => [
        id,
        select(sensors.arms[id], sensorKeys),
      ]),
    );
  return { robot, sensors: safe };
}
