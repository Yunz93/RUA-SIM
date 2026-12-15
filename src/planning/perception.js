import {
  analyzeDepth,
  cameraWidth as W,
  cameraHeight as H,
} from "../runtime/kernel.ts";
import * as T from "three";
export const perceptions = {
  vision: "纯视觉自主",
  assisted: "视觉辅助 · RGB-D",
  truth: "仿真真值",
};
const round = (x) => +x.toFixed(6);
const world = (v) => [v.x, -v.z, v.y].map(round);

// Read only the rendered RGB and optical depth buffers. No scene queries or
// object metadata are available to the image processing code.
function assistance({ depth, regions }, unproject) {
  const grid = [];
  for (let y = 12; y < H; y += 24) {
    const row = [];
    for (let x = 12; x < W; x += 24) row.push(depth[y * W + x]);
    grid.push(row);
  }
  return {
    depth_mm: grid,
    grid_start_px: [12, 12],
    grid_stride_px: 24,
    regions: regions.map(({ bbox_px, tone, area_px }) => {
      const [l, t, r, b] = bbox_px;
      const pixel = [Math.round((l + r) / 2), Math.round((t + b) / 2)];
      return { bbox_px, tone, surface_m: unproject(pixel, undefined), area_px };
    }),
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
  let frame;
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
    if (assisted) {
      scene.overrideMaterial = material;
      target.texture.colorSpace = T.NoColorSpace;
      target.dispose();
      read();
      frame = analyzeDepth(rgb, pixels, camera.near, camera.far);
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
      : frame?.depth[Math.floor(y) * W + Math.floor(x)] / 1000;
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
    ...(assisted ? { assistance: assistance(frame, unproject) } : {}),
  };
}
