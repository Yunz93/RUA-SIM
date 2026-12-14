import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { g2View } from "../../src/ui/g2-view.js";
const el = (id) => document.getElementById(id),
  data = JSON.parse(el("data").textContent);
const add = (parent, tag, text, cls = "") => {
  let n = document.createElement(tag);
  n.textContent = text;
  n.className = cls;
  parent.append(n);
  return n;
};
const stage = el("stage"),
  cam = new T.PerspectiveCamera(36, 1, 0.01, 30),
  scene = new T.Scene();
const viewer = new T.WebGLRenderer({ antialias: true, alpha: true });
stage.append(viewer.domElement);
viewer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
cam.position.set(1.7, 1.02, 1.65);
const orbit = new OrbitControls(cam, viewer.domElement);
orbit.target.set(0, -0.045, -0.46);
orbit.update();
orbit.maxDistance = 6;
orbit.minDistance = 0.55;
const g = g2View(),
  root = new T.Group();
root.scale.setScalar(0.3);
root.add(g.root);
scene.add(root);
scene.add(new T.HemisphereLight(0xffffff, 0xc5c5bd, 2.05));
let sun = new T.DirectionalLight(0xfff9ef, 2);
sun.position.set(2, 4, 1);
scene.add(sun);
let grid = new T.GridHelper(12, 60, 0xbbc3bb, 0xd3dad2);
grid.position.y = -0.86;
scene.add(grid);
function box(w, h, d, c, x = 0, y = 0, z = 0, parent = scene) {
  let o = new T.Mesh(
    new T.BoxGeometry(w, h, d),
    new T.MeshStandardMaterial({ color: c }),
  );
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}
box(1.29, 0.065, 0.834, 0xf4f1e9, 0, -0.0325);
for (let x of [-0.57, 0.57])
  for (let z of [-0.356, 0.356])
    box(0.045, 0.795, 0.045, 0x697367, x, -0.462, z);
const cubes = [0x3476b3, 0xf58326, 0x389869].map((c) =>
  box(0.072, 0.072, 0.072, c),
);
const trays = [0x7d8485, 0xaa967e].map((c) => {
  let obj = new T.Group();
  scene.add(obj);
  box(0.168, 0.0177, 0.168, c, 0, 0.00885, 0, obj);
  for (let s of [-1, 1]) {
    box(0.01, 0.062, 0.168, c, 0.079 * s, 0.031, 0, obj);
    box(0.148, 0.062, 0.01, c, 0, 0.031, 0.079 * s, obj);
  }
  return obj;
});
let rows = [],
  pos = 0,
  playing = false,
  prev = performance.now();
const phases = {
  dock: "停靠与调姿",
  align: "接近",
  lower: "下降",
  lift: "抬升",
  close: "夹紧",
  open: "释放",
  carry: "搬运",
  place: "放置",
  clear: "撤离",
  return: "返回",
  settle: "稳定检测",
  reset_arm: "复位",
  rest: "待机",
  withdraw: "抓取失败 · 撤离",
  external_push: "目标受外力扰动",
};
function draw() {
  let r = rows[Math.min(Math.floor(pos), rows.length - 1)];
  if (!r) return;
  g.pose(r.pose);
  cubes.forEach((o, i) => o.position.fromArray(r.truth[i + 10]));
  el("label").textContent =
    (phases[r.phase] || r.phase) +
    "　·　车轮 " +
    r.wheels +
    "/4　·　指垫 " +
    r.pads +
    "/2";
  el("time").value = Math.floor(pos);
  el("clock").textContent =
    r.t.toFixed(2) + " / " + rows.at(-1).t.toFixed(2) + " s";
  viewer.render(scene, cam);
}
function pause() {
  playing = false;
  el("play").textContent = "播放";
}
function load(i) {
  pause();
  pos = 0;
  document
    .querySelectorAll("nav button")
    .forEach((e, j) => e.classList.toggle("active", i === j));
  const { score: s, plant, events, images, rows: r } = data[i];
  rows = r;
  el("model").textContent =
    events.find((x) => x.event === "request")?.data.model || "未请求模型";
  el("task").textContent = s.task;
  el("meta").textContent =
    "整机仿真　/　种子 " +
    plant.seed +
    "　/　" +
    (plant.shift ? "外力扰动" : plant.miss ? "首次夹爪闭合受阻" : "标准工况");
  el("summary").textContent =
    s.responses +
    " 次模型回复　·　" +
    plant.motions.length +
    " 次搬运尝试　·　" +
    (s.passed ? "验收通过" : "失败　" + s.error);
  el("events").replaceChildren();
  el("images").replaceChildren();
  Object.entries(images).forEach(([f, src], j) => {
    let fig = add(el("images"), "figure", "");
    add(fig, "figcaption", (j ? "结束" : "初始") + "　" + f);
    let im = add(fig, "img", "");
    im.alt = f;
    im.src = src;
  });
  let req,
    reply,
    entry,
    count = 0;
  for (const { event, data: v } of events) {
    if (event === "request") req = JSON.parse(v.messages.at(-1).content);
    if (event === "response") reply = v;
    if (event === "action") {
      entry = add(el("events"), "div", "", "log");
      add(
        entry,
        "small",
        "第 " + ++count + " 次推理　·　" + reply.latency_s + " s",
      );
      add(entry, "b", v.description);
      const det = add(entry, "details", "");
      add(det, "summary", "观测与模型原始回复");
      add(
        det,
        "pre",
        JSON.stringify({ 输入: req, 回复: reply.content }, null, 2),
      );
    }
    if (event === "feedback" && entry) add(entry, "div", v.message || v);
  }
  el("events").scrollTop = 0;
  trays.forEach((o, j) => {
    let [x, y] = plant.layout.trays[j + 20];
    o.position.set(x, 0, -y);
  });
  el("time").max = Math.max(rows.length - 1, 0);
  el("time").disabled = el("play").disabled = !rows.length;
  viewer.domElement.style.visibility = rows.length ? "visible" : "hidden";
  el("label").textContent = "无执行轨迹";
  el("clock").textContent = "—";
  draw();
}
data.forEach(({ score: s }, i) => {
  let b = add(
    document.querySelector("nav"),
    "button",
    i +
      1 +
      "　" +
      ({
        far: "最远方块",
        near: "最近方块",
        blue: "蓝色方块",
        orange: "橙色方块",
      }[s.criterion] || "任务"),
  );
  add(b, "b", s.passed ? "通过" : "失败", s.passed ? "" : "fail");
  b.onclick = () => load(i);
});
el("time").oninput = (e) => {
  pause();
  pos = Number(e.target.value);
  draw();
};
el("play").onclick = () => {
  if (playing) return pause();
  if (pos >= rows.length - 1) pos = 0;
  prev = performance.now();
  playing = true;
  el("play").textContent = "暂停";
};
new ResizeObserver(() => {
  cam.aspect = stage.clientWidth / stage.clientHeight;
  cam.updateProjectionMatrix();
  viewer.setSize(stage.clientWidth, stage.clientHeight, false);
  draw();
}).observe(stage);
orbit.addEventListener("change", draw);
function tick(now) {
  if (playing) {
    pos = Math.min(
      rows.length - 1,
      pos + (now - prev) * 0.02 * Number(el("speed").value),
    );
    if (pos >= rows.length - 1) pause();
    draw();
  }
  prev = now;
  requestAnimationFrame(tick);
}
load(0);
requestAnimationFrame(tick);
