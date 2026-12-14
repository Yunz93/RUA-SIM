import * as T from "three";
import geo from "../../assets/g2/meshes.json" with { type: "json" };
import { ConvexGeometry } from "three/addons/geometries/ConvexGeometry.js";
import { tree, links, jointNames, collisionMeshes } from "../simulation/g2.js";
const decode = (str, type) =>
  new type(Uint8Array.from(atob(str), (x) => x.charCodeAt(0)).buffer);
export function g2View() {
  const root = new T.Group();
  root.userData.id = "robot";
  root.scale.setScalar(1 / 0.3);
  const materials = Object.fromEntries(
    Object.entries({
      dark: 0x202422,
      gray: 0x515653,
      white: 0xd7d9d6,
      orange: 0xe76c15,
    }).map(([k, color]) => [
      k,
      new T.MeshStandardMaterial({
        color,
        roughness: 0.42,
        metalness: 0.24,
        side: T.DoubleSide,
      }),
    ]),
  );
  const meshes = {};
  for (const [id, data] of Object.entries(geo)) {
    meshes[id] = data.map(([tone, p, f]) => {
      const g = new T.BufferGeometry();
      g.setAttribute(
        "position",
        new T.BufferAttribute(
          Float32Array.from(decode(p, Int16Array), (x) => x / 20000),
          3,
        ),
      );
      g.setIndex(new T.BufferAttribute(decode(f, Uint16Array), 1));
      g.computeVertexNormals();
      return new T.Mesh(g, materials[tone]);
    });
  }
  const nodes = {};
  for (const [name, link] of Object.entries(links)) {
    const node = (nodes[name] = new T.Group());
    for (const m of meshes[link.mesh] || []) {
      const o = m.clone();
      o.castShadow = o.receiveShadow = true;
      node.add(o);
    }
  }
  root.add(nodes.base_link);
  const pivots = [];
  for (const j of tree) {
    const child = nodes[j.child];
    nodes[j.parent].add(child);
    child.position.copy(j.offset);
    child.quaternion.copy(j.rotation);
    if (j.type !== "fixed")
      pivots.push({ child, j, index: jointNames.indexOf(j.name) + 7 });
  }
  // All geometry is in link-local metres, using the same half sizes as MJCF.
  let shells;
  function collisions(enabled) {
    if (enabled && !shells) {
      shells = [];
      const cache = new Map();
      const mat = new T.MeshStandardMaterial({
        color: 0xf88a36,
        roughness: 0.7,
        metalness: 0.08,
      });
      for (const [name, link] of Object.entries(links)) {
        for (const c of link.collisions) {
          const key = c.mesh || c.type + c.size.join(",");
          if (!cache.has(key)) {
            let g;
            if (c.type === "mesh") {
              const { vertices } = collisionMeshes.find((m) => m.id === c.mesh);
              const points = [];
              for (let i = 0; i < vertices.length; i += 3)
                points.push(new T.Vector3().fromArray(vertices, i));
              g = new ConvexGeometry(points);
            } else if (c.type === "sphere")
              g = new T.SphereGeometry(c.size[0], 24, 16);
            else if (c.type === "cylinder")
              g = new T.CylinderGeometry(
                c.size[0],
                c.size[0],
                2 * c.size[1],
                32,
              ).rotateX(Math.PI / 2);
            else g = new T.BoxGeometry(...c.size.map((n) => 2 * n));
            cache.set(key, g);
          }
          const mesh = new T.Mesh(cache.get(key), mat);
          mesh.position.fromArray(c.pos);
          mesh.quaternion.fromArray(c.quat);
          nodes[name].add(mesh);
          shells.push(mesh);
        }
      }
    }
    for (const mesh of shells || []) mesh.visible = enabled;
    for (const m of Object.values(materials)) {
      m.transparent = enabled;
      m.opacity = enabled ? 0.105 : 1;
      m.depthWrite = !enabled;
      m.needsUpdate = true;
    }
    return shells?.length || 0;
  }
  const delta = new T.Quaternion();
  return {
    root,
    head: nodes.head_link3,
    collisions,
    pose(q) {
      root.position.set(q[0], q[1], q[2]).divideScalar(0.3);
      root.quaternion.set(q[4], q[5], q[6], q[3]);
      for (const { child, j, index } of pivots)
        child.quaternion
          .copy(j.rotation)
          .multiply(delta.setFromAxisAngle(j.axis, q[index]));
    },
  };
}
