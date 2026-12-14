import { measureCube } from "./cube.js";
export const vector = (v) =>
  Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
export function resolveLandmarks(frame, entries, previous = {}) {
  // Echoing the observation's {name: [x,y,z]} map is equivalent to
  // an array of named positions. Apply exactly the same checks below.
  if (entries && typeof entries === "object" && !Array.isArray(entries))
    entries = Object.entries(entries).map(([name, xyz_m]) => ({ name, xyz_m }));
  if (!Array.isArray(entries) || entries.length > 32)
    throw Error(
      "landmarks 应为最多 32 个 {name,xyz_m} 或 {name,px} 元素的数组",
    );
  const refs = { ...previous };
  for (const item of entries) {
    const {
      name,
      xyz_m,
      px,
      surface_m,
      offset_m = [0, 0, 0],
      measure,
    } = item ?? {};
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 48 ||
      name in Object.prototype ||
      ["previous", "home", "current"].includes(name) ||
      !vector(offset_m)
    )
      throw Error("地标名称或偏移无效");
    let point = xyz_m;
    if (px !== undefined) {
      if (!frame || xyz_m !== undefined)
        throw Error("像素测量需要当前相机帧，请勿同时指定世界坐标");
      if (measure === "cube") {
        const {
          origin_m: [cx, cy, cz],
          size_px,
        } = frame.calibration;
        const {
          planeCenter: [x, y],
          height,
        } = measureCube(
          frame.pixels(),
          px,
          frame.unproject,
          cz,
          !!frame.assistance,
          size_px,
        );
        point = [
          x + ((cx - x) * height) / cz,
          y + ((cy - y) * height) / cz,
          height / 2,
        ];
      } else {
        if (measure !== undefined)
          throw Error("未知测量方式，请使用 px 与表面高度");
        point = frame.unproject(px, surface_m);
      }
    }
    if (!vector(point)) throw Error("请给出有效的三维地标");
    refs[name] = point.map((x, i) => +(x + offset_m[i]).toFixed(6));
  }
  if (Object.keys(refs).length > 64) throw Error("地标数量超限，请复用名称");
  return refs;
}
