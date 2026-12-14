// A model may mark the visible front face or the boundary with the table.
// Search around its pixel, never across the scene. The renderer supplies
// uncompressed RGB and, only in assisted mode, optical depth.
export function measureCube(
  rgb,
  px,
  unproject,
  cameraZ,
  assisted,
  [W, H] = [640, 480],
) {
  unproject(px, 0);
  const [u, v] = px.map(Math.floor);
  const coreTolerance = 15;
  const tried = new Uint8Array(W * H);
  const seen = new Uint16Array(W * H);
  let pass = 0;
  const depthAt = (i) => {
    try {
      return unproject([i % W, Math.floor(i / W)])[2];
    } catch {
      // Invalid depth at a silhouette is outside the patch.
      return NaN;
    }
  };
  function region(seed, tolerance, limit = 20000) {
    const z = assisted ? depthAt(seed) : undefined;
    if (assisted && !(z > 0 && z < cameraZ)) return;
    const queue = [seed];
    seen[seed] = ++pass;
    let left = W,
      right = 0,
      top = H,
      bottom = 0;
    for (let i = 0; i < queue.length; i++) {
      const n = queue[i],
        x = n % W,
        y = Math.floor(n / W);
      if (tolerance === coreTolerance) tried[n] = 1;
      if (!x || !y || x === W - 1 || y === H - 1 || queue.length > limit)
        return;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      for (const j of [n - 1, n + 1, n - W, n + W]) {
        if (seen[j] === pass) continue;
        seen[j] = pass;
        if (
          assisted
            ? Math.abs(depthAt(j) - z) <= 0.0015
            : Math.abs(rgb[4 * j] - rgb[4 * seed]) <= tolerance &&
              Math.abs(rgb[4 * j + 1] - rgb[4 * seed + 1]) <= tolerance &&
              Math.abs(rgb[4 * j + 2] - rgb[4 * seed + 2]) <= tolerance
        )
          queue.push(j);
      }
    }
    const count = queue.length;
    if (count < 60) return;
    const w = right - left + 1,
      h = bottom - top + 1;
    // Allow selection a short distance below the top, on the front face.
    // Reject distant regions and patches that wrap around a different object.
    const dx = (u - (left + right) / 2) / w,
      dy = (v - (top + bottom) / 2) / h;
    const mid =
      Math.round((top + bottom) / 2) * W + Math.round((left + right) / 2);
    if (
      Math.abs(dx) > 0.75 ||
      dy < -0.72 ||
      dy > 1.12 ||
      count < 0.55 * w * h ||
      !queue.includes(mid)
    )
      return;
    let x = 0,
      y = 0,
      xx = 0,
      xy = 0,
      yy = 0;
    for (const n of queue) {
      const [a, b] = unproject([n % W, Math.floor(n / W)], 0);
      x += a;
      y += b;
      xx += a * a;
      xy += a * b;
      yy += b * b;
    }
    x /= count;
    y /= count;
    xx = xx / count - x * x;
    xy = xy / count - x * y;
    yy = yy / count - y * y;
    // A square has equal principal variances, each side²/12. The table
    // projection scales its side by cameraZ/(cameraZ-side).
    if (!(xx + yy > 0) || Math.hypot(xx - yy, 2 * xy) > 0.18 * (xx + yy))
      return;
    const side = Math.sqrt(6 * (xx + yy));
    const height = (side * cameraZ) / (cameraZ + side);
    if (assisted && Math.abs(z - height) > 0.12 * height) return;
    return {
      planeCenter: [x, y],
      height: assisted ? z : height,
      count,
      mid,
      distance: Math.hypot(dx, dy),
    };
  }
  const options = [];
  const step = Math.max(2, Math.round(Math.min(W, H) / 80));
  for (const dy of [0, -1, -2, -3, 1, 2]) {
    for (const dx of [0, -1, 1, -2, 2]) {
      const i = u + dx * step,
        j = v + dy * step;
      if (i < 0 || j < 0 || i >= W || j >= H) continue;
      const seed = j * W + i;
      if (tried[seed]) continue;
      const face = region(seed, coreTolerance);
      if (face) options.push(face);
    }
  }
  options.sort((a, b) => a.distance - b.distance);
  const best = options[0];
  if (!best) throw Error("选点附近未找到完整顶面，请重新定位或提供尺寸估计");
  // Two seeds on a bevel can fit the same face with a one-pixel shift.
  // Only distinct centres at similar distances make the selection ambiguous.
  if (
    options.some(
      (f) =>
        f.distance < best.distance + 0.12 &&
        Math.hypot(
          (f.mid % W) - (best.mid % W),
          Math.floor(f.mid / W) - Math.floor(best.mid / W),
        ) >
          0.25 * Math.sqrt(Math.min(best.count, f.count)),
    )
  )
    throw Error("选点靠近多个顶面，请重新定位到目标顶面中心");
  // Include shaded edge pixels only when they preserve the square fit
  // and stay close to the high-confidence core.
  let fit = best;
  if (!assisted) {
    for (const tolerance of [60, 30]) {
      const wider = region(best.mid, tolerance, best.count * 1.5);
      if (
        wider &&
        wider.count >= best.count &&
        wider.height <= best.height * 1.2
      ) {
        fit = wider;
        break;
      }
    }
  }
  return { planeCenter: fit.planeCenter, height: fit.height };
}
