import { Euler, Quaternion } from "three";
import { PathError } from "./servo.js";
const rad = Math.PI / 180;
export const identity = [0, 0, 0, 1];
export function waypointRotation(wp, mode, previous) {
  const { yaw_deg: y, rpy_deg: r } = wp;
  if (y === undefined && r === undefined) return previous;
  if (
    (y !== undefined && r !== undefined) ||
    (y !== undefined && !Number.isFinite(y)) ||
    (r !== undefined &&
      (!Array.isArray(r) || r.length !== 3 || !r.every(Number.isFinite)))
  )
    throw new PathError("Specify yaw_deg or rpy_deg [roll,pitch,yaw]", 0);
  if (!mode || mode === "fixed" || (mode === "yaw" && r && (r[0] || r[1])))
    throw new PathError("Unsupported tool orientation", 0);
  const [roll, pitch, yaw] = r ?? [0, 0, y];
  return new Quaternion()
    .setFromEuler(new Euler(roll * rad, pitch * rad, yaw * rad, "ZYX"))
    .toArray();
}
export function interpolateRotation(start, end, u) {
  if (!end || start === end) return end;
  return new Quaternion()
    .fromArray(start ?? identity)
    .slerp(new Quaternion().fromArray(end), u)
    .toArray();
}
export function rpy(q) {
  const e = new Euler().setFromQuaternion(q, "ZYX");
  return [e.x, e.y, e.z].map((v) => +(v / rad).toFixed(3));
}
