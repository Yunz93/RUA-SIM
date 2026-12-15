import { photograph } from "../planning/perception.js";
import { g2View } from "./g2-view.js";
import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
const V = (x, y, z) => new T.Vector3(x, y, z),
  pi = Math.PI,
  up = V(0, 1, 0),
  rad = 180 / pi;
import { robots as data, bases, isStation } from "../robots/catalog.js";
import { solve } from "../robots/analytic.js";
export const colors = {
  orange: 0xf47722,
  blue: 0x477187,
  green: 0x329584,
  rose: 0xc84e3c,
  gray: 0x686f6c,
};
export function world(el, dispatch) {
  const renderer = new T.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  el.appendChild(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-3, 3, 3, -3, 0.02, 80),
    controls = new OrbitControls(camera, el);
  controls.minZoom = 0.5;
  controls.maxZoom = 3;
  controls.maxPolarAngle = 1.53;
  controls.enableDamping = false;
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  renderer.domElement.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    dispatch("contextLost");
  });
  renderer.domElement.addEventListener("webglcontextrestored", () => {
    dirty = true;
    dispatch("contextRestored");
  });
  const env = new RoomEnvironment(),
    pm = new T.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, 0.04).texture;
  scene.environmentIntensity = 0.56;
  env.dispose();
  pm.dispose();
  const light = new T.DirectionalLight(0xfffbf8, 1.62);
  light.position.set(-3, 7, 3.5);
  scene.add(light);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  Object.assign(light.shadow.camera, {
    left: -4,
    right: 4,
    top: 4,
    bottom: -4,
    near: 0.1,
    far: 18,
  });
  light.shadow.normalBias = 0.006;
  light.shadow.bias = -0.0004;
  light.shadow.radius = 4;
  scene.add(new T.HemisphereLight(0xfffefa, 0xb1b6b1, 0.65));
  const mats = new Map();
  function mat(c, m = 0.12, r = 0.42) {
    if (c.isMaterial) return c;
    const key = c + ":" + m + ":" + r;
    if (!mats.has(key))
      mats.set(
        key,
        new T.MeshStandardMaterial({ color: c, roughness: r, metalness: m }),
      );
    return mats.get(key);
  }
  const white = mat(0xe5e6df, 0.26, 0.32),
    dark = mat(0x252827, 0.49, 0.3),
    edge = mat(0x393b37, 0.58, 0.26),
    silver = mat(0xa7ada9, 0.76, 0.26),
    black = mat(0x141615, 0.43, 0.45),
    accent = mat(0xd5631a, 0.25, 0.24);
  const group = (parent, x = 0, y = 0, z = 0) => {
    const g = new T.Group();
    parent.add(g);
    g.position.set(x, y, z);
    return g;
  };
  const mesh = (parent, geometry, m, x, y, z) => {
    const o = new T.Mesh(geometry, mat(m));
    parent.add(o);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    return o;
  };
  const box = (g, w, h, d, m, x = 0, y = 0, z = 0, r = 0.02) =>
    mesh(g, new RoundedBoxGeometry(w, h, d, 3, r), m, x, y, z);
  const cyl = (g, r, h, m, x = 0, y = 0, z = 0, r2 = r, n = 48) =>
    mesh(g, new T.CylinderGeometry(r, r2, h, n), m, x, y, z);
  const disk = (g, r, h, m, x, y, z) => {
    const o = cyl(g, r, h, m, x, y, z);
    o.rotation.x = pi / 2;
    return o;
  };
  function gradient() {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const ctx = c.getContext("2d"),
      grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(24,25,20,.8)");
    grad.addColorStop(0.4, "rgba(24,25,20,.42)");
    grad.addColorStop(1, "rgba(24,25,20,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    return new T.CanvasTexture(c);
  }
  const texture = gradient();
  function shade(g, w, d, y = 0.003, opacity = 0.55) {
    const o = mesh(
      g,
      new T.PlaneGeometry(w, d),
      new T.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity,
        depthWrite: false,
      }),
      0,
      y,
      0,
    );
    o.castShadow = o.receiveShadow = false;
    o.rotation.x = -pi / 2;
    return o;
  }
  const grid = new T.GridHelper(80, 240, 0xafb1a8, 0xbdbfb6);
  grid.material.transparent = true;
  grid.material.opacity = 0.52;
  grid.position.y = -0.224;
  scene.add(grid);
  scene.fog = new T.FogExp2(0xf1f0ea, 0.036);
  const floor = mesh(
    scene,
    new T.PlaneGeometry(100, 100),
    new T.ShadowMaterial({ opacity: 0.12 }),
    0,
    -0.23,
    0,
  );
  floor.rotation.x = -pi / 2;
  floor.castShadow = false;
  const table = group(scene);
  const frame = group(table);
  for (const x of [-1.91, 1.91])
    for (const z of [-1.16, 1.16]) {
      box(frame, 0.155, 2.635, 0.155, silver, x, -1.53, z, 0.014);
      box(frame, 0.17, 0.085, 0.17, dark, x, -2.82, z, 0.014);
      box(frame, 0.16, 0.04, 0.16, accent, x, -0.34, z, 0.004);
    }
  for (const z of [-1.16, 1.16])
    box(frame, 3.82, 0.13, 0.135, edge, 0, -0.295, z, 0.01);
  for (const x of [-1.91, 1.91])
    box(frame, 0.14, 0.14, 2.32, edge, x, -2.29, 0, 0.01);
  const shadows = [];
  let mobile = null;
  const sensorCam = new T.PerspectiveCamera(74, 1, 0.01, 80);

  table.userData.id = "table";
  box(table, 4.3, 0.13, 2.78, mat(0xd6d8d2, 0.23, 0.53), 0, -0.065, 0, 0.046);
  box(table, 4.24, 0.05, 2.72, silver, 0, -0.15, 0, 0.02);
  box(table, 4.21, 0.044, 2.69, edge, 0, -0.193, 0, 0.017);
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      cyl(table, 0.046, 0.004, silver, 2 * x, 0, 1.245 * z);
      cyl(table, 0.026, 0.005, edge, 2 * x, 0.001, 1.245 * z, 0.026, 6);
      const s = shade(table, 3.5, 2.45, -0.22, 0.7);
      shadows.push(s);
      s.position.x = x * 1.15 + 0.09;
      s.position.z = z * 0.65 - 0.05;
    }
  function joint(g, r, w) {
    disk(g, r, w, dark, 0, 0, 0);
    for (const d of [-1, 1]) {
      disk(g, r * 0.96, 0.045, edge, 0, 0, d * w * 0.49);
      disk(g, r * 0.9, 0.023, black, 0, 0, d * (w * 0.5 + 0.024));
      disk(g, r * 0.86, 0.028, accent, 0, 0, d * (w * 0.5 + 0.037));
      disk(g, r * 0.75, 0.036, white, 0, 0, d * (w * 0.5 + 0.047));
      disk(g, r * 0.53, 0.013, silver, 0, 0, d * (w * 0.5 + 0.069));
      disk(g, r * 0.47, 0.018, dark, 0, 0, d * (w * 0.5 + 0.075));
      for (let i = 0; i < 6; i++)
        disk(
          g,
          0.009,
          0.005,
          edge,
          Math.cos((i * pi) / 3) * r * 0.65,
          Math.sin((i * pi) / 3) * r * 0.65,
          d * (w * 0.5 + 0.066),
        );
    }
  }
  function link(parent, length, r, k) {
    const g = group(parent);
    const body = box(
      g,
      r * 1.9,
      length - 0.085,
      r * 1.83,
      white,
      0,
      length * 0.5,
      0,
      r * 0.65,
    );
    const pos = body.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const s = 1 - (0.24 * pos.getY(i)) / length;
      pos.setX(i, pos.getX(i) * s);
      pos.setZ(i, pos.getZ(i) * s);
    }
    body.geometry.computeVertexNormals();
    for (const sign of [-1, 1]) {
      box(
        g,
        0.095,
        length * 0.5,
        0.019,
        edge,
        0,
        length * 0.5,
        sign * r * 0.93,
        0.009,
      ).rotation.x = -sign * Math.atan((0.24 * r * 0.915) / length);
      box(
        g,
        0.035,
        length * 0.32,
        0.022,
        accent,
        0,
        length * 0.55,
        sign * r * 0.94,
        0.01,
      ).rotation.x = -sign * Math.atan((0.24 * r * 0.915) / length);
    }
    if (data[k].twist) {
      cyl(g, r * 1.26, 0.122, dark, 0, length * 0.46);
      cyl(g, r * 1.265, 0.028, accent, 0, length * 0.46);
    }
    return g;
  }
  function makeArm(k, b, index) {
    const root = group(scene);
    root.userData.id = "robot";
    const base = group(root, b[0], 0, b[1]);
    shade(base, 1.35, 1.29);
    box(base, 0.79, 0.064, 0.79, edge, 0, 0.032, 0, 0.03);
    for (const x of [-0.32, 0.32])
      for (const z of [-0.32, 0.32]) {
        cyl(base, 0.036, 0.033, silver, x, 0.07, z);
        cyl(base, 0.019, 0.034, black, x, 0.071, z, 0.019, 6);
      }
    cyl(base, 0.323, 0.08, black, 0, 0.103);
    cyl(base, 0.307, 0.038, accent, 0, 0.157);
    cyl(base, 0.242, 0.157, white, 0, 0.252, 0, 0.31);
    cyl(base, 0.227, 0.04, silver, 0, 0.34);
    cyl(base, 0.22, 0.056, dark, 0, 0.38);
    const a = group(root),
      e = group(root),
      w = group(root),
      hand = group(root);
    joint(a, 0.25, 0.43);
    joint(e, 0.216, 0.41);
    joint(w, 0.147, 0.287);
    const first = link(root, data[k].L, 0.2, k),
      second = link(root, data[k].R, 0.168, "6");
    cyl(hand, 0.129, 0.22, white, 0, -0.134);
    cyl(hand, 0.132, 0.032, dark, 0, -0.24);
    cyl(hand, 0.131, 0.025, accent, 0, -0.267);
    cyl(hand, 0.114, 0.065, silver, 0, -0.31);
    box(hand, 0.42, 0.135, 0.216, dark, 0, -0.402, 0, 0.025);
    box(hand, 0.34, 0.068, 0.22, edge, 0, -0.401, 0, 0.018);
    box(hand, 0.098, 0.025, 0.225, 0x73b392, 0, -0.399, 0, 0.006);
    const fingers = [-1, 1].map((d) => {
      const f = group(hand);
      box(f, 0.073, 0.114, 0.146, silver, 0, -0.5, 0, 0.008);
      box(f, 0.046, 0.219, 0.112, dark, d * 0.008, -0.628, 0, 0.009);
      box(f, 0.02, 0.127, 0.123, black, -d * 0.021, -0.668, 0, 0.005);
      return f;
    });
    function pose(p, grip, yaw = 0) {
      const s = solve(k, b, p);
      const basis = (dir, n) =>
        new T.Matrix4().makeBasis(dir.clone().cross(n).normalize(), dir, n);
      const f = s.elbow.clone().sub(s.a).normalize(),
        l = s.c.clone().sub(s.elbow).normalize();
      for (const [g, pt, dir] of [
        [a, s.a, f],
        [first, s.a, f],
        [e, s.elbow, l],
        [second, s.elbow, l],
        [w, s.c, l],
      ]) {
        g.position.copy(pt);
        g.quaternion.setFromRotationMatrix(basis(dir, s.normal));
      }
      hand.position.copy(s.c);
      hand.rotation.y = yaw / rad;
      s.angles[s.angles.length - 1] += yaw;
      fingers.forEach(
        (x, i) => (x.position.x = (i ? 1 : -1) * (grip / 2 + 0.03)),
      );
      return s.angles;
    }
    return { root, pose };
  }
  function remove(g) {
    if (!g) return;
    g.traverse((o) => {
      if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
      if (o.material?.transparent) o.material.dispose();
    });
    g.removeFromParent();
  }
  let arms = [],
    items = {},
    path,
    k,
    dirty = true,
    view = 0,
    gridWanted = true;
  function buildRobot(type, custom) {
    const changed = isStation(k) !== isStation(type);
    k = type;
    const whole = isStation(k);
    frame.visible = whole;
    for (const s of shadows) s.visible = !whole;
    grid.position.y = whole ? -0.86 / 0.3 + 0.004 : -0.224;
    floor.position.y = whole ? -0.86 / 0.3 : -0.23;
    light.shadow.camera.far = 25;
    if (changed) fit();
    mobile = null;
    arms.forEach((a) =>
      a.dispose
        ? a.dispose()
        : a.feedback
          ? a.root.removeFromParent()
          : remove(a.root),
    );
    if (whole) {
      mobile = g2View();
      arms = [mobile];
      scene.add(mobile.root);
      dirty = true;
      return;
    }
    if (custom) {
      arms = [custom];
      scene.add(custom.root);
      dirty = true;
      return;
    }
    arms = bases(k).map((b, i) => makeArm(k, b, i));
    dirty = true;
  }
  function item(o) {
    const g = group(scene);
    g.userData.id = o.id;
    const m = mat(colors[o.color] || 0xe5e6e0, 0.1, 0.42);
    const sh = shade(g, o.w * 1.95, (o.d || o.w) * 1.95, 0.002, 0.72);
    const body = group(g);
    body.userData.id = o.id;
    if (o.kind === "tray") {
      const t = mat(0x686f6c, 0.24, 0.34),
        w = o.w,
        d = o.d;
      box(body, w, 0.052, d, t, 0, 0.026, 0, 0.025);
      box(body, w - 0.09, 0.01, d - 0.09, 0xa1a6a0, 0, 0.053, 0, 0.01);
      for (let i of [-1, 1]) {
        box(body, 0.054, 0.157, d, t, (i * (w - 0.054)) / 2, 0.08, 0, 0.027);
        box(body, w, 0.157, 0.054, t, 0, 0.08, (i * (d - 0.054)) / 2, 0.027);
      }
    } else if (o.kind === "ball")
      mesh(body, new T.SphereGeometry(o.w / 2, 40, 24), m, 0, o.h / 2, 0);
    else if (o.kind === "can") {
      cyl(body, o.w * 0.5, o.h, m, 0, o.h / 2);
      cyl(body, o.w * 0.466, 0.008, m, 0, o.h);
    } else box(body, o.w, o.h, o.d || o.w, m, 0, o.h / 2, 0, 0.024);
    return { g, body, sh };
  }
  function rebuild(objects) {
    Object.values(items).forEach((a) => remove(a.g));
    items = {};
    objects.forEach((o) => (items[o.id] = item(o)));
    dirty = true;
  }
  const helper = new T.Box3Helper(new T.Box3(), 0xc4530e);
  scene.add(helper);
  const ringMat = new T.MeshBasicMaterial({
    color: 0xc4530e,
    transparent: true,
    opacity: 0.45,
    side: T.DoubleSide,
    depthWrite: false,
  });
  const dragRing = new T.Mesh(new T.RingGeometry(0.18, 0.22, 32), ringMat);
  dragRing.rotation.x = -pi / 2;
  dragRing.position.y = 0.005;
  dragRing.visible = false;
  scene.add(dragRing);
  let overlapAlert = false;
  function sync(objects, selection, hidden) {
    for (const o of objects) {
      const a = items[o.id];
      if (!a) continue;
      a.g.position.set(o.x, 0, o.z);
      if (o.rotation) a.body.quaternion.fromArray(o.rotation);
      else a.body.rotation.set(0, ((o.yaw_deg ?? 0) * pi) / 180, 0);
      a.body.position.copy(
        V(0, -o.h / 2, 0).applyQuaternion(a.body.quaternion),
      );
      a.body.position.y += (o.y || 0) + o.h / 2;
      a.g.visible = !hidden.has(o.id);
      a.sh.material.opacity = 0.72 / (1 + 8 * (o.y || 0));
    }
    helper.visible = !!items[selection] && !hidden.has(selection);
    if (helper.visible) {
      helper.box.setFromObject(items[selection].body).expandByScalar(0.022);
      helper.material.color.setHex(overlapAlert ? 0xd43525 : 0xc4530e);
    }
    const draggingObj = drag && objects.find((o) => o.id === drag);
    dragRing.visible = !!draggingObj;
    if (draggingObj) {
      const r = Math.max(draggingObj.w, draggingObj.d || draggingObj.w) * 0.65;
      dragRing.position.set(draggingObj.x, 0.006, draggingObj.z);
      dragRing.scale.set(r / 0.2, r / 0.2, 1);
      ringMat.color.setHex(overlapAlert ? 0xd43525 : 0xc4530e);
    }
    arms.forEach((a) => (a.root.visible = !hidden.has("robot")));
    table.visible = !hidden.has("table");
    dirty = true;
  }
  function trace(points, visible, other) {
    remove(path);
    path = group(scene);
    dirty = true;
    if (!visible) return;
    for (const [route, color] of [
      [points, 0xad4509],
      [other, 0x327797],
    ]) {
      if (!route?.length) continue;
      const g = new T.BufferGeometry().setFromPoints(route);
      const line = new T.Line(
        g,
        new T.LineDashedMaterial({
          color,
          dashSize: 0.045,
          gapSize: 0.035,
          transparent: true,
          opacity: 0.87,
        }),
      );
      line.computeLineDistances();
      path.add(line);
      for (const p of [route[0], route.at(-1)])
        mesh(path, new T.SphereGeometry(0.029, 16, 12), accent, p.x, p.y, p.z);
    }
    dirty = true;
  }
  function resize() {
    const w = Math.max(1, el.clientWidth),
      h = Math.max(1, el.clientHeight),
      span = isStation(k)
        ? // Reserve room for the view controls above the head and readouts below.
          Math.max(8.4, (8.05 * w) / h, (7.1 * w) / Math.max(h * 0.65, h - 112))
        : Math.max(el.clientWidth < 510 ? 5.55 : 5.15, (4.1 * w) / h);
    renderer.setSize(w, h);
    sensorCam.aspect = w / h;
    sensorCam.updateProjectionMatrix();
    camera.left = -span / 2;
    camera.right = span / 2;
    camera.top = (span * h) / w / 2;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  new ResizeObserver(resize).observe(el);
  const axes = document.getElementById("axes");
  const svgNS = "http://www.w3.org/2000/svg";
  const axisSpecs = [
    [V(1, 0, 0), "X", "#c74f42"],
    [V(0, 0, -1), "Y", "#358862"],
    [up.clone(), "Z", "#477187"],
  ];
  const axisNodes = axisSpecs.map(([, label, col]) => {
    const line = document.createElementNS(svgNS, "path");
    line.setAttribute("stroke", col);
    line.setAttribute("stroke-width", "2.3");
    const dot = document.createElementNS(svgNS, "circle");
    dot.setAttribute("r", "3");
    dot.setAttribute("fill", col);
    const text = document.createElementNS(svgNS, "text");
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("fill", col);
    text.setAttribute("font-weight", "600");
    text.setAttribute("font-size", "11");
    text.textContent = label;
    axes.append(line, dot, text);
    return { line, dot, text };
  });
  const originDot = document.createElementNS(svgNS, "circle");
  originDot.setAttribute("cx", "40");
  originDot.setAttribute("cy", "40");
  originDot.setAttribute("r", "4");
  originDot.setAttribute("fill", "#757970");
  axes.append(originDot);
  const axisVec = new T.Vector3();
  const axisQuat = new T.Quaternion();
  const zoomEl = document.getElementById("zoom");
  let lastZoomText = "";
  function aim() {
    const { position, aim } = data[k].camera;
    if (mobile) {
      mobile.head.updateWorldMatrix(true, false);
      sensorCam.position.copy(mobile.head.localToWorld(V(...position)));
      sensorCam.up.set(0, 1, 0);
      sensorCam.lookAt(mobile.head.localToWorld(V(...aim)));
    } else {
      sensorCam.position.set(...position);
      sensorCam.lookAt(...aim);
    }
  }
  function capture(assisted) {
    aim();
    const overlays = [
      helper,
      dragRing,
      path,
      grid,
      ...shadows,
      ...Object.values(items).map((a) => a.sh),
    ].filter(Boolean);
    const previous = overlays.map((o) => o.visible);
    try {
      overlays.forEach((o) => (o.visible = false));
      return photograph(renderer, scene, sensorCam, assisted);
    } finally {
      overlays.forEach((o, i) => (o.visible = previous[i]));
      dirty = true;
    }
  }
  function refresh() {
    if (!dirty) return;
    dirty = false;
    const headView = !!(mobile && view === 4);
    grid.visible = gridWanted && !headView;
    if (headView) {
      aim();
      renderer.render(scene, sensorCam);
    } else renderer.render(scene, camera);
    axisQuat.copy((headView ? sensorCam : camera).quaternion).invert();
    for (let i = 0; i < axisSpecs.length; i++) {
      axisVec.copy(axisSpecs[i][0]).applyQuaternion(axisQuat);
      const x = axisVec.x * 25,
        y = -axisVec.y * 25;
      const { line, dot, text } = axisNodes[i];
      line.setAttribute("d", "M40 40l" + x.toFixed(2) + " " + y.toFixed(2));
      dot.setAttribute("cx", (40 + x).toFixed(2));
      dot.setAttribute("cy", (40 + y).toFixed(2));
      text.setAttribute("x", (40 + x * 1.36).toFixed(2));
      text.setAttribute("y", (44 + y * 1.36).toFixed(2));
    }
    const nextZoom = Math.round(camera.zoom * 100) + "%";
    if (nextZoom !== lastZoomText) {
      lastZoomText = nextZoom;
      zoomEl.textContent = nextZoom;
    }
  }
  controls.addEventListener("change", () => {
    controls.target.x = T.MathUtils.clamp(controls.target.x, -4, 4);
    controls.target.y = T.MathUtils.clamp(controls.target.y, -2.5, 3);
    controls.target.z = T.MathUtils.clamp(controls.target.z, -4, 4);
    dirty = true;
  });
  function fit(v = 0) {
    view = v;
    controls.enabled = v !== 4;
    if (isStation(k)) {
      controls.target.set(0, -0.26, -1.48);
      camera.position.copy(
        [
          V(8.2, 3.8, 6.8),
          V(0.001, 10, -1.48),
          V(0, 1, 10),
          V(10, 1, -1.48),
          V(0, 2, 10),
        ][v],
      );
      camera.zoom = 1;
      controls.update();
      resize();
      return;
    }
    controls.target.set(0, v === 1 ? 0 : 0.78, 0);
    camera.position.copy(
      [V(3.4, 5.1, 8.7), V(0.001, 10, 0), V(0, 1.6, 10), V(9, 3, 0.001)][view],
    );
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    controls.update();
    resize();
  }
  fit();
  let start,
    moveMode = false,
    drag = null;
  const ray = new T.Raycaster(),
    floorPlane = new T.Plane(up, 0),
    dragPoint = new T.Vector3();
  function aimRay(e) {
    const rect = el.getBoundingClientRect();
    ray.setFromCamera(
      {
        x: (2 * (e.clientX - rect.left)) / rect.width - 1,
        y: 1 - (2 * (e.clientY - rect.top)) / rect.height,
      },
      camera,
    );
  }
  function cast(e) {
    if (view === 4) return null;
    aimRay(e);
    let obj = ray
      .intersectObjects(
        [
          ...Object.values(items)
            .filter((i) => i.g.visible)
            .map((i) => i.body),
          ...arms.filter((a) => a.root.visible).map((a) => a.root),
        ],
        true,
      )
      .find((a) => a.object.parent?.visible && a.object.visible)?.object;
    while (obj && !obj.userData.id) obj = obj.parent;
    return obj?.userData.id;
  }
  el.addEventListener(
    "pointerdown",
    (e) => {
      const id = cast(e);
      start = [e.clientX, e.clientY, id];
      if (id && items[id] && moveMode) {
        drag = id;
        controls.enabled = false;
        el.setPointerCapture(e.pointerId);
        dispatch("pick", id);
      }
    },
    true,
  );
  el.addEventListener("pointermove", (e) => {
    if (drag) {
      aimRay(e);
      if (ray.ray.intersectPlane(floorPlane, dragPoint))
        dispatch("drag", [drag, dragPoint.x, dragPoint.z]);
    }
  });
  el.addEventListener("dblclick", (e) => {
    if (view === 4) return;
    const id = cast(e);
    if (id && items[id]) {
      const box = new T.Box3().setFromObject(items[id].body);
      box.getCenter(controls.target);
      camera.zoom = Math.max(camera.zoom, 1.45);
      camera.updateProjectionMatrix();
      controls.update();
      dirty = true;
      dispatch("pick", id);
    }
  });
  function finish(e) {
    if (
      !drag &&
      start &&
      Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 4
    )
      dispatch("pick", start[2]);
    if (drag) {
      overlapAlert = false;
      dragRing.visible = false;
      dispatch("dragEnd");
    }
    drag = null;
    start = null;
    controls.enabled = view !== 4;
    dirty = true;
  }
  el.addEventListener("pointerup", finish);
  el.addEventListener("pointercancel", finish);
  return {
    capture,
    sync,
    rebuild,
    buildRobot,
    trace,
    refresh,
    fit,
    collisions(on) {
      dirty = true;
      return mobile?.collisions(on);
    },
    controlView() {
      view = 0;
      controls.enabled = true;
      controls.target.set(0, 0.2, -1.05);
      camera.position.set(0, 10, -3.3);
      camera.zoom = 1.95;
      controls.update();
      resize();
    },
    wholePose(q) {
      mobile.pose(q);
      dirty = true;
    },
    pose(i, p, grip, q, yaw) {
      dirty = true;
      return arms[i].feedback
        ? arms[i].feedback(q)
        : arms[i].pose(p, grip, yaw).map((x) => x / rad);
    },
    move(v) {
      moveMode = v;
      el.style.cursor = v ? "move" : "grab";
    },
    zoom(n) {
      camera.zoom = T.MathUtils.clamp(camera.zoom * n, 0.5, 3);
      camera.updateProjectionMatrix();
      dirty = true;
    },
    grid(v) {
      gridWanted = v;
      grid.visible = v && !(mobile && view === 4);
      dirty = true;
    },
    setOverlap(flag) {
      if (overlapAlert === flag) return;
      overlapAlert = flag;
      dirty = true;
    },
    setTheme(darkMode) {
      scene.fog.color.setHex(darkMode ? 0x1b1d1b : 0xf1f0ea);
      grid.material.opacity = darkMode ? 0.28 : 0.52;
      dirty = true;
    },
  };
}
