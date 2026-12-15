import { tr, message } from "./i18n/index.js";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import g2XML from "../../assets/g2/G2.urdf";
import { g2View } from "./g2-view.js";
import {
  g2Source,
  tree,
  jointNames,
  links,
  g2Groups,
  parked,
} from "../simulation/g2.js";
import gantry from "../../assets/examples/EL-XYZ.urdf";
import sample from "../../assets/examples/EL-Reach.urdf";
import { bindRobot, chainTo } from "../simulation/control.js";
const $ = (id) => document.getElementById(id);
const kids = (e, n) => [...e.children].filter((x) => x.tagName === n);
const one = (e, n) => kids(e, n)[0];
const attr = (e, n) => e?.getAttribute(n)?.trim();
const need = (x, m) => {
  if (!x) throw Error(m);
  return x;
};
function numbers(str, n, positive = false) {
  const a = (str || "").split(/\s+/).map(Number);
  need(
    str &&
      a.length === n &&
      a.every((x) => Number.isFinite(x) && (!positive || x > 0)),
    "数值或尺寸无效：" + str,
  );
  return a;
}
function origin(g, e) {
  const o = one(e, "origin");
  g.position.fromArray(numbers(attr(o, "xyz") || "0 0 0", 3));
  g.rotation.set(...numbers(attr(o, "rpy") || "0 0 0", 3), "ZYX");
}
function visualColor(m) {
  const rgba = attr(m && one(m, "color"), "rgba");
  return rgba
    ? new T.Color().setRGB(...numbers(rgba, 4).slice(0, 3), T.SRGBColorSpace)
    : null;
}
async function shape(geometry, files) {
  const d = geometry?.firstElementChild;
  need(d, "缺少几何体");
  const num = (k) => numbers(attr(d, k), 1, true)[0];
  switch (d.tagName) {
    case "box":
      return new T.Mesh(
        new T.BoxGeometry(...numbers(attr(d, "size"), 3, true)),
      );
    case "sphere":
      return new T.Mesh(new T.SphereGeometry(num("radius"), 32, 20));
    case "cylinder":
      return new T.Mesh(
        new T.CylinderGeometry(
          num("radius"),
          num("radius"),
          num("length"),
          48,
        ).rotateX(Math.PI / 2),
      );
    case "mesh": {
      const name = attr(d, "filename")?.split(/[\\/]/).pop();
      const matched = files.filter((f) => f.name === name);
      need(matched.length === 1, "网格缺失或重名，请与 URDF 一并选择：" + name);
      const f = matched[0];
      need(/\.(stl|obj)$/i.test(name), "仅支持 STL、OBJ 网格：" + name);
      const part = /\.stl$/i.test(name)
        ? new T.Mesh(new STLLoader().parse(await f.arrayBuffer()))
        : new OBJLoader().parse(await f.text());
      part.scale.fromArray(numbers(attr(d, "scale") || "1 1 1", 3));
      return part;
    }
    default:
      throw Error("不支持的几何体：" + d.tagName);
  }
}
// Generic serial chains accept numeric URDF data only. File names and XML
// strings never become MJCF attributes.
function physicalLink(link) {
  const inertial = one(link, "inertial"),
    collisions = [];
  let body = null,
    skippedMeshes = 0;
  if (inertial) {
    const frame = new T.Group();
    origin(frame, inertial);
    const mass = numbers(attr(one(inertial, "mass"), "value"), 1, true)[0];
    const tensor = one(inertial, "inertia");
    const [a, b, c, x, y, z] = ["ixx", "iyy", "izz", "ixy", "ixz", "iyz"].map(
      (k) => numbers(attr(tensor, k), 1)[0],
    );
    const local = new T.Matrix3().set(a, x, y, x, b, z, y, z, c);
    need(a > 0 && a * b > x * x && local.determinant() > 0, "惯量矩阵必须正定");
    const rot = new T.Matrix3().setFromMatrix4(
      new T.Matrix4().makeRotationFromQuaternion(frame.quaternion),
    );
    const m = rot.clone().multiply(local).multiply(rot.transpose()).elements;
    body = {
      mass,
      com: frame.position.toArray(),
      inertia: [m[0], m[4], m[8], m[1], m[2], m[5]],
    };
  }
  for (const e of kids(link, "collision")) {
    const frame = new T.Group();
    origin(frame, e);
    const shape = one(e, "geometry")?.firstElementChild;
    need(shape, "碰撞体缺少几何形状");
    const type = shape.tagName;
    if (type === "mesh") {
      skippedMeshes++;
      continue;
    }
    need(["sphere", "cylinder", "box"].includes(type), "未知碰撞几何体");
    const size =
      type === "box"
        ? numbers(attr(shape, "size"), 3, true).map((v) => v / 2)
        : numbers(attr(shape, "radius"), 1, true);
    if (type === "cylinder")
      size.push(numbers(attr(shape, "length"), 1, true)[0] / 2);
    const { w, x, y, z } = frame.quaternion;
    collisions.push({
      type,
      size,
      pos: frame.position.toArray(),
      quat: [w, x, y, z],
    });
  }
  return { body, collisions, skippedMeshes };
}
export async function parseURDF(xml, files, root) {
  need(!/<!DOCTYPE|<!ENTITY/i.test(xml), "不支持带 DTD 的文档");
  const doc = new DOMParser().parseFromString(xml, "application/xml"),
    robot = doc.documentElement;
  need(
    !doc.querySelector("parsererror") && robot.tagName === "robot",
    "请选择有效的 URDF XML 文件",
  );
  const name = need(attr(robot, "name"), "机器人缺少名称");
  const links = new Map(),
    joints = [],
    parents = new Map(),
    materials = new Map();
  for (const m of kids(robot, "material"))
    materials.set(attr(m, "name"), visualColor(m));
  const nodes = kids(robot, "link");
  need(nodes.length && nodes.length <= 256, "需要 1～256 个连杆");
  for (const e of nodes) {
    const id = need(attr(e, "name"), "连杆缺少名称");
    need(!links.has(id), "连杆名称重复：" + id);
    const link = new T.Group();
    link.name = id;
    link.userData.physics = physicalLink(e);
    links.set(id, link);
    root.add(link);
    const visible = kids(e, "visual");
    for (const v of visible.length ? visible : kids(e, "collision")) {
      const g = new T.Group();
      link.add(g);
      origin(g, v);
      const part = await shape(one(v, "geometry"), files);
      const m = one(v, "material");
      const color =
        visualColor(m) ||
        materials.get(attr(m, "name")) ||
        new T.Color(0xb8bbb3);
      part.traverse((o) => {
        if (o.isMesh) {
          o.material = new T.MeshStandardMaterial({
            color,
            roughness: 0.46,
            metalness: 0.12,
            side: T.DoubleSide,
          });
        }
      });
      g.add(part);
    }
  }
  for (const e of kids(robot, "joint")) {
    const name = need(attr(e, "name"), "关节缺少名称"),
      type = attr(e, "type");
    need(!joints.some((j) => j.name === name), "关节重名：" + name);
    need(
      ["revolute", "prismatic", "fixed", "continuous"].includes(type),
      "暂不支持该关节类型：" + name,
    );
    const mimic = one(e, "mimic");
    const parent = attr(one(e, "parent"), "link"),
      child = attr(one(e, "child"), "link");
    need(
      links.has(parent) && links.has(child),
      "关节引用不存在的连杆：" + name,
    );
    need(!parents.has(child), "连杆存在多个父节点：" + child);
    parents.set(child, parent);
    for (let ancestor = parent; ancestor; ancestor = parents.get(ancestor))
      need(ancestor !== child, "运动链包含环路");
    const g = new T.Group(),
      pivot = new T.Group();
    origin(g, e);
    links.get(parent).add(g);
    g.add(pivot);
    pivot.add(links.get(child));
    const axis = new T.Vector3(
      ...numbers(attr(one(e, "axis"), "xyz") || "1 0 0", 3),
    );
    need(type === "fixed" || axis.length() > 1e-8, "关节轴为零：" + name);
    axis.normalize();
    let min = -Math.PI,
      max = Math.PI;
    if (type === "revolute" || type === "prismatic") {
      const limit = one(e, "limit");
      min =
        mimic && attr(limit, "lower") == null
          ? -Infinity
          : numbers(attr(limit, "lower"), 1)[0];
      max =
        mimic && attr(limit, "upper") == null
          ? Infinity
          : numbers(attr(limit, "upper"), 1)[0];
      need(min <= max, "关节上下限颠倒：" + name);
    }
    function set(value) {
      if (type === "prismatic") pivot.position.copy(axis).multiplyScalar(value);
      else if (type !== "fixed") pivot.quaternion.setFromAxisAngle(axis, value);
    }
    const initial = T.MathUtils.clamp(0, min, max);
    set(initial);
    const limit = one(e, "limit");
    const velocity = Number(
      attr(limit, "velocity") ?? (type === "prismatic" ? 1 : 4),
    );
    const effort = Number(attr(limit, "effort") ?? 35);
    need(
      [velocity, effort].every((x) => Number.isFinite(x) && x >= 0),
      "速度或力矩无效",
    );
    joints.push({
      physics: links.get(child).userData.physics,
      axis,
      offset: g.position.clone(),
      rotation: g.quaternion.clone(),
      velocity,
      effort,
      name,
      type,
      min,
      max,
      parent,
      child,
      initial,
      value: initial,
      set,
      ...(mimic && {
        mimic: need(attr(mimic, "joint"), "mimic 缺少驱动关节：" + name),
        ratio: numbers(attr(mimic, "multiplier") ?? "1", 1)[0],
        mimicOffset: numbers(attr(mimic, "offset") ?? "0", 1)[0],
      }),
    });
  }
  need(links.size === parents.size + 1, "模型需要且仅能有一个根连杆");
  configureMimics(joints);
  return { name, links, joints, root: root.children[0].name };
}

function configureMimics(joints) {
  const named = new Map(joints.map((j) => [j.name, j]));
  const visiting = new Set();
  function bind(j) {
    if (!j.mimic) return { joint: j, ratio: 1, offset: 0 };
    if (j.driver) return j.driver;
    need(!visiting.has(j), "mimic 联动存在循环：" + j.name);
    visiting.add(j);
    const parent = named.get(j.mimic);
    need(
      parent &&
        j.type !== "fixed" &&
        parent.type !== "fixed" &&
        (j.type === "prismatic") === (parent.type === "prismatic"),
      "mimic 驱动关节不存在或类型不匹配：" + j.name,
    );
    const upstream = bind(parent);
    const ratio = upstream.ratio * j.ratio;
    const offset = upstream.offset * j.ratio + j.mimicOffset;
    need(
      Number.isFinite(ratio) && Number.isFinite(offset),
      "mimic 参数无效：" + j.name,
    );
    visiting.delete(j);
    return (j.driver = { joint: upstream.joint, ratio, offset });
  }

  const groups = new Map();
  for (const follower of joints.filter((j) => j.mimic)) {
    const { joint, ratio, offset } = bind(follower);
    if (ratio) {
      const [a, b] = [
        (follower.min - offset) / ratio,
        (follower.max - offset) / ratio,
      ];
      joint.min = Math.max(joint.min, Math.min(a, b));
      joint.max = Math.min(joint.max, Math.max(a, b));
      joint.velocity = Math.min(
        joint.velocity,
        follower.velocity / Math.abs(ratio),
      );
      need(joint.min <= joint.max, "mimic 关节行程无交集：" + follower.name);
    } else
      need(
        follower.min <= offset && offset <= follower.max,
        "mimic 偏移超出关节行程：" + follower.name,
      );
    const group = groups.get(joint) ?? [];
    group.push(follower);
    groups.set(joint, group);
  }
  for (const [joint, followers] of groups) {
    const set = joint.set;
    joint.set = (value) => {
      joint.value = value;
      set(value);
      for (const j of followers) {
        j.value = j.driver.ratio * value + j.driver.offset;
        j.set(j.value);
      }
    };
    joint.initial = T.MathUtils.clamp(joint.initial, joint.min, joint.max);
    joint.set(joint.initial);
    for (const j of followers) j.initial = j.value;
  }
}
function dispose(root) {
  root.traverse((o) => {
    if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
    if (o.material) for (const m of [o.material].flat()) m.dispose();
  });
}
export async function createBinding(xml, files, config) {
  const root = new T.Group();
  try {
    const meta = await parseURDF(xml, files, root);
    const arm = bindRobot(meta, root, config);
    arm.name = meta.name;
    arm.xml = xml;
    arm.files = files.filter((f) => /\.(stl|obj)$/i.test(f.name));
    return arm;
  } catch (e) {
    dispose(root);
    throw e;
  }
}
export async function packRobot(arm) {
  const meshes = [];
  for (const f of arm.files) {
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = reject;
      reader.readAsDataURL(f);
    });
    meshes.push({ name: f.name, data });
  }
  return { xml: arm.xml, config: arm.config, meshes };
}
export async function unpackRobot({ xml, config, meshes }) {
  let total = xml.length;
  const files = meshes.map(({ name, data }) => {
    total += data.length * 0.75;
    need(total <= 64000005, "项目模型过大");
    return new File(
      [Uint8Array.from(atob(data), (c) => c.charCodeAt(0))],
      name,
    );
  });
  return createBinding(xml, files, config);
}
export function releaseRobot(arm) {
  if (arm) dispose(arm.root);
}
let current;
// The bundled DAE and STL caches are valid only for the bundled G2 source.
function inspectG2(root) {
  const view = g2View(),
    pose = parked(g2Groups());
  root.rotation.x = 0;
  root.add(view.root);
  view.pose(pose);
  const joints = tree.map((j) => {
    const index = jointNames.indexOf(j.name) + 7;
    const initial = j.type === "fixed" ? 0 : pose[index];
    return {
      ...j,
      initial,
      value: initial,
      min: j.type === "continuous" ? -Math.PI : j.min,
      max: j.type === "continuous" ? Math.PI : j.max,
      set(v) {
        pose[index] = v;
        for (const follower of joints.filter((c) => c.mimic === j.name)) {
          follower.value = v * follower.ratio + follower.mimicOffset;
          pose[7 + jointNames.indexOf(follower.name)] = follower.value;
        }
        view.pose(pose);
      },
    };
  });
  return {
    g2: true,
    name: g2Source.name,
    links: new Map(Object.entries(links)),
    root: "base_link",
    joints,
  };
}
export function inspectURDF(ic, download, onBind, bound, onG2) {
  const modal = $("inspector");
  modal.innerHTML =
    '<div class="between"><h3>' +
    tr("URDF 本体检查") +
    '</h3><div class="tools"><button data-action="help" data-v="robot" title="' +
    tr("使用帮助") +
    '">' +
    ic("help") +
    '</button><button id="closeInspector" aria-label="' +
    tr("关闭") +
    '">' +
    ic("x") +
    '</button></div></div><div class="inbar"><button class="primary" id="importURDF">' +
    tr("导入 URDF") +
    '</button><button id="useG2">' +
    tr("智元 G2") +
    '</button><button id="useSample">' +
    tr("旋转臂示例") +
    '</button><button id="useGantry">' +
    tr("直角坐标示例") +
    '</button><input type="file" hidden multiple id="urdfReader" accept=".xml,.urdf,.stl,.obj"><span class="minor">' +
    tr("请同时选择外部 STL / OBJ") +
    '</span></div><div id="urdfError" role="alert"></div><div id="inspectorGrid"><div id="miniView"><button id="refit" title="' +
    tr("恢复视角") +
    '">' +
    ic("focus") +
    '</button></div><div id="jointPane"></div></div><div class="inbar"><button id="exportMap">' +
    tr("导出关节配置") +
    '</button><button id="backJoints" hidden>' +
    tr("返回试动") +
    '</button><button class="primary" id="bind" disabled>' +
    tr("配置执行组 →") +
    "</button></div>";
  modal.showModal();
  const el = $("miniView"),
    pane = $("jointPane");
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(1.6, devicePixelRatio));
  el.appendChild(renderer.domElement);
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(35, 1, 0.001, 1000);
  scene.background = new T.Color(0xefefe9);
  const ctrl = new OrbitControls(cam, renderer.domElement);
  scene.add(new T.HemisphereLight(0xffffff, 0xbabab3, 1.8));
  const key = new T.DirectionalLight(0xfff9ea, 2.5);
  key.position.set(4, 7, 4);
  scene.add(key);
  const render = () => renderer.render(scene, cam);
  ctrl.addEventListener("change", render);
  const resize = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = el;
    if (w && h) {
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
      renderer.setSize(w, h);
      render();
    }
  });
  resize.observe(el);
  let active,
    grid,
    meta,
    token = 0;
  function fit() {
    const bb = new T.Box3().setFromObject(active);
    const size = bb.getSize(new T.Vector3()).length(),
      center = bb.getCenter(new T.Vector3());
    cam.position
      .set(0.52, 0.36, 1)
      .normalize()
      .multiplyScalar((size * 1.65) / Math.min(1, cam.aspect))
      .add(center);
    cam.near = size * 0.001;
    cam.far = size * 100;
    cam.updateProjectionMatrix();
    ctrl.target.copy(center);
    ctrl.update();
    render();
  }
  function mapping() {
    const old = bound?.xml === current[0] ? bound.config : null;
    const options = (id, list, value) => {
      const el = $(id);
      el.replaceChildren(
        ...list.map((name) => new Option(name || tr("虚拟指垫"), name)),
      );
      el.value = value;
    };
    const slides = meta.joints.filter((j) => j.type === "prismatic");
    const pair = slides.find((a) =>
      slides.some((b) => b !== a && a.parent === b.parent),
    );
    const tip =
      old?.tip ||
      pair?.parent ||
      [...meta.links.keys()].sort(
        (a, b) => chainTo(meta, b).length - chainTo(meta, a).length,
      )[0];
    pane.innerHTML =
      "<h3>" +
      tr("绑定执行组") +
      "</h3><label>" +
      tr("末端连杆") +
      '</label><select id="tip"></select><div class="minor" id="chain"></div>' +
      "<label>" +
      tr("基座 X / Y（mm）") +
      '</label><div class="coords"><input id="bx" type="number"><input id="by" type="number"></div>' +
      "<label>" +
      tr("工具中心 X / Y / Z（mm）") +
      '</label><div class="coords"><input id="tx" type="number"><input id="ty" type="number"><input id="tz" type="number"></div>' +
      "<label>" +
      tr("平行夹爪 · 左指 / 右指") +
      '</label><div class="coords"><select id="jl"></select><select id="jr"></select></div>' +
      "<label>" +
      tr("最大开度（mm）") +
      '</label><input type="number" id="opening" min="10" max="300">' +
      '<p class="minor">' +
      tr("Z 轴向上 · 夹爪沿 X 轴开合") +
      "</p>";
    options("tip", [...meta.links.keys()], tip);
    function refresh(config) {
      const tip = $("tip").value;
      const children = slides
        .filter((j) => j.parent === tip)
        .sort((a, b) => a.offset.x - b.offset.x || a.axis.x - b.axis.x);
      const pair = children.length === 2 ? children : [];
      const fingers = ["", ...children.map((j) => j.name)];
      for (const [i, id] of ["jl", "jr"].entries())
        options(
          id,
          fingers,
          config?.jaws[i] ?? (config ? "" : pair[i]?.name || ""),
        );
      $("chain").textContent =
        chainTo(meta, tip)
          .filter((j) => j.type !== "fixed")
          .map((j) => j.name)
          .join(" → ") || tr("无活动关节");
      const xyz = config?.tcp || [
        0,
        pair[0]?.offset.y || 0,
        pair[0]?.offset.z || 0,
      ];
      const values = [
        ...(config?.base || [-0.297, 0.054]),
        ...xyz,
        config?.opening ??
          (pair.length
            ? Math.min(0.3, 2 * Math.min(...pair.map((j) => j.max - j.min)))
            : 0.138),
      ];
      ["bx", "by", "tx", "ty", "tz", "opening"].forEach(
        (id, i) => ($(id).value = +(values[i] * 1000).toFixed(4)),
      );
    }
    refresh(old);
    $("tip").onchange = () => refresh(null);
    $("bind").textContent = tr("应用到工作台");
    $("backJoints").hidden = false;
    $("bind").onclick = async () => {
      const emit = $("bind"),
        seq = token;
      emit.disabled = true;
      try {
        const number = (id) => $(id).valueAsNumber / 1000;
        const tip = $("tip").value;
        const active = chainTo(meta, tip).filter((j) => j.type !== "fixed");
        const config = {
          tip,
          order: active.map((j) => j.name),
          seed: active.map((j) => j.value),
          base: ["bx", "by"].map(number),
          tcp: ["tx", "ty", "tz"].map(number),
          opening: number("opening"),
          jaws: [$("jl").value, $("jr").value].filter(Boolean),
        };
        const arm = await createBinding(...current, config);
        if (seq !== token || !modal.open) {
          releaseRobot(arm);
          return;
        }
        onBind(arm);
        modal.close();
      } catch (e) {
        if (seq === token) $("urdfError").textContent = message(e.message);
      } finally {
        emit.disabled = false;
      }
    };
  }
  function describe() {
    $("bind").disabled = $("exportMap").disabled;
    $("bind").textContent = tr("配置执行组 →");
    $("bind").onclick = mapping;
    if (meta.g2) {
      $("bind").textContent = tr("载入 G2 整机工位");
      $("bind").onclick = () => {
        modal.close();
        onG2();
      };
    }
    $("backJoints").hidden = true;
    $("backJoints").onclick = describe;
    pane.replaceChildren();
    const add = (tag, text, cls = "") => {
      const e = document.createElement(tag);
      e.textContent = text;
      e.className = cls;
      pane.append(e);
      return e;
    };
    add("h3", meta.name);
    const movable = meta.joints.filter((j) => j.type !== "fixed");
    add(
      "div",
      tr("{0} 个连杆 · {1} 个活动关节", meta.links.size, movable.length),
      "minor",
    );
    add("div", tr("基座") + "　" + meta.root, "minor");
    if (!meta.g2) {
      const props = meta.joints.map((j) => j.physics);
      const skipped = props.reduce((n, p) => n + p.skippedMeshes, 0);
      add(
        "div",
        tr(
          "子连杆含 {0} 组惯性数据、{1} 个基础碰撞体。仿真只使用所选执行链，缺失的活动连杆惯性用默认值补足。",
          props.filter((p) => p.body).length,
          props.flatMap((p) => p.collisions).length,
        ) + (skipped ? " " + tr("未参与物理的网格碰撞体") + " " + skipped : ""),
        "minor",
      );
    }
    if (meta.g2)
      add(
        "div",
        tr(
          "匹配内置 G2.urdf，使用随附网格。下方 {0} 个主关节可调，{1} 个关节联动。载入工位时恢复初始姿态。",
          movable.length - g2Source.mimic,
          g2Source.mimic,
        ),
        "minor",
      );
    for (const j of movable.filter((j) => !j.mimic)) {
      const slide = j.type === "prismatic";
      const factor = slide ? 1000 : 180 / Math.PI;
      const label = add("label", j.name, "between"),
        b = document.createElement("b");
      label.append(b);
      const input = add("input", "");
      input.type = "range";
      input.min = j.min;
      input.max = j.max;
      input.step = "any";
      input.value = j.value;
      const display = () => {
        b.textContent = (j.value * factor).toFixed(1) + (slide ? " mm" : "°");
      };
      display();
      input.oninput = () => {
        j.value = Number(input.value);
        j.set(j.value);
        display();
        render();
      };
      add("div", j.parent + " → " + j.child, "minor");
    }
    if (movable.length)
      add("button", tr("关节复位"), "outline").onclick = () => {
        for (const j of movable.filter((j) => !j.mimic)) {
          j.value = j.initial;
          j.set(j.value);
        }
        describe();
        fit();
      };
  }
  async function load(xml, files) {
    const id = ++token;
    $("bind").disabled = true;
    $("exportMap").disabled = true;
    const root = new T.Group();
    root.rotation.x = -Math.PI / 2;
    try {
      const bundled = xml.trim() === g2XML.trim();
      need(
        bundled || !xml.includes(g2Source.name),
        "此 G2 文件与内置版本不同。请用配套的 G2.urdf，或基于修改后的 URDF 重新构建。",
      );
      const info = bundled
        ? inspectG2(root)
        : await parseURDF(xml, files, root);
      if (id !== token) {
        dispose(root);
        return;
      }
      const bb = new T.Box3().setFromObject(root),
        size = bb.getSize(new T.Vector3()).length();
      need(size > 0 && isFinite(size), "没有可显示的有效几何体");
      if (active) {
        scene.remove(active, grid);
        dispose(active);
        dispose(grid);
      }
      grid = new T.GridHelper(size * 5, 50, 0xbfc0b6, 0xd8d9d1);
      grid.position.y = bb.min.y - size * 0.002;
      active = root;
      meta = info;
      if (xml === bound?.xml)
        bound.config.order.forEach((name, i) => {
          const j = meta.joints.find((j) => j.name === name);
          j.set((j.value = bound.config.seed[i]));
        });
      scene.add(active, grid);
      current = [xml, files];
      $("urdfError").textContent = "";
      $("exportMap").disabled = false;
      describe();
      fit();
    } catch (e) {
      dispose(root);
      if (id === token) {
        $("urdfError").textContent = message(e.message);
        $("bind").disabled = $("exportMap").disabled = true;
      }
    }
  }
  $("closeInspector").onclick = () => modal.close();
  $("useG2").onclick = () => load(g2XML, []);
  $("useGantry").onclick = () => load(gantry, []);
  $("useSample").onclick = () => load(sample, []);
  $("importURDF").onclick = () => $("urdfReader").click();
  $("urdfReader").onchange = async (e) => {
    const files = Array.from(e.target.files);
    e.target.value = "";
    const docs = files.filter((f) => /\.(urdf|xml)$/i.test(f.name));
    if (
      docs.length !== 1 ||
      files.reduce((sum, f) => sum + f.size, 0) > 64000000
    ) {
      $("urdfError").textContent = tr(
        "请选择一个 URDF 和对应网格，总大小不超过 64 MB",
      );
      return;
    }
    await load(await docs[0].text(), files);
  };
  $("refit").onclick = () => active && fit();
  $("exportMap").onclick = () =>
    meta &&
    download("joint-map", {
      name: meta.name,
      root: meta.root,
      units: ["rad", "m"],
      joints: meta.joints.map(({ set, axis, offset, rotation, ...j }) => ({
        ...j,
        axis: axis.toArray(),
        origin: offset.toArray(),
        xyzw: rotation.toArray(),
      })),
    });
  modal.onclose = () => {
    if (modal.open) return;
    token++;
    resize.disconnect();
    ctrl.dispose();
    dispose(scene);
    renderer.dispose();
    renderer.forceContextLoss();
    modal.replaceChildren();
  };
  load(...(bound ? [bound.xml, bound.files] : current || [sample, []]));
}
