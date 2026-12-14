import * as T from "three";
export const perceptions = {
  vision: "纯视觉自主",
  assisted: "视觉辅助 · RGB-D",
  truth: "仿真真值",
};
const W = 640,
  H = 480;
const round = (x) => +x.toFixed(6);
const world = (v) => [v.x, -v.z, v.y].map(round);

// Read only the rendered RGB and optical depth buffers. No scene queries or
// object metadata are available to the image processing code.
function regions(rgb, depth, unproject) {
  const tags = new Uint8Array(W * H);
  const grid = [];
  for (let y = 0; y < H; y++) {
    const row = [];
    for (let x = 0; x < W; x++) {
      const i = y * W + x,
        d = depth[i];
      if (y % 24 === 12 && x % 24 === 12) row.push(d);
      if (!d || d > 2000) continue;
      const r = rgb[i * 4],
        g = rgb[i * 4 + 1],
        b = rgb[i * 4 + 2];
      const max = Math.max(r, g, b),
        min = Math.min(r, g, b);
      if (max - min > 36) tags[i] = r === max ? 1 : b === max ? 2 : 3;
      else if (max > 70 && max < 200) tags[i] = 4;
    }
    if (row.length) grid.push(row);
  }
  const blobs = [];
  for (let i = 0; i < tags.length; i++) {
    const label = tags[i];
    if (!label) continue;
    const stack = [i];
    tags[i] = 0;
    let left = W,
      right = 0,
      top = H,
      bottom = 0;
    for (let k = 0; k < stack.length; k++) {
      const n = stack[k],
        x = n % W,
        y = Math.floor(n / W);
      left = Math.min(x, left);
      right = Math.max(x, right);
      top = Math.min(y, top);
      bottom = Math.max(y, bottom);
      for (const j of [x ? n - 1 : -1, x < W - 1 ? n + 1 : -1, n - W, n + W]) {
        if (tags[j] === label && Math.abs(depth[j] - depth[n]) < 32) {
          tags[j] = 0;
          stack.push(j);
        }
      }
    }
    if (stack.length < 60 || right - left < 6 || bottom - top < 6) continue;
    const u = Math.round((left + right) / 2),
      v = Math.round((top + bottom) / 2);
    const z = depth[v * W + u];
    if (z)
      blobs.push({
        bbox_px: [left, top, right, bottom],
        tone: ["", "warm", "blue", "green", "gray"][label],
        surface_m: unproject([u, v], undefined),
        area_px: stack.length,
      });
  }
  return {
    depth_mm: grid,
    grid_start_px: [12, 12],
    grid_stride_px: 24,
    regions: blobs.sort((a, b) => b.area_px - a.area_px).slice(0, 24),
  };
}
export function photograph(renderer, scene, cam, assisted) {
  const camera = cam.clone();
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  const target = new T.WebGLRenderTarget(W, H, {
    colorSpace: T.SRGBColorSpace,
  });
  const pixels = new Uint8Array(W * H * 4),
    rgb = new Uint8ClampedArray(pixels.length);
  const saved = renderer.getRenderTarget(),
    override = scene.overrideMaterial;
  const depth = assisted ? new Uint16Array(W * H) : null;
  const material = assisted
    ? new T.MeshDepthMaterial({
        depthPacking: T.RGBADepthPacking,
        side: T.DoubleSide,
      })
    : null;
  function read() {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, W, H, pixels);
  }
  try {
    read();
    for (let y = 0; y < H; y++)
      rgb.set(pixels.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    if (depth) {
      scene.overrideMaterial = material;
      target.texture.colorSpace = T.NoColorSpace;
      target.dispose();
      read();
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = ((H - y - 1) * W + x) * 4;
          const z =
            (pixels[i] +
              (pixels[i + 1] + (pixels[i + 2] + pixels[i + 3] / 255) / 256) /
                256) /
            256;
          const mm =
            (300 * camera.near * camera.far) /
            (camera.far - z * (camera.far - camera.near));
          depth[y * W + x] = mm < 5000 ? Math.round(mm) : 0;
        }
    }
  } finally {
    renderer.setRenderTarget(saved);
    scene.overrideMaterial = override;
    target.dispose();
    material?.dispose();
  }
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.getContext("2d").putImageData(new ImageData(rgb, W, H), 0, 0);
  const f = (H / 2) * camera.projectionMatrix.elements[5];
  const origin = camera.position.clone().multiplyScalar(0.3);
  const axis = (x, y, z) =>
    new T.Vector3(x, y, z).applyQuaternion(camera.quaternion);
  const right = axis(1, 0, 0),
    down = axis(0, -1, 0),
    forward = axis(0, 0, -1);
  function unproject(px, height) {
    if (
      !Array.isArray(px) ||
      px.length !== 2 ||
      !px.every(Number.isFinite) ||
      px[0] < 0 ||
      px[0] >= W ||
      px[1] < 0 ||
      px[1] >= H
    )
      throw Error("像素坐标超出当前相机画面");
    const [x, y] = px;
    const ray = forward
      .clone()
      .addScaledVector(right, (x + 0.5 - W / 2) / f)
      .addScaledVector(down, (y + 0.5 - H / 2) / f);
    const d = Number.isFinite(height)
      ? (height - origin.y) / ray.y
      : depth?.[Math.floor(y) * W + Math.floor(x)] / 1000;
    if (!(d > 0 && d < 5))
      throw Error("请指定可见像素和估计表面高度，或换角度观察");
    return world(origin.clone().addScaledVector(ray, d));
  }
  return {
    image: canvas.toDataURL("image/jpeg", 0.89),
    unproject,
    // Pixel access stays local. Only the encoded frame goes to a provider.
    pixels: () => rgb,
    calibration: {
      size_px: [W, H],
      focal_px: round(f),
      principal_px: [(W - 1) / 2, (H - 1) / 2],
      origin_m: world(origin),
      right: world(right),
      down: world(down),
      forward: world(forward),
    },
    ...(assisted ? { assistance: regions(rgb, depth, unproject) } : {}),
  };
}
