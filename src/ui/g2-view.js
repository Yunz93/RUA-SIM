import * as T from "three";
import geo from "../../assets/g2/meshes.json" with { type: "json" };
import { ConvexGeometry } from "three/addons/geometries/ConvexGeometry.js";
import { tree, links, jointNames, collisionMeshes } from "../simulation/g2.js";

function decode(str, Type) {
  const bin = atob(str);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Type(bytes.buffer);
}

// Module-level shared geometry caches avoid re-decoding 1.1 MB of meshes
// and rebuilding convex hulls on every robot switch or inspector open.
let visualGeoCache = null;
const collisionGeoCache = new Map();
const collisionEdgeCache = new Map();

function getVisualGeos() {
  if (visualGeoCache) return visualGeoCache;
  visualGeoCache = {};
  for (const [id, data] of Object.entries(geo)) {
    visualGeoCache[id] = data.map(([tone, p, f]) => {
      const g = new T.BufferGeometry();
      const raw = decode(p, Int16Array);
      const pos = new Float32Array(raw.length);
      for (let i = 0; i < raw.length; i++) pos[i] = raw[i] / 20000;
      g.setAttribute("position", new T.BufferAttribute(pos, 3));
      g.setIndex(new T.BufferAttribute(decode(f, Uint16Array), 1));
      g.computeVertexNormals();
      g.userData.shared = true;
      return { tone, geometry: g };
    });
  }
  return visualGeoCache;
}

function collisionRegion(name) {
  if (name.startsWith("gripper_")) return "gripper";
  if (name.startsWith("arm_l_")) return "armL";
  if (name.startsWith("arm_r_")) return "armR";
  if (name.startsWith("chassis") || name === "base_link") return "base";
  return "torso";
}

function getCollisionGeometry(c) {
  const key = c.mesh || c.type + ":" + c.size.join(",");
  if (!collisionGeoCache.has(key)) {
    let g;
    if (c.type === "mesh") {
      const { vertices } = collisionMeshes.find((m) => m.id === c.mesh);
      const points = [];
      for (let i = 0; i < vertices.length; i += 3)
        points.push(new T.Vector3().fromArray(vertices, i));
      g = new ConvexGeometry(points);
    } else if (c.type === "sphere") {
      g = new T.SphereGeometry(c.size[0], 24, 16);
    } else if (c.type === "cylinder") {
      g = new T.CylinderGeometry(
        c.size[0],
        c.size[0],
        2 * c.size[1],
        32,
      ).rotateX(Math.PI / 2);
    } else {
      g = new T.BoxGeometry(...c.size.map((n) => 2 * n));
    }
    g.userData.shared = true;
    collisionGeoCache.set(key, g);
    const edges = new T.EdgesGeometry(g, 28);
    edges.userData.shared = true;
    collisionEdgeCache.set(key, edges);
  }
  return {
    geometry: collisionGeoCache.get(key),
    edges: collisionEdgeCache.get(key),
  };
}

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
  const visualGeos = getVisualGeos();
  const nodes = {};
  for (const [name, link] of Object.entries(links)) {
    const node = (nodes[name] = new T.Group());
    for (const { tone, geometry } of visualGeos[link.mesh] || []) {
      const o = new T.Mesh(geometry, materials[tone]);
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
  let shells, shellMaterials, edgeMaterial;
  function collisions(enabled) {
    if (enabled && !shells) {
      shells = [];
      shellMaterials = Object.fromEntries(
        Object.entries({
          base: 0xd97d2b,
          torso: 0xf48c36,
          armL: 0xeb6e44,
          armR: 0xf0a038,
          gripper: 0xd84f32,
        }).map(([region, color]) => [
          region,
          new T.MeshStandardMaterial({
            color,
            roughness: 0.68,
            metalness: 0.08,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
          }),
        ]),
      );
      edgeMaterial = new T.LineBasicMaterial({
        color: 0x6f2d08,
        transparent: true,
        opacity: 0.36,
      });
      for (const [name, link] of Object.entries(links)) {
        const regionMat = shellMaterials[collisionRegion(name)];
        for (const c of link.collisions) {
          const { geometry, edges } = getCollisionGeometry(c);
          const mesh = new T.Mesh(geometry, regionMat);
          mesh.position.fromArray(c.pos);
          mesh.quaternion.fromArray(c.quat);
          const wire = new T.LineSegments(edges, edgeMaterial);
          mesh.add(wire);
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
    dispose() {
      root.removeFromParent();
      for (const m of Object.values(materials)) m.dispose();
      if (shellMaterials)
        for (const m of Object.values(shellMaterials)) m.dispose();
      edgeMaterial?.dispose();
    },
  };
}
