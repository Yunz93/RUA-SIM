import * as T from "three";
import { robots as data } from "./catalog.js";
const V = (...args) => new T.Vector3(...args),
  rad = 180 / Math.PI;
// Two-link analytic IK. A swivel around the base-to-wrist axis models a redundant elbow.
export function solve(k, b, p) {
  const { L, R } = data[k],
    a = V(b[0], 0.47, b[1]),
    c = V(p.x, p.y + 0.68, p.z),
    dir = c.clone().sub(a),
    len = dir.length(),
    unit = dir.clone().normalize(),
    side = V(-unit.z, 0, unit.x).normalize();
  const l = (len * len + L * L - R * R) / (2 * len),
    h = Math.sqrt(Math.max(0, L * L - l * l)),
    twist = data[k].twist ?? 0;
  const shoulderNormal = side
    .clone()
    .cross(unit)
    .normalize()
    .applyAxisAngle(unit, twist);
  const elbow = a
    .clone()
    .addScaledVector(unit, l)
    .addScaledVector(shoulderNormal, h);
  const normal = unit.clone().cross(shoulderNormal).normalize();
  const joint = Math.acos(
    T.MathUtils.clamp((len * len - L * L - R * R) / (2 * L * R), -1, 1),
  );
  const angles = [
    Math.atan2(dir.z, dir.x) * rad,
    Math.asin(T.MathUtils.clamp((elbow.y - a.y) / L, -1, 1)) * rad,
    joint * rad,
    0,
    Math.acos(T.MathUtils.clamp((elbow.y - c.y) / R, -1, 1)) * rad,
    -Math.atan2(dir.z, dir.x) * rad,
  ];
  if (twist) angles.splice(2, 0, twist * rad);
  return {
    a,
    c,
    elbow,
    normal,
    angles,
    valid: len < L + R - 0.018 && len > Math.abs(L - R) + 0.15,
  };
}
