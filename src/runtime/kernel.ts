// esbuild embeds the same artifact in the offline page and the physics worker.
// Node tools read the build output directly without a browser wrapper.
declare const __RUA_MOTION__: string;
declare const process: {
  getBuiltinModule(name: string): {
    readFileSync(url: URL): Uint8Array<ArrayBuffer>;
  };
};
const bytes =
  typeof __RUA_MOTION__ === "string"
    ? Uint8Array.from(atob(__RUA_MOTION__), (c) => c.charCodeAt(0))
    : process
        .getBuiltinModule("node:fs")
        .readFileSync(
          new URL(
            "../../core/target/wasm32-unknown-unknown/release/rua_motion.wasm",
            import.meta.url,
          ),
        );
const core = new WebAssembly.Instance(new WebAssembly.Module(bytes))
  .exports as {
  memory: WebAssembly.Memory;
  buffer: (length: number) => number;
  solve: (links: number, axes: number) => number;
  solve_pose: (links: number, axes: number, yawOnly: boolean) => number;
  velocity: (n: number, seconds: number, first: boolean) => number;
  frame_buffer: () => number;
  analyze_depth: (near: number, far: number) => number;
  check_joints: (axes: number) => number;
  expand: (length: number) => number;
};
// Views are valid until the next synchronous call. Only return owned copies.
function scratch(size: number) {
  const address = core.buffer(size);
  if (!address) throw new RangeError("Motion kernel buffer size");
  return new Float64Array(core.memory.buffer, address, size);
}
interface Vector {
  x: number;
  y: number;
  z: number;
}
interface Joint {
  type: string;
  min: number;
  max: number;
}
interface Link extends Joint {
  offset: Vector;
  rotation: Vector & { w: number };
  axis: Vector;
}
const chains = new WeakMap<Link[], Float64Array>();
function encode(chain: Link[]) {
  const result = new Float64Array(13 * chain.length);
  chain.forEach(({ type, offset: p, rotation: r, axis: a, min, max }, i) => {
    result.set(
      [
        type === "fixed" ? 0 : type === "prismatic" ? 2 : 1,
        p.x,
        p.y,
        p.z,
        r.x,
        r.y,
        r.z,
        r.w,
        a?.x ?? 0,
        a?.y ?? 0,
        a?.z ?? 0,
        min ?? 0,
        max ?? 0,
      ],
      i * 13,
    );
  });
  chains.set(chain, result);
  return result;
}
export function inverse(
  chain: Link[],
  active: Joint[],
  tcp: Vector,
  goal: Vector,
  seed: number[],
  targetQuat?: [number, number, number, number],
  yawOnly = false,
) {
  if (active.length !== seed.length) return null;
  const links = chains.get(chain) ?? encode(chain);
  const n = links.length;
  const at = n + (targetQuat ? 10 : 6);
  const b = scratch(at + seed.length);
  b.set(links);
  b.set([tcp.x, tcp.y, tcp.z, goal.x, goal.y, goal.z], n);
  if (targetQuat) b.set(targetQuat, n + 6);
  b.set(seed, at);
  return (
    targetQuat
      ? core.solve_pose(chain.length, seed.length, yawOnly)
      : core.solve(chain.length, seed.length)
  )
    ? Array.from(b.subarray(at))
    : null;
}
export function invalidAxis(active: Joint[], q: number[]) {
  const b = scratch(active.length * 3);
  for (const [i, j] of active.entries()) {
    b[i * 2] = j.type === "continuous" ? -Infinity : j.min;
    b[i * 2 + 1] = j.type === "continuous" ? Infinity : j.max;
  }
  for (let i = 0; i < q.length; i++) {
    if (typeof q[i] !== "number") return i;
    b[active.length * 2 + i] = q[i];
  }
  return core.check_joints(active.length) - 1;
}
export function expandServo(packet: Float64Array) {
  const b = scratch(Math.max(packet.length, 150 * 256));
  b.set(packet);
  const address = b.byteOffset;
  const count = core.expand(packet.length);
  if (!count) throw new RangeError("Invalid servo packet");
  // The allocator may have grown linear memory during expansion.
  return new Float64Array(core.memory.buffer, address, count).slice();
}

export function speedViolation(
  active: (Joint & { velocity: number; name: string })[],
  from: number[],
  to: number[],
  dt: number,
  first: boolean,
) {
  const n = active.length;
  const b = scratch(n * 3);
  b.set(from);
  b.set(to, n);
  for (let i = 0; i < n; i++) b[n * 2 + i] = active[i].velocity;
  const i = core.velocity(n, dt, first) - 1;
  if (i < 0) return null;
  const j = active[i];
  return {
    ratio: b[0],
    joint: j.name,
    required_velocity: Math.abs(to[i] - from[i]) / dt,
    max_velocity: j.velocity,
    unit: j.type === "prismatic" ? "m/s" : "rad/s",
  };
}

export const cameraWidth = 640,
  cameraHeight = 480;
export function analyzeDepth(
  rgb: Uint8ClampedArray,
  packed: Uint8Array,
  near: number,
  far: number,
) {
  const n = cameraWidth * cameraHeight;
  if (rgb.length !== 4 * n || packed.length !== 4 * n)
    throw RangeError("Invalid RGB-D frame dimensions");
  const address = core.frame_buffer();
  const bytes = new Uint8Array(core.memory.buffer, address, n * 8);
  bytes.set(rgb);
  bytes.set(packed, 4 * n);
  const count = core.analyze_depth(near, far);
  const depth = new Uint16Array(core.memory.buffer, address, n).slice();
  const rows = new Uint32Array(core.memory.buffer, address + 2 * n, count * 6);
  const regions = Array.from({ length: count }, (_, i) => {
    const [left, top, right, bottom, label, area_px] = rows.subarray(
      6 * i,
      6 * i + 6,
    );
    return {
      bbox_px: [left, top, right, bottom],
      tone: ["", "warm", "blue", "green", "gray"][label],
      area_px,
    };
  });
  return { depth, regions };
}
