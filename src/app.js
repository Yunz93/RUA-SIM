import {
  g2Groups,
  g2Source,
  jointNames,
  parked,
  jogControls,
  dock,
  approach,
  wholeError,
} from "./g2.js";
import { resourceMap } from "./resources.js";
import { policyTypes } from "./policies.js";
import { observation, requestGoal, validateConfig, modes } from "./planner.js";
import g2XML from "../g2/G2.urdf";
import { inspectURDF, packRobot, unpackRobot, releaseRobot } from "./urdf.js";
import {
  stationXML,
  dynamics,
  loadPhysics,
  trajectory,
  ends,
  carry,
} from "./physics.js";
let mj,
  sim,
  reading,
  friction = 1,
  metrics = [];
import { groups, planPick } from "./control.js";
import { world, robots, colors } from "./world.js";
import {
  LayoutDashboard,
  Boxes,
  Bot,
  Workflow,
  FlaskConical,
  Settings2,
  Settings,
  FolderOpen,
  Folder,
  ChevronDown,
  ChevronRight,
  Box,
  Camera,
  Focus,
  Grid2X2,
  RotateCcw,
  Play,
  Pause,
  StepForward,
  CircleHelp,
  Save,
  Eye,
  EyeOff,
  Layers,
  MousePointer2,
  Move,
  Plus,
  Minus,
  Maximize,
  Download,
  Check,
  Cpu,
  Waypoints,
  BrainCircuit,
  Scan,
  SlidersHorizontal,
  Pencil,
  Route,
  SquareStack,
  Trash2,
  X,
  Cylinder,
  Circle,
  Square,
  Clock3,
  Activity,
  Milestone,
  Grip,
  FileJson,
  Table2,
  ScanLine,
  PanelLeft,
  Target,
  House,
  Mountain,
  Weight,
  Component,
  ArrowRightLeft,
  PackageOpen,
  Sun,
  Octagon,
  Sparkles,
  Monitor,
  UnfoldHorizontal,
} from "lucide";
const icons = {
  dash: LayoutDashboard,
  box: Box,
  bot: Bot,
  work: Workflow,
  lab: FlaskConical,
  sliders: Settings2,
  settings: Settings,
  folder: FolderOpen,
  project: Folder,
  down: ChevronDown,
  right: ChevronRight,
  cam: Camera,
  focus: Focus,
  grid: Grid2X2,
  reset: RotateCcw,
  play: Play,
  pause: Pause,
  step: StepForward,
  help: CircleHelp,
  save: Save,
  eye: Eye,
  hidden: EyeOff,
  layers: Layers,
  pointer: MousePointer2,
  move: Move,
  plus: Plus,
  minus: Minus,
  expand: Maximize,
  download: Download,
  check: Check,
  cpu: Cpu,
  way: Waypoints,
  brain: BrainCircuit,
  scan: Scan,
  filter: SlidersHorizontal,
  pencil: Pencil,
  path: Route,
  stack: SquareStack,
  trash: Trash2,
  x: X,
  can: Cylinder,
  ball: Circle,
  tray: PackageOpen,
  clock: Clock3,
  activity: Activity,
  table: Table2,
  boxes: Boxes,
  target: Target,
  scene: Component,
  swap: ArrowRightLeft,
  star: Sparkles,
  monitor: Monitor,
  disturb: UnfoldHorizontal,
};
function ic(k, n = 18, c = "currentColor") {
  return (
    '<svg width="' +
    n +
    '" height="' +
    n +
    '" viewBox="0 0 24 24" fill="none" stroke="' +
    c +
    '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    icons[k][2]
      .map(
        ([t, a]) =>
          "<" +
          t +
          " " +
          Object.entries(a)
            .map(([key, v]) => key + '="' + v + '"')
            .join(" ") +
          "/>",
      )
      .join("") +
    "</svg>"
  );
}
const $ = (id) => document.getElementById(id),
  btn = (a, content, cls = "", v = "") =>
    '<button class="' +
    cls +
    '" data-action="' +
    a +
    '" data-v="' +
    v +
    '">' +
    content +
    "</button>";
document
  .querySelectorAll("[data-icon]")
  .forEach((b) => b.insertAdjacentHTML("afterbegin", ic(b.dataset.icon)));
const nav = [
  ["home", "dash", "工作台"],
  ["robot", "bot", "机器人"],
  ["scenes", "layers", "场景"],
  ["skills", "work", "技能库"],
  ["physics", "activity", "物理"],
  ["experiments", "lab", "实验"],
  ["settings", "sliders", "配置"],
];
$("rail").innerHTML = nav
  .map(
    ([a, i, s], n) =>
      (n === 4 ? "<hr>" : "") + btn(a, ic(i, 21) + s, n === 0 ? "active" : ""),
  )
  .join("");
const defs = [
  ["box", "方块", "orange", 0.39, 0.39],
  ["can", "圆柱", "green", 0.32, 0.42],
  ["ball", "球体", "blue", 0.32, 0.32],
  ["box", "长方体", "blue", 0.42, 0.25, 0.31],
  ["tray", "托盘", "gray", 1.04, 0.16, 0.89],
  ["can", "圆盘", "rose", 0.42, 0.12],
  ["box", "小方块", "orange", 0.24, 0.24],
  ["box", "小方块", "blue", 0.24, 0.24],
];
const names = {
  orange: "橙色",
  green: "青色",
  blue: "蓝色",
  rose: "红色",
  gray: "灰色",
};
const presets = ["桌面抓放", "仓储分拣", "基础工作台", "G2 整机工位"];
function object(type, x, z, id) {
  const [kind, n, color, w, h, d] = defs[type];
  return {
    id,
    type,
    kind,
    color,
    name: names[color] + n,
    x,
    z,
    y: 0,
    w,
    h,
    d: d || w,
  };
}
const hex = (color) => "#" + colors[color].toString(16).padStart(6, "0");
function art(type) {
  let [kind, n, c] = defs[type],
    col = hex(c),
    s = type === 3 ? 0.7 : type === 5 ? 0.43 : 1;
  let shape =
    kind === "ball"
      ? '<circle cx="24" cy="22" r="16" fill="url(#ball)"/>'
      : kind === "can"
        ? '<path d="M9 10v22a15 7 0 0 0 30 0V10Z" fill="url(#can' +
          type +
          ')"/><ellipse cx="24" cy="10" rx="15" ry="7" fill="' +
          col +
          '"/><ellipse cx="24" cy="10" rx="15" ry="7" fill="white" opacity=".32"/>'
        : kind === "tray"
          ? '<path d="M2 19 24 9l22 10v8L24 38 2 27Z" fill="#525955"/><path d="M2 19 24 9l22 10-22 11Z" fill="#afb4ad"/><path d="m8 19 16-7 16 7-16 8Z" fill="#626863"/><path d="m8 19 16-4 16 4-16 8Z" fill="#8f968f"/>'
          : '<path d="M6 11 24 3l18 8-18 9Z" fill="' +
            col +
            '"/><path d="M6 11 24 3l18 8-18 9Z" fill="white" opacity=".32"/><path d="M6 11v21l18 9V20L42 11v21l-18 9V20Z" fill="' +
            col +
            '"/><path d="M24 20v21l18-9V11Z" fill="black" opacity=".14"/>';
  return (
    '<svg viewBox="0 0 48 44" width="44" height="44"><defs><radialGradient id="ball" cx=".3" cy=".25" r=".79"><stop stop-color="#9cbdc8"/><stop offset="1" stop-color="#3b6377"/></radialGradient><linearGradient id="can' +
    type +
    '"><stop stop-color="' +
    col +
    '"/><stop offset=".28" stop-color="' +
    col +
    '" stop-opacity=".75"/><stop offset="1" stop-color="' +
    col +
    '"/></linearGradient></defs><ellipse cx="24" cy="36" rx="18" ry="5" fill="#dcddd6"/><g transform="translate(0 ' +
    (1 - s) * 36 +
    ") scale(1 " +
    s +
    ')">' +
    shape +
    "</g></svg>"
  );
}
$("tiles").innerHTML = defs
  .slice(0, 6)
  .map((d, i) => btn("new", art(i) + d[1], "", i))
  .join("");
let type = "7",
  sceneId = 0,
  objects = [],
  targetId = "a",
  trayId = "b",
  hidden = new Set(),
  collapsed = new Set(),
  choice = null,
  right = 0,
  tab = 0,
  playing = false,
  t = 0,
  speed = 1,
  view = 0,
  tool = "select",
  grid = true,
  path = true,
  arm = 0,
  logs = [],
  joints = [],
  history = [],
  error = "",
  timer,
  run = 0,
  serial = 0,
  phase = -2,
  corrections = 0;
let w,
  custom,
  plan,
  executor = [];
const activeRobot = () => (type === "custom" ? custom : null);
const bases = () => executor.map((g) => g.base);
const esc = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
function installRobot(robot) {
  if (type === "g2") sceneId = 0;
  releaseRobot(custom);
  custom = robot;
  robots.custom.name = esc(robot.name.slice(0, 36));
  type = "custom";
}

const find = (id) => objects.find((o) => o.id === id),
  target = () => find(targetId),
  tray = () => find(trayId),
  r = () => robots[type],
  clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const stages = [
  "定位目标",
  "接近物体",
  "闭合夹爪",
  "抬升与搬运",
  "释放并验证",
  "返回初始位",
];
const duration = ends.at(-1);
const step = () => (t >= duration ? 6 : ends.findIndex((e) => e > t) - 1);
function note(s) {
  $("message").textContent = s;
  $("message").style.display = "block";
  clearTimeout(timer);
  timer = setTimeout(() => ($("message").style.display = "none"), 2100);
}
function stamp() {
  return (
    "00:" +
    Math.floor(t).toString().padStart(2, "0") +
    "." +
    (Math.round(t * 1000) % 1000).toString().padStart(3, "0")
  );
}
function log(s, l = "INFO") {
  logs.push({ at: stamp(), l, s });
  renderLogs();
}
function renderLogs() {
  if (tab === 3) {
    const plot = metrics
      .map(
        ({ time, height }) =>
          ((time * 600) / duration).toFixed(2) +
          "," +
          (73 - clamp((height * 1000) / 300, 0, 1) * 68).toFixed(1),
      )
      .join(" ");
    $("logs").innerHTML =
      '<div class="between"><b>目标离地高度</b><span class="mono">峰值 ' +
      Math.round((reading?.peak || 0) * 1000) +
      " mm　·　μ " +
      friction.toFixed(2) +
      '</span></div><svg width="100%" height="76" viewBox="0 0 600 76" preserveAspectRatio="none"><path d="M0 5H600 M0 39H600 M0 73H600" stroke="#e2e3dd" stroke-dasharray="4 4"/><polyline points="' +
      plot +
      '" stroke="#bb5418" fill="none" stroke-width="2.5" /></svg><div class="between minor"><span>0 s</span><span>10.5 s</span></div>';
    return;
  }
  if (tab === 0) {
    $("logs").innerHTML = logs
      .map(
        (q) =>
          '<div class="line"><time>' +
          q.at +
          '</time><strong class="' +
          ({ SYS: "sys", DONE: "good", WARN: "bad" }[q.l] || "") +
          '">' +
          q.l +
          "</strong>" +
          esc(q.s) +
          "</div>",
      )
      .join("");
    $("logs").scrollTop = $("logs").scrollHeight;
  } else if (tab === 1)
    $("logs").innerHTML = (
      whole() ? (actual()?.body || initialState).slice(7) : joints
    )
      .map((j, i) => {
        const g = whole() ? { names: jointNames, units: [] } : executor[arm],
          slide = g.units[i] === "m",
          v = j * (slide ? 1000 : 180 / Math.PI);
        return (
          '<div class="angle"><span>' +
          esc(g.names[i]) +
          '</span><progress value="' +
          clamp(slide ? v : v + 180, 0, 360) +
          '" max="360"></progress><span class="mono">' +
          v.toFixed(2) +
          (slide ? " mm" : "°") +
          "</span></div>"
        );
      })
      .join("");
  else
    (($("logs").innerHTML = "<pre></pre>"),
      ($("logs").firstChild.textContent = JSON.stringify(protocol(), null, 2)));
}
function setTab(n) {
  tab = n;
  $("tabs").innerHTML = ["运行日志", "关节状态", "协议消息", "物理数据"]
    .map((s, i) => btn("tab", s, "tab " + (n === i ? "chosen" : ""), i))
    .join("");
  renderLogs();
}
function tree() {
  const row = (id, icon, name, sub = false, col, group = false, last = false) =>
    '<div class="row ' +
    (sub ? "sub " : "") +
    (choice === id ? "active " : "") +
    (last ? "last " : "") +
    (hidden.has(id) ? "muted" : "") +
    '" data-action="inspect" data-v="' +
    id +
    '">' +
    (group ? ic(collapsed.has(id) ? "right" : "down", 14) : "") +
    ic(icon, 16, col) +
    "<b>" +
    name +
    "</b>" +
    (group
      ? ""
      : btn("hide", ic(hidden.has(id) ? "hidden" : "eye", 15), "", id)) +
    "</div>";
  const category = (id, ico, n, items) =>
    row(id, ico, n, false, undefined, true) +
    (collapsed.has(id)
      ? ""
      : items
          .map(([a, b, c, d], i) =>
            row(a, b, c, true, d, false, i === items.length - 1),
          )
          .join(""));
  $("tree").innerHTML =
    category("robots", "bot", "机器人", [
      ["robot", "bot", r().code + " " + (type === "2" ? "双臂" : r().name)],
    ]) +
    category("environment", "layers", "环境", [["table", "table", "实验台"]]) +
    category(
      "objects",
      "box",
      "物体 (" + objects.length + ")",
      objects.map((o) => [o.id, o.kind, o.name, hex(o.color)]),
    );
  $("project").innerHTML =
    ic("project", 17) + presets[sceneId] + ic("down", 14);
  $("footRobot").textContent =
    r().code + " · " + (activeRobot()?.name || r().name);
}
const whole = () => type === "g2";
let collisionView = false;
let initialState = [],
  jog = null;
const cameraNames = () => [
  "自由视角",
  "俯视图",
  "正视图",
  "侧视图",
  ...(whole() ? ["头部相机"] : []),
];
const armName = () => (arm === 0 ? "左臂" : "右臂");
const actual = () => jog?.reading?.whole || reading?.whole;
function statusStrip() {
  const s = actual(),
    base = s?.base_xyz_m;
  if ($("g2status"))
    $("g2status").textContent = base
      ? "行进 " +
        Math.round((dock + approach - base[1]) * 1000) +
        " mm  ·  接地 " +
        s.wheels +
        "/4  ·  " +
        (jog ? "整机试动" : armName())
      : "四轮转向  ·  2 × 7 轴  ·  " + armName();
  if ($("g2pose")) {
    const q = s?.body || initialState;
    $("g2pose").innerHTML = [
      [
        "底盘 X / Y",
        Math.round(q[0] * 1000) + " / " + Math.round(-q[2] * 1000) + " mm",
      ],
      ["车轮接地", s ? s.wheels + " / 4" : "待启动"],
      ["躯干屈伸", angle(q, "idx02_body_joint2")],
      ["头部俯仰", angle(q, "idx13_head_joint3")],
      ["左臂肘关节", angle(q, "idx24_arm_l_joint4")],
      ["右臂肘关节", angle(q, "idx64_arm_r_joint4")],
    ]
      .map(
        ([k, v]) =>
          '<div class="between"><span>' + k + "</span><b>" + v + "</b></div>",
      )
      .join("");
  }
}
function angle(q, name) {
  return ((q[7 + jointNames.indexOf(name)] * 180) / Math.PI).toFixed(1) + "°";
}
function bodyPanel() {
  $("panel").innerHTML =
    '<div class="pad wholePanel"><div class="between"><h3>智元 G2</h3><span class="pill">整机仿真</span></div><p class="minor">GenieSim · CRS / Omnipicker</p>' +
    `<section class="sourceCard"><div class="between"><b>G2.urdf</b><span>${g2Source.mass_kg.toFixed(2)} kg</span></div>
    <div class="minor">${g2Source.links} 连杆 · ${g2Source.moving} 活动关节 · ${g2Source.collision_count} 碰撞体</div>
    <div class="row">${btn("collision", ic("boxes", 15) + '<span id="toggleText">' + (collisionView ? "显示外观" : "显示碰撞体") + "</span>")}${btn("sourceInfo", "模型详情")}</div></section><div id="g2pose"></div>` +
    btn(
      "camera",
      ic("cam", 15) + (view === 4 ? "返回整机视角" : "头部相机"),
      "outline",
      view === 4 ? 0 : 4,
    ) +
    (jog
      ? btn("endJog", "退出试动并复位", "outline danger") +
        '<p class="minor">拖动滑块发送伺服目标。试动独立于抓放任务，退出即复位。</p><div id="sliders"></div>'
      : btn("jog", "整机试动 · 底盘与关节", "outline") +
        '<p class="minor">进入试动将重置本轮。底盘通过四轮驱动停靠，双臂共用躯干与底盘。</p>' +
        "<h3>执行资源</h3>" +
        resourceMap(executor)
          .map(
            (x) =>
              '<div class="between resource"><b>' +
              x.id +
              "</b><span>" +
              x.kind +
              "</span></div>",
          )
          .join("") +
        '<p class="minor">使用场景真值、URDF 碰撞体和仿真偏置补偿。夹爪联动由伺服近似。头部视角为虚拟相机。</p>') +
    "</div>";
  statusStrip();
  if (jog)
    for (const c of jog.controls) {
      const slide = c.id === "drive",
        factor = slide ? 1000 : 180 / Math.PI;
      const label = document.createElement("label"),
        value = document.createElement("b"),
        input = document.createElement("input");
      label.className = "between";
      label.textContent = c.label;
      label.append(value);
      input.type = "range";
      input.min = c.min;
      input.max = c.max;
      input.step = "any";
      input.value = c.value;
      input.dataset.jog = c.id;
      input.oninput = () => {
        c.value = Number(input.value);
        value.textContent =
          (c.value * factor).toFixed(1) + (slide ? " mm" : "°");
      };
      input.oninput();
      $("sliders").append(label, input);
    }
}
function startJog() {
  if (!target() || !tray()) {
    note("试动需要包含物体与托盘的工位");
    return;
  }
  reset();
  const controls = jogControls(executor);
  const group = { ...executor[arm], manual: controls.command };
  jog = {
    ...controls,
    time: 0,
    sim: dynamics(
      mj,
      objects,
      [],
      friction,
      target(),
      group.home,
      tray(),
      group,
    ),
  };
  $("status").textContent = "整机试动";
  setTab(1);
  bodyPanel();
}
function jogStep(delta) {
  jog.time += delta;
  const feedback = jog.sim.advance(jog.time, () => ({ width: 0.3, q: [] }));
  jog.reading = feedback;
  w.wholePose(feedback.whole.body);
  sync();
  statusStrip();
  if (tab === 1) renderLogs();
}
function endJog() {
  if (!jog) return;
  jog.sim.dispose();
  jog = null;
  reset();
}

function panel() {
  $("rightTabs").innerHTML = ["任务执行", "属性", ...(whole() ? ["整机"] : [])]
    .map((s, i) => btn("panel", s, "tab " + (right === i ? "chosen" : ""), i))
    .join("");
  if (right === 2 && whole()) return bodyPanel();
  if (right === 1) {
    const o = find(choice);
    $("panel").innerHTML =
      '<div class="pad"><h3>' +
      (o
        ? o.name
        : choice === "table"
          ? "实验台"
          : r().code + " · " + r().name) +
      "</h3>" +
      (o
        ? '<p class="minor">单位为毫米 · 桌面中心为原点</p>' +
          ["x", "z"]
            .map(
              (a, i) =>
                '<label class="between">' +
                (i ? "Y" : "X") +
                ' 轴 <b id="v' +
                a +
                '">' +
                Math.round(o[a] * (i ? -300 : 300)) +
                ' mm</b></label><input type="range" data-axis="' +
                a +
                '" min="' +
                (i ? -360 : -585) +
                '" max="' +
                (i ? 360 : 585) +
                '" value="' +
                Math.round(o[a] * (i ? -300 : 300)) +
                '">',
            )
            .join("") +
          "<label>尺寸（长 × 宽 × 高）</label>" +
          [o.w, o.d, o.h].map((x) => Math.round(x * 300)).join(" × ") +
          " mm" +
          btn(
            "assign",
            ic("target", 16) +
              (o.kind === "tray" ? "设为放置托盘" : "设为抓取目标"),
            "outline",
          ) +
          btn("delete", ic("trash", 16) + "删除物体", "outline danger")
        : choice === "table"
          ? "<p>尺寸 1290 × 834 mm</p>" + btn("scenes", "切换场景", "outline")
          : (whole()
              ? "<p>四轮移动底盘 · 双臂双夹爪</p>" +
                btn("panel", "查看整机状态", "outline", 2)
              : "<p>固定基座 · 平行夹爪</p>") +
            btn("robot", ic("swap") + "切换构型", "outline") +
            btn("objects", "场景物体", "outline")) +
      "</div>";
    return;
  }
  const state = error
    ? "异常"
    : t === duration
      ? "已完成"
      : playing
        ? "执行中"
        : t
          ? "已暂停"
          : "待执行";
  const sys = (i, n, s, v) =>
    '<div class="system"><span>' +
    ic(i, 18) +
    "</span><div><b>System " +
    n +
    '</b><div class="minor">' +
    s +
    "</div></div><small>" +
    v +
    "</small></div>";
  $("panel").innerHTML =
    '<div class="pad"><div class="between"><h3>任务目标</h3><span class="pill ' +
    (error ? "fail" : t === duration ? "" : "wait") +
    '">' +
    state +
    "</span></div>" +
    btn(
      "task",
      ic("target", 18) +
        "<span>" +
        (target() && tray()
          ? "将" + target().name + "放入" + tray().name + "中"
          : "请选择抓取物体和托盘") +
        "</span>" +
        ic("pencil", 14),
      "task",
    ) +
    btn(
      "language",
      ic("brain", 16) + "自然语言指令" + ic("right", 14),
      "language",
    ) +
    '</div><div class="pad"><div class="between"><h3>执行步骤</h3><span class="minor">' +
    step() +
    ' / 6</span></div><div class="steps">' +
    stages
      .map(
        (s, i) =>
          '<div class="step ' +
          (step() > i ? "done" : i === step() ? "now" : "") +
          '"><em>' +
          (i < step() ? ic("check", 14) : i + 1) +
          "</em>" +
          s +
          (step() === i
            ? "<small>" +
              (error
                ? "已中止"
                : playing
                  ? "执行中"
                  : t
                    ? "暂停"
                    : "准备就绪") +
              "</small>"
            : "") +
          "</div>",
      )
      .join("") +
    "</div>" +
    (whole()
      ? btn(
          "panel",
          ic("activity", 15) + '<span id="g2status"></span>' + ic("right", 14),
          "language",
          2,
        )
      : "") +
    btn("disturb", ic("disturb", 16) + "扰动目标 · 5 cm", "outline") +
    '</div><div class="pad" id="systems"><div class="between"><h3>系统状态</h3>' +
    btn("settings", ic("sliders", 16)) +
    "</div>" +
    sys(
      "brain",
      2,
      "任务规划",
      esc(issued?.model || modes[issued?.planner] || "手动任务"),
    ) +
    sys("way", 1, "技能执行", "接触抓放") +
    sys(
      "cpu",
      0,
      whole() ? "整机伺服" : activeRobot() ? "关节位置伺服" : "运动控制",
      whole()
        ? armName() + " · 7 轴"
        : type === "2"
          ? (arm ? "右臂" : "左臂") + " · IK"
          : r().name,
    ) +
    "</div>";
  if (whole()) statusStrip();
  $("panel").querySelector("[data-action=disturb]").disabled =
    t >= 2.9 || !target() || !!error;
}
function chrome() {
  $("play").innerHTML =
    ic(playing ? "pause" : "play", 15) +
    (playing
      ? "暂停"
      : t === duration
        ? "重播"
        : t && !error
          ? "继续"
          : "运行");
  $("speed").innerHTML = speed + "× " + ic("down", 13);
  $("status").textContent = error
    ? "任务中止"
    : playing
      ? "仿真运行中"
      : t === duration
        ? "任务完成"
        : t
          ? "仿真暂停"
          : "仿真就绪";
  $("status").style.color = error ? "#a8361f" : "";
  panel();
}
const pos = (x, y, z) => ({ x, y, z }),
  home = (i) => executor[i].home;
const top = (o, extra = 0) => pos(o.x, o.h / 2 + extra, o.z);
const dest = () => pos(tray().x, target().h / 2 + 0.144, tray().z);
let origin = null;
function curve(u) {
  return carry(origin || top(target()), dest(), u);
}
function motion(time) {
  return plan.command(time);
}
function trace() {
  w.trace(
    target() && tray()
      ? Array.from({ length: 65 }, (_, i) => curve(i / 64))
      : [],
    !!(
      target() &&
      tray() &&
      path &&
      !hidden.has(targetId) &&
      !hidden.has(trayId)
    ),
  );
}
function sync() {
  w.sync(objects, choice, hidden);
}
function placement() {
  try {
    const prev = t ? plan?.command(t).q : null;
    plan = planPick(
      executor,
      objects,
      target(),
      tray(),
      t ? executor[arm].id : null,
      t,
      replan,
      prev,
    );
    arm = plan.arm;
    return "";
  } catch (e) {
    return e.message;
  }
}
let replan = null;
function update() {
  const o = target(),
    d = tray(),
    s = step();
  let p = home(arm),
    width = 0.46;
  if (o && d && t > 0 && !error && sim) {
    // A frame just short of a sample boundary may round up to it in the
    // 2 ms solver. Resume at the first sample not yet recorded.
    const tick0 = metrics.length + 1;
    for (let k = tick0; k <= Math.floor(t * 20 + 1e-6); k++) {
      const sample = sim.advance(k / 20, motion);
      metrics.push({
        time: sample.time,
        height: sample.height,
        contacts: sample.contacts,
        width: sample.width * 0.3,
        actual_xyz_m: [sample.p.x * 0.3, -sample.p.z * 0.3, sample.p.y * 0.3],
        // Object centres in the same Z-up frame as the planner observation.
        object_xyz_m: Object.fromEntries(
          objects
            .filter((item) => item.kind !== "tray")
            .map((item) => [
              item.id,
              [item.x * 0.3, -item.z * 0.3, (item.y + item.h / 2) * 0.3],
            ]),
        ),
        whole: sample.whole,
        joint_feedback: sample.whole
          ? sample.q
          : sample.q
            ? activeRobot().feedback(sample.q)
            : undefined,
        joint_setpoint: motion(sample.time).q,
      });
    }
    reading = sim.advance(t, motion);
    p = reading.p;
    width = reading.width;
  }
  $("meter").innerHTML =
    ic("activity", 15) +
    "<span>指垫接触 <b>" +
    (reading?.contacts || 0) +
    "/2</b></span><i></i><span>高度 <b>" +
    Math.round((reading?.height || 0) * 1000) +
    " mm</b></span><i></i><span>μ <b>" +
    friction.toFixed(2) +
    "</b></span>";
  $("meter").classList.toggle("holding", reading?.contacts === 2);
  $("meter").classList.toggle("slip", friction < 0.1);
  if (t >= 2.9 && $("panel").querySelector("[data-action=disturb]"))
    $("panel").querySelector("[data-action=disturb]").disabled = true;
  if (whole()) {
    w.wholePose(reading?.whole?.body || initialState);
    joints = reading?.q || executor[arm].initial;
    statusStrip();
  } else
    for (let i = 0; i < bases(type).length; i++) {
      const j = w.pose(
        i,
        i === arm ? p : home(i),
        i === arm ? width : 0.46,
        reading?.q,
      );
      if (i === arm) joints = j;
    }
  lastPose = p;
  sync();
  $("runtime").innerHTML = ic("clock", 13) + stamp();
  if (s !== phase) {
    phase = s;
    if (s === 6 && o && d) {
      const placed =
        Math.abs(o.x - d.x) < (d.w - o.w) / 2 - 0.05 &&
        Math.abs(o.z - d.z) < (d.d - o.d) / 2 - 0.05 &&
        Math.abs(o.y - 0.059) < 0.006 &&
        reading?.stable >= 1 &&
        reading.peak > 0.08 &&
        reading.grasped;
      const issue = whole() ? wholeError(reading.whole) : "";
      if (issue) error = issue;
      else if (!placed)
        error = !reading?.grasped
          ? "双指未夹住物体"
          : reading.peak < 0.08
            ? "抓取失败 · 物体滑落"
            : "放置失败 · 未在托盘内稳定 1 秒";
      log(
        "峰值高度 " +
          Math.round(reading.peak * 1000) +
          " mm · 夹爪摩擦 μ " +
          friction.toFixed(2),
        "SYS",
      );
    }
    if (reading?.whole && s === 1)
      log(
        "四轮接地 " +
          reading.whole.wheels +
          "/4 · 停靠误差 " +
          (reading.whole.docking_error_m * 1000).toFixed(2) +
          " mm",
        "SYS",
      );
    if (reading && s === 3)
      log("夹爪闭合 · " + reading.contacts + " 个指垫接触", "SYS");
    if (error) note(error);
    if (t)
      log(
        error || stages[s] || "验证通过 · 目标已放入托盘",
        error ? "WARN" : s === 6 ? "DONE" : "INFO",
      );
    if (t)
      event(error ? "failed" : s === 6 ? "completed" : "progress", {
        stage: stages[s],
        reason: error || undefined,
      });
    if (s === 6) {
      playing = false;
      history.unshift({
        robot: r().name,
        task: o.name,
        arm,
        corrections,
        at: stamp(),
        peak: Math.round(reading.peak * 1000),
        mass_g: Math.round((o.mass ?? 0.12) * 1000),
        reason: error,
        friction,
        result: error ? "未通过" : "完成",
      });
      saveHistory();
    }
    chrome();
  }
  if (tab > 0) renderLogs();
}

let lastPose;
function saveHistory() {
  try {
    localStorage.setItem(
      "el-physics-runs",
      JSON.stringify(history.slice(0, 100)),
    );
  } catch {}
}
try {
  const saved = JSON.parse(localStorage.getItem("el-physics-runs") || "[]");
  if (Array.isArray(saved))
    history = saved
      .filter(
        (h) =>
          h &&
          [h.robot, h.task, h.at, h.result].every(
            (v) => typeof v === "string" && !/[<>]/.test(v),
          ) &&
          [h.corrections, h.peak, h.friction].every(Number.isFinite),
      )
      .slice(0, 100);
} catch {}
// Restoring a run preserves the layout edited before play, but rolls back live disturbances.
function reset() {
  if (
    issued &&
    (issued.goal.target !== targetId || issued.goal.destination !== trayId)
  ) {
    issued = null;
    draft = "";
  }
  events = [];
  runID = "run_" + Date.now().toString(36) + "_" + ++run;
  event("goal", { goal: currentGoal() });
  sim?.dispose();
  sim = null;
  reading = null;
  metrics = [];
  for (const o of objects) {
    o.x = o.x0;
    o.z = o.z0;
    o.y = 0;
    o.rotation = null;
  }
  playing = false;
  origin = null;
  t = 0;
  error = "";
  phase = -1;
  arm = 0;
  corrections = 0;
  replan = null;
  logs = [];
  plan = null;
  const issue = placement();
  tree();
  trace();
  update();
  if (issued)
    log(
      "System 2 · " +
        (issued.model || modes[issued.planner]) +
        " · " +
        issued.instruction,
      "SYS",
    );
  log("MuJoCo 物理引擎就绪 · 500 Hz 仿真步频", "SYS");
  log("已加载 " + r().code + " " + r().name + " · 平行夹爪", "INFO");
  log(issue || "技能就绪 · 接触抓放", issue ? "WARN" : "DONE");
}
function build() {
  collisionView = false;
  executor = whole() ? g2Groups() : groups(type, activeRobot());
  initialState = whole() ? parked(executor) : [];
  stages[0] = whole() ? "底盘停靠与躯干调姿" : "定位目标";
  view = 0;
  states();
  $("tiles").innerHTML = (whole() ? [6, 7, 1, 3, 4, 5] : [0, 1, 2, 3, 4, 5])
    .map((i) => btn("new", art(i) + defs[i][1], "", i))
    .join("");
  w.buildRobot(type, activeRobot());
  w.fit();
  w.rebuild(objects);
  hidden.clear();
  choice = null;
  right = 0;
  reset();
}
function scene(n) {
  issued = null;
  draft = "";
  if (n === 3) type = "g2";
  else if (whole()) type = "7";
  sceneId = n;
  objects = [
    object(n === 1 ? 3 : 0, 0.16, 0.63, "a"),
    object(4, 1.29, 0.1, "b"),
  ];
  if (n === 3)
    objects = [
      object(6, 0.93, -0.86, "a"),
      object(4, 0, -0.83, "b"),
      object(7, -0.93, -0.86, "c"),
    ];
  if (n === 0)
    objects.push(object(1, -0.69, -0.95, "c"), object(3, -1.38, 0.81, "d"));
  if (n === 1)
    objects.push(
      object(0, 0.64, -0.94, "e"),
      object(3, -0.17, -0.86, "f"),
      object(1, -0.64, 0.87, "g"),
    );
  for (const o of objects) {
    o.x0 = o.x;
    o.z0 = o.z;
  }
  targetId = "a";
  trayId = "b";
  build();
}
function check() {
  if (!mj) {
    note("MuJoCo 正在加载");
    return false;
  }
  if (t === duration || error) reset();
  if (!t && sim) return true;
  if (!t) {
    const err = placement();
    if (err) {
      error = err;
      event("failed", { reason: err });
      note(err);
      log(err, "WARN");
      chrome();
      return false;
    }
    origin = top(target());
    try {
      sim = dynamics(
        mj,
        objects,
        bases(type),
        friction,
        target(),
        home(arm),
        tray(),
        whole() ? executor[arm] : activeRobot(),
      );
    } catch (e) {
      error = "无法建立物理场景";
      event("failed", { reason: error });
      log(error, "WARN");
      chrome();
      console.error(e);
      return false;
    }
    event("accepted", {
      resources: plan.binding,
      group: executor[arm].id,
      commands: ["tcp_path", "set_width"],
      frame: "world_z_up",
    });
    for (const k of [targetId, trayId, "robot"]) hidden.delete(k);
    tree();
    trace();
    log(
      "定位目标 · 已绑定" +
        (whole()
          ? armName()
          : type === "2"
            ? arm
              ? "右臂"
              : "左臂"
            : r().name),
    );
  }
  return true;
}
function relocate(o, x, z) {
  if (!o) return;
  if (!t && sim) {
    playing = false;
    reset();
  }
  if (error && !t) {
    error = "";
    chrome();
  }
  if (error || t >= 2.9 || (t && o.id !== targetId)) {
    note("请先重置，再编辑场景");
    return;
  }

  x = clamp(x, -2.11 + o.w / 2, 2.11 - o.w / 2);
  z = clamp(z, -1.35 + o.d / 2, 1.35 - o.d / 2);
  o.x = x;
  o.z = z;
  if (!t) {
    o.x0 = x;
    o.z0 = z;
  }
  if (t) {
    origin = top(o);
    sim?.moveTarget(o);
    if (t >= 1) replan = { t, p: lastPose };
    const err = placement();
    if (err) {
      playing = false;
      error = err;
      event("failed", { reason: err });
      log(err, "WARN");
      note(err);
      chrome();
    } else {
      corrections++;
      event("replanned", {
        group: executor[arm].id,
        target_xyz_m: [o.x * 0.3, -o.z * 0.3, o.h * 0.15],
      });
    }
  }
  if ($("vx")) {
    $("vx").textContent = Math.round(o.x * 300) + " mm";
    $("vz").textContent = Math.round(-o.z * 300) + " mm";
    document.querySelector("[data-axis=x]").value = o.x * 300;
    document.querySelector("[data-axis=z]").value = -o.z * 300;
  }
  sync();
  trace();
}
function moveMode(m) {
  tool = m;
  w.move(m === "move");
  states();
}
function states() {
  $("collisionView").hidden = !whole();
  $("collisionView").setAttribute("aria-pressed", String(collisionView));
  $("collisionView").title = collisionView
    ? "恢复机器人外观"
    : "显示 URDF 碰撞体";
  $("collisionView").classList.toggle("active", collisionView);
  for (const [key, on] of Object.entries({
    select: tool === "select",
    move: tool === "move",
    grid,
    path,
  }))
    document
      .querySelector("[data-action=" + key + "]")
      .classList.toggle("active", on);
  $("view").innerHTML = ic("box", 16) + cameraNames()[view] + ic("down", 14);
}
const modal = $("modal");
const item = (a, v, i, name, desc = "", selected = false) =>
  btn(
    a,
    (icons[i] ? ic(i, 22) : i) +
      "<div><h4>" +
      name +
      '</h4><div class="minor">' +
      desc +
      "</div></div>" +
      ic(selected ? "check" : "right", 16),
    "item " + (selected ? "selected" : ""),
    v,
  );
function show(title, content) {
  if (playing) {
    playing = false;
    event("paused");
    chrome();
  }
  modal.innerHTML =
    '<div class="between"><h3>' +
    title +
    "</h3>" +
    btn("close", ic("x")) +
    "</div>" +
    content;
  modal.showModal();
}
function download(name, content, xml = "") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([xml ? content : JSON.stringify(content, null, 2)], {
      type: xml ? "application/xml" : "application/json",
    }),
  );
  a.download = name + (xml || ".json");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2500);
}
function pick(id) {
  choice = id;
  right = id ? 1 : 0;
  tree();
  sync();
  panel();
}
async function saveProject(project) {
  try {
    if (activeRobot()) project.robot = await packRobot(custom);
    download("RUA-SIM", project);
  } catch (e) {
    note("无法保存模型资源");
  }
}
let connection = {
  mode: "local",
  url: "",
  model: "",
  key: "",
  skill: "goal.skill",
  target: "goal.target",
  destination: "goal.destination",
};
let issued = null,
  draft = "",
  pending,
  events = [],
  runID = "";
function plannerSettings() {
  show(
    "规划服务 · System 2",
    '<div class="flow"><b>任务指令</b> → <b>规划服务</b> → <b>目标校验</b></div>' +
      '<label>接入方式</label><select id="mode">' +
      Object.entries(modes)
        .map(([key, v]) => '<option value="' + key + '">' + v + "</option>")
        .join("") +
      "</select>" +
      '<div id="remote"><label>完整请求地址 · POST</label><input id="url" type="url" placeholder="https://…/v1/chat/completions">' +
      '<div id="chat"><label>模型名称</label><input id="model" placeholder="服务提供的模型 ID"></div>' +
      '<label>API Key · 可选，仅本页内存使用</label><input type="password" id="key" autocomplete="off">' +
      '<div id="http"><label>响应映射 · 技能 / 物体 / 托盘</label><div class="coords"><input id="skill"><input id="target"><input id="destination"></div></div>' +
      '<p class="minor">仅向以上地址发送指令与场景物体清单。直连需要服务允许跨域，密钥不会写入项目或日志。</p></div>' +
      '<p id="local">用颜色、形状或 #ID 指定一个目标和托盘，可离线执行。</p>' +
      '<p id="notice" role="alert"></p><button class="primary" id="saveConnection">应用并编辑指令</button>',
  );
  for (const [k, v] of Object.entries(connection)) $(k).value = v;
  const render = () => {
    for (const id of ["local", "chat", "http"])
      $(id).hidden = $("mode").value !== id;
    $("remote").hidden = $("mode").value === "local";
  };
  $("mode").onchange = () => {
    render();
    $("key").value = "";
    if (
      $("mode").value === "chat" &&
      location.protocol === "http:" &&
      location.hostname === "127.0.0.1" &&
      !$("url").value
    )
      $("url").value = location.origin + "/v1/chat/completions";
  };
  $("url").oninput = () => ($("key").value = "");
  render();
  $("saveConnection").onclick = () => {
    const c = Object.fromEntries(
      Object.keys(connection).map((k) => [k, $(k).value.trim()]),
    );
    try {
      validateConfig(c);
      connection = c;
      modal.close();
      language();
    } catch (e) {
      $("notice").textContent = e.message;
    }
  };
}
function language() {
  show(
    "自然语言任务",
    '<div class="between planmode"><span>System 2　·　' +
      modes[connection.mode] +
      (connection.mode === "chat" ? " · " + esc(connection.model) : "") +
      "</span>" +
      btn("connection", ic("sliders", 15) + "配置服务") +
      "</div>" +
      '<label for="instruction">抓放指令</label><textarea id="instruction" rows="2" maxlength="500" placeholder="把橙色方块放入托盘"></textarea>' +
      '<div class="refs">' +
      objects
        .map(
          (o) =>
            '<button data-ref="' +
            o.id +
            '"><i style="background:' +
            hex(o.color) +
            '"></i>' +
            o.name +
            " #" +
            o.id +
            "</button>",
        )
        .join("") +
      "</div>" +
      '<p class="minor">' +
      (connection.mode === "local"
        ? "离线规则支持单次抓放。点击物体可快速生成指令。"
        : "生成任务将向 " +
          esc(new URL(connection.url).host) +
          " 发送指令与初始物体清单。") +
      "</p>" +
      '<div id="preview" role="status"></div><div class="inbar"><button id="ask" class="primary">生成任务</button><button id="execute" class="primary" hidden>运行仿真</button><button id="accept" hidden>仅应用</button>' +
      btn("task", "手动选择") +
      "</div>",
  );
  const input = $("instruction"),
    notice = $("preview"),
    ask = $("ask"),
    exec = $("execute"),
    apply = $("accept");
  const sentence = (a, b) =>
    a && b ? "把" + a.name + " #" + a.id + " 放入" + b.name + " #" + b.id : "";
  input.value = draft || sentence(target(), tray());
  let packet,
    source = target(),
    dest = tray();
  const clear = () => {
    draft = input.value;
    pending?.abort();
    notice.textContent = "";
    ask.hidden = false;
    ask.disabled = false;
    exec.hidden = apply.hidden = true;
    ask.textContent = "生成任务";
  };
  input.oninput = clear;
  for (const b of modal.querySelectorAll("[data-ref]"))
    b.onclick = () => {
      const o = find(b.dataset.ref);
      if (o.kind === "tray") dest = o;
      else source = o;
      input.value = sentence(source, dest);
      clear();
    };
  ask.onclick = async () => {
    clear();
    const ac = (pending = new AbortController());
    ask.disabled = true;
    ask.textContent = "正在规划…";
    try {
      const snapshot = objects.map((o) => ({ ...o, x: o.x0, z: o.z0 }));
      const result = await requestGoal(
        connection,
        input.value.trim(),
        observation(snapshot),
        ac.signal,
      );
      if (ac.signal.aborted || !notice.isConnected) return;
      packet = result;
      const a = snapshot.find((o) => o.id === packet.goal.target),
        b = snapshot.find((o) => o.id === packet.goal.destination);
      const { group } = planPick(executor, snapshot, a, b);
      notice.className = "success";
      notice.textContent =
        a.name +
        " #" +
        a.id +
        " → " +
        b.name +
        " #" +
        b.id +
        "\n" +
        r().code +
        " · " +
        group.id +
        " · 取放路径可达 · " +
        packet.latency_ms +
        " ms";
      ask.hidden = true;
      exec.hidden = apply.hidden = false;
    } catch (e) {
      if (!ac.signal.aborted) {
        notice.className = "problem";
        notice.textContent = e.message;
      }
    } finally {
      if (ac === pending) {
        ask.disabled = false;
        ask.textContent = "生成任务";
      }
    }
  };
  function commit(start) {
    if (!packet || !notice.isConnected) return;
    targetId = packet.goal.target;
    trayId = packet.goal.destination;
    issued = packet;
    modal.close();
    pick(null);
    reset();
    setTab(0);
    if (start) dispatch("play");
  }
  exec.onclick = () => commit(true);
  apply.onclick = () => commit(false);
}
function currentGoal() {
  return (
    issued?.goal || {
      skill: "pick_place",
      target: targetId,
      destination: trayId,
    }
  );
}
function event(kind, detail = {}) {
  events.push({
    type: kind,
    sequence: events.length + 1,
    sim_ms: Math.round(t * 1000),
    ...detail,
  });
}
function protocol() {
  const g = executor[arm];
  return {
    version: "1.0",
    run_id: runID,
    goal_id: runID + "_goal",
    planner: issued?.planner || "manual",
    goal: currentGoal(),
    state: error
      ? "failed"
      : t === duration
        ? "completed"
        : playing
          ? "running"
          : t
            ? "paused"
            : "ready",
    reason: error || undefined,
    stage: stages[step()],
    corrections,
    result: reading
      ? {
          bilateral: reading.grasped,
          peak_m: reading.peak,
          stable_ms: Math.round(reading.stable * 1000),
        }
      : undefined,
    binding: {
      profile: activeRobot()?.name || r().code,
      group: g.id,
      opening_m: g.opening,
      joints: g.names,
      units: g.units,
      urdf_chain:
        type === "custom"
          ? g.chain.map((j) => ({
              link: j.child,
              mass_kg: j.physics?.body?.mass ?? (j.type === "fixed" ? 0 : 0.12),
              urdf_inertia: !!j.physics?.body,
              primitives: j.physics?.collisions.length,
              ignored_meshes: j.physics?.skippedMeshes,
            }))
          : undefined,
    },
    resources: resourceMap(executor),
    whole: whole()
      ? { urdf: g2Source, joint_order: jointNames, feedback: reading?.whole }
      : undefined,
    request: issued || undefined,
    events,
  };
}
modal.addEventListener("close", () => {
  if (!modal.open) {
    pending?.abort();
    if ($("key")) $("key").value = "";
  }
});

function dispatch(a, v) {
  if (
    jog &&
    ![
      "collision",
      "sourceInfo",
      "saveURDF",
      "saveMJCF",
      "camera",
      "tab",
      "fold",
      "zoomIn",
      "zoomOut",
      "grid",
      "path",
      "fit",
      "expand",
      "view",
      "close",
    ].includes(a)
  )
    endJog();
  const n = Number(v);
  if (modal.open && a !== "apply") {
    pending?.abort();
    modal.close();
  }
  switch (a) {
    case "collision": {
      if (!whole()) break;
      collisionView = !collisionView;
      const count = w.collisions(collisionView);
      if ($("toggleText"))
        $("toggleText").textContent = collisionView ? "显示外观" : "显示碰撞体";
      states();
      note(
        collisionView ? `橙色显示 ${count} 个 URDF 碰撞体` : "已恢复机器人外观",
      );
      break;
    }
    case "sourceInfo": {
      const s = g2Source,
        c = s.collisions;
      show(
        "智元 G2 · URDF 模型",
        `<p>AgibotTech / GenieSim · ${s.name}</p>
        <div class="sourceCard"><b>G2.urdf</b><p>${s.links} 个连杆 · ${s.joints} 个关节 · 总质量 ${s.mass_kg.toFixed(3)} kg<br>${s.moving} 个活动关节中有 ${s.mimic} 个跟随关节</p>
        <b>${s.collision_count} 个碰撞体</b><p>${c.sphere} 个球体 · ${c.cylinder} 个圆柱 · ${c.box} 个盒体 · ${c.mesh} 个网格凸包</p>
        <div class="minor">SHA-256</div><code>${s.sha256}</code></div>
        <p>可视模型来自 ${s.visual_meshes} 个精简 DAE。MuJoCo 使用原始惯性数据并修正不满足三角条件的惯量。轮胎接触和伺服参数为仿真设置。夹爪按 mimic 比率驱动，未求解 ${s.loops} 个闭链约束。自碰撞检查仅覆盖部分连杆。</p>
        <p class="minor">URDF 的原始网格随源码包提供。MJCF 包含当前工位初始布局和碰撞网格，使用 start 关键帧复位，不含任务控制器。</p>` +
          btn("saveURDF", ic("download", 16) + "下载 G2.urdf", "outline") +
          btn(
            "saveMJCF",
            ic("download", 16) + "下载 MuJoCo 工位 XML",
            "outline",
          ),
      );
      break;
    }
    case "saveURDF":
      download("G2", g2XML, ".urdf");
      break;
    case "saveMJCF":
      download(
        "RUA-SIM-G2",
        stationXML(objects, executor[arm], friction),
        ".xml",
      );
      break;
    case "jog":
      startJog();
      break;
    case "endJog":
      break;
    case "home":
      right = 0;
      pick(null);
      view = 0;
      w.fit();
      states();
      break;
    case "play":
      if (playing) {
        playing = false;
        event("paused");
      } else if (check()) {
        if (t) event("resumed");
        playing = true;
        prev = performance.now();
      }
      chrome();
      break;
    case "step":
      playing = false;
      if (check()) {
        t = ends[step() + 1];
        update();
      }
      break;
    case "reset":
      reset();
      note("场景已重置");
      break;
    case "speed":
      speed = { 1: 1.5, 1.5: 2, 2: 0.5, 0.5: 1 }[speed];
      chrome();
      break;
    case "fold":
      $("console").classList.toggle("fold");
      break;
    case "tab":
      setTab(n);
      break;
    case "panel":
      right = n;
      panel();
      break;
    case "pick":
      pick(v);
      break;
    case "inspect":
      if (["robots", "environment", "objects"].includes(v)) {
        collapsed.has(v) ? collapsed.delete(v) : collapsed.add(v);
        tree();
      } else if (v === "robot") dispatch("robot");
      else pick(v);
      break;
    case "hide":
      hidden.has(v) ? hidden.delete(v) : hidden.add(v);
      tree();
      sync();
      trace();
      break;
    case "select":
    case "move":
      moveMode(a);
      break;
    case "drag":
      relocate(find(v[0]), v[1], v[2]);
      break;
    case "grid":
      grid = !grid;
      w.grid(grid);
      states();
      break;
    case "path":
      path = !path;
      trace();
      states();
      break;
    case "fit":
      view = 0;
      w.fit();
      states();
      break;
    case "view":
      show(
        "相机视角",
        cameraNames()
          .map((s, i) => item("camera", i, "cam", s, "", view === i))
          .join(""),
      );
      break;
    case "camera":
      view = n;
      w.fit(n);
      states();
      if (whole() && right === 2) bodyPanel();
      break;
    case "expand":
      document.body.classList.toggle("large");
      break;
    case "zoomIn":
    case "zoomOut":
      w.zoom(a === "zoomIn" ? 1.1 : 1 / 1.1);
      break;
    case "disturb": {
      if (t >= 2.9 || !target() || error) break;
      const o = target(),
        x = o.x + (o.x < 0.7 ? 1 : -1) / 6;
      relocate(o, x, o.z);
      if (!error) {
        if (t) {
          log("目标偏移 50 mm · 更新接近路径", "SYS");
        } else log("目标位置已调整 50 mm", "SYS");
        note(t ? "检测到偏移 · 已更新路径" : "目标已移动 5 cm");
      }
      break;
    }
    case "urdf":
      inspectURDF(
        ic,
        download,
        (robot) => {
          installRobot(robot);
          build();
          const issue = plan ? "" : logs.at(-1)?.s;
          note(issue || "URDF 已绑定 · 取放路径可达");
        },
        activeRobot(),
        () => {
          scene(3);
          note("已加载 G2.urdf 整机工位");
        },
      );
      break;
    case "robot":
      show(
        "切换机器人构型",
        "<p>G2 将载入专用工位。其余构型保留当前布局，切换后执行进度复位。</p>" +
          item(
            "scene",
            3,
            "bot",
            "智元 G2 · 整机仿真",
            "四轮底盘 · 躯干 · 头部 · 双臂与双夹爪",
            whole(),
          ) +
          item(
            "urdf",
            "",
            "boxes",
            "导入 URDF",
            "关节试动 · 末端与夹爪映射 · 绑定执行组",
          ) +
          (custom ? ["custom", "6", "7", "2"] : ["6", "7", "2"])
            .map((k) =>
              item(
                "profile",
                k,
                "bot",
                robots[k].code + " · " + robots[k].name,
                k === "custom"
                  ? "URDF · 关节位置伺服"
                  : k === "2"
                    ? "双执行组 · 自动选臂，单臂执行"
                    : k === "6"
                      ? "固定基座 · 平行夹爪"
                      : "冗余臂姿态 · 平行夹爪",
                k === type,
              ),
            )
            .join(""),
      );
      break;
    case "profile":
      if (whole()) sceneId = 0;
      type = v;
      build();
      note("已加载 " + r().name);
      break;
    case "scenes":
      show(
        "场景模板",
        "<p>选择模板会重建桌面，当前布局可先保存为项目。</p>" +
          presets
            .map((s, i) =>
              item(
                "scene",
                i,
                "layers",
                s,
                [
                  "方块、圆柱和托盘",
                  "多物品分拣",
                  "单个目标和托盘",
                  "加载智元 G2、双侧目标与托盘",
                ][i],
                i === sceneId,
              ),
            )
            .join("") +
          item(
            "objects",
            "",
            "box",
            "管理当前物体",
            "查看、编辑或添加场景物体",
          ),
      );
      break;
    case "scene":
      scene(n);
      break;
    case "objects":
      show(
        "场景物体",
        objects
          .map((o) =>
            item(
              "pick",
              o.id,
              art(o.type),
              o.name,
              "X " +
                Math.round(o.x * 300) +
                " · Y " +
                Math.round(-o.z * 300) +
                " mm",
            ),
          )
          .join("") + btn("add", ic("plus") + "添加物体", "outline"),
      );
      break;
    case "skills":
      show(
        "技能库",
        "<p>当前使用本地几何规划。选择技能查看输入与执行方式。</p>" +
          item(
            "task",
            "",
            "path",
            "抓取与放置",
            "pick_place · 当前任务",
            true,
          ) +
          item("skill", 0, "target", "定位", "locate · 场景坐标") +
          item("skill", 1, "way", "接近与抓取", "grasp · 逆运动学") +
          item("skill", 2, "box", "搬运与释放", "place · 规划轨迹") +
          item(
            "policyInfo",
            "",
            "brain",
            "可选 VLA 策略",
            "适配接口 · 未加载模型",
          ),
      );
      break;
    case "policyInfo":
      show(
        "可选 VLA 策略",
        "<p>当前由本地几何技能完成抓取。以下是预留网关的数据要求，已用模拟报文验证，尚未接入实际模型。</p>" +
          Object.values(policyTypes)
            .map(
              (s) =>
                '<div class="item"><div><h4>' +
                s.label +
                '</h4><div class="minor">' +
                s.groups +
                " 个执行组 · " +
                s.cameras.join(" / ") +
                "</div></div></div>",
            )
            .join("") +
          btn("skills", "返回技能库", "outline"),
      );
      break;
    case "skill":
      show(
        stages[[0, 1, 4][n]],
        "<p>" +
          [
            "直接读取目标的场景位置。执行前检查夹爪开度、托盘占用与路径可达性。",
            "内置构型采用解析逆解，URDF 采用阻尼最小二乘逆解与关节伺服。接近阶段支持 5 cm 横向扰动与重新定位。指垫通过接触摩擦力夹持物体。",
            "沿预设抬升曲线移动，在托盘内松开夹爪。MuJoCo 计算落下轨迹，检查是否在托盘内稳定至少 1 秒。",
          ][n] +
          "</p>" +
          btn("skills", "返回技能库", "outline"),
      );
      break;
    case "physics":
      show(
        "接触物理实验",
        "<p>两指由位置伺服驱动。改变指垫摩擦系数，比较同一条轨迹能否抬起物体。</p>" +
          item(
            "friction",
            "1",
            "box",
            "标准抓取 · μ 1.00",
            "默认指垫，稳定摩擦接触",
            friction === 1,
          ) +
          item(
            "friction",
            "0.02",
            "activity",
            "低摩擦 · μ 0.02",
            "容易滑落，观察目标离地高度",
            friction === 0.02,
          ) +
          '<label>目标质量（克）</label><input type="number" id="mass" min="20" max="1000" step="10" value="' +
          Math.round((target()?.mass ?? 0.12) * 1000) +
          '"><p class="minor">选择预设或应用质量将重置本轮。重力 9.81 m/s²，步长 2 ms。高度取物体中心相对初始值。</p>' +
          btn("friction", "应用质量并重置", "primary", friction),
      );
      break;
    case "friction": {
      const mass = Number($("mass").value);
      if (!Number.isFinite(mass) || mass < 20 || mass > 1000) {
        note("质量范围 20～1000 克");
        break;
      }
      friction = n;
      if (target()) target().mass = mass / 1000;
      pick(null);
      reset();
      setTab(3);
      note("物理参数已应用");
      break;
    }
    case "language":
      language();
      break;
    case "connection":
      plannerSettings();
      break;
    case "settings":
      show(
        "工作台配置",
        item(
          "connection",
          "",
          "brain",
          "规划服务 · System 2",
          modes[connection.mode] + " · 指令与协议映射",
        ) +
          item(
            "robot",
            "",
            "bot",
            r().code + " · " + r().name,
            "切换本体配置",
          ) +
          item("task", "", "target", "任务目标", "绑定抓取物体与托盘") +
          item(
            "configGrid",
            "",
            "grid",
            "地面网格",
            grid ? "已开启" : "已关闭",
            grid,
          ) +
          item(
            "configPath",
            "",
            "path",
            "搬运轨迹",
            path ? "已开启" : "已关闭",
            path,
          ) +
          item("save", "", "save", "保存项目", "导出本地 JSON") +
          item("load", "", "folder", "打开项目", "导入之前保存的场景"),
      );
      break;
    case "configGrid":
      dispatch("grid");
      dispatch("settings");
      break;
    case "configPath":
      dispatch("path");
      dispatch("settings");
      break;
    case "experiments":
      show(
        "实验记录",
        "<p>本机最近的任务记录 · 接触物理</p>" +
          (history.length
            ? history
                .slice(0, 10)
                .map(
                  (h, i) =>
                    '<div class="item"><div><b>#' +
                    (history.length - i) +
                    "　" +
                    h.robot +
                    " · " +
                    h.task +
                    '</b><div class="minor">' +
                    h.at +
                    "　扰动 " +
                    h.corrections +
                    " 次" +
                    (h.friction
                      ? " · μ " + h.friction + " · 峰值 " + h.peak + " mm"
                      : "") +
                    '</div></div><span class="pill ' +
                    (h.result === "完成" ? "" : "fail") +
                    '">' +
                    h.result +
                    "</span></div>",
                )
                .join("") + btn("history", "导出历史记录", "outline")
            : "<p>完成一次抓放后，可在这里查看运行记录。</p>"),
      );
      break;
    case "help":
      show(
        "使用帮助",
        "<p>「自然语言指令」支持离线规则和外接规划服务，生成目标后可检查路径并运行。「机器人 → 导入 URDF → 配置执行组」可绑定末端和夹爪。</p><p>点击「运行」执行抓放。空格键可暂停或继续，单步按钮会推进到下一阶段。</p><p>拖拽空白处旋转视角，滚轮缩放。使用移动工具拖动物体，或选中物体后调整坐标。接近阶段点击「扰动目标」观察重新定位。</p><p>G2 的整机页可试动底盘、躯干、头部与手臂，头部相机为虚拟视角。G2 使用 URDF 碰撞几何和仿真偏置补偿。其他预置机械臂使用解析逆解。仿真结果不能直接用于硬件。</p>",
      );
      break;
    case "add":
      show(
        "添加物体",
        defs
          .map((d, i) =>
            item(
              "new",
              i,
              art(i),
              d[1],
              Math.round(d[2] === "gray" ? 312 : d[3] * 300) + " mm",
            ),
          )
          .join(""),
      );
      break;
    case "new": {
      const id = "obj" + ++serial,
        o = object(n, 0, 0, id);
      let spot;
      for (let z = 0.97; z >= -1.14 && !spot; z -= 0.22)
        for (let x = 1.94 - o.w / 2; x >= -1.95 + o.w / 2; x -= 0.22) {
          if (
            Math.abs(z) + o.d / 2 > 1.34 ||
            objects.some(
              (j) =>
                Math.abs(x - j.x0) < (o.w + j.w) / 2 + 0.05 &&
                Math.abs(z - j.z0) < (o.d + j.d) / 2 + 0.05,
            ) ||
            bases(type).some(
              (b) => Math.hypot(x - b[0], z - b[1]) < 0.48 + o.w / 2,
            )
          )
            continue;
          spot = [x, z];
          break;
        }
      if (!spot) {
        note("桌面空间不足");
        break;
      }
      [o.x0, o.z0] = spot;
      objects.push(o);
      if (!targetId && o.kind !== "tray") targetId = id;
      if (!trayId && o.kind === "tray") trayId = id;
      w.rebuild(objects);
      reset();
      pick(id);
      moveMode("move");
      note("已添加 · 拖动调整位置");
      break;
    }
    case "delete":
      objects = objects.filter((o) => o.id !== choice);
      if (choice === targetId) targetId = null;
      if (choice === trayId) trayId = null;
      w.rebuild(objects);
      pick(null);
      reset();
      break;
    case "assign":
      issued = null;
      draft = "";
      if (find(choice).kind === "tray") trayId = choice;
      else targetId = choice;
      pick(null);
      reset();
      break;
    case "task": {
      const options = (tr) =>
        objects
          .filter((o) => (o.kind === "tray") === tr)
          .map(
            (o) =>
              '<option value="' +
              o.id +
              '" ' +
              (o.id === (tr ? trayId : targetId) ? "selected" : "") +
              ">" +
              o.name +
              " · " +
              o.id +
              "</option>",
          )
          .join("");
      show(
        "配置抓放任务",
        '<label>抓取物体</label><select id="source">' +
          options(false) +
          '</select><label>放置区域</label><select id="destination">' +
          options(true) +
          "</select><p>使用场景位置和本地几何技能。应用后从初始状态开始。</p>" +
          btn("apply", "应用任务", "primary") +
          btn("add", "添加物体", "outline"),
      );
      break;
    }
    case "apply":
      if (!$("source").value || !$("destination").value) {
        dispatch("add");
        break;
      }
      issued = null;
      draft = "";
      targetId = $("source").value;
      trayId = $("destination").value;
      modal.close();
      pick(null);
      reset();
      break;
    case "save":
      saveProject({
        version: "4.0",
        friction,
        type,
        sceneId,
        objects: objects.map((o) => ({
          id: o.id,
          type: o.type,
          mass: o.mass,
          x: o.x0,
          z: o.z0,
        })),
        targetId,
        trayId,
      });
      break;
    case "load":
      $("reader").click();
      break;
    case "export":
      download("experiment", {
        protocol: protocol(),
        type,
        sceneId,
        joints,
        logs,
        corrections,
        friction,
        metrics,
        reading,
      });
      break;
    case "history":
      download("runs", history);
      break;
  }
}
$("reader").onchange = async (e) => {
  try {
    const j = JSON.parse(await e.target.files[0].text());
    if (
      !["2", "6", "7", "custom", "g2"].includes(j.type) ||
      ![0, 1, 2, 3].includes(j.sceneId) ||
      j.objects.length > 60
    )
      throw Error();
    const ids = new Set();
    const arr = j.objects.map(({ type, x, z, id, mass }) => {
      if (
        !Number.isInteger(type) ||
        !defs[type] ||
        ![x, z].every(Number.isFinite) ||
        Math.abs(x) > 2.2 ||
        Math.abs(z) > 1.4 ||
        typeof id !== "string" ||
        !/^([a-g]|obj[0-9]{1,6})$/.test(id) ||
        ids.has(id)
      )
        throw Error();
      ids.add(id);
      return {
        ...object(type, x, z, id),
        mass: Number.isFinite(mass) ? clamp(mass, 0.02, 1) : 0.12,
        x0: x,
        z0: z,
      };
    });
    if (
      (j.targetId != null &&
        !arr.some((o) => o.kind !== "tray" && o.id === j.targetId)) ||
      (j.trayId != null &&
        !arr.some((o) => o.kind === "tray" && o.id === j.trayId))
    )
      throw Error();
    if (j.type === "custom") installRobot(await unpackRobot(j.robot));
    serial = Math.max(0, ...arr.map((o) => Number(o.id.slice(3)) || 0));
    friction = j.friction === 0.02 ? 0.02 : 1;
    objects = arr;
    type = j.type;
    sceneId = j.sceneId;
    issued = null;
    draft = "";
    targetId = j.targetId;
    trayId = j.trayId;
    build();
    note("项目已载入");
  } catch (e) {
    note(
      "项目格式不正确" +
        (e.message && !(e instanceof SyntaxError) ? " · " + e.message : ""),
    );
  }
  e.target.value = "";
};
document.addEventListener("click", (e) => {
  const button = e.target.closest("[data-action]");
  if (button) dispatch(button.dataset.action, button.dataset.v);
});
document.addEventListener("input", (e) => {
  const axis = e.target.dataset.axis;
  if (axis) {
    const o = find(choice);
    relocate(
      o,
      axis === "x" ? e.target.value / 300 : o.x,
      axis === "z" ? -e.target.value / 300 : o.z,
    );
  }
});
document.addEventListener("keydown", (e) => {
  if (
    $("inspector").open ||
    modal.open ||
    e.target.matches("input,select,textarea")
  )
    return;
  if (e.key === "Escape") document.body.classList.remove("large");
  if (e.code === "Space") {
    e.preventDefault();
    dispatch("play");
  }
});
let prev = performance.now();
function frame(now) {
  const dt = clamp((now - prev) / 1000, 0, 0.15);
  prev = now;
  if (jog) jogStep(dt);
  else if (playing) {
    t = Math.min(duration, t + dt * speed);
    update();
  }
  w.refresh();
  requestAnimationFrame(frame);
}
try {
  w = world($("canvas"), dispatch);
} catch (err) {
  show(
    "无法初始化三维视口",
    "<p>请使用支持 WebGL 2 的桌面浏览器，开启图形加速后重新打开文件。</p>",
  );
  throw err;
}
$("status").textContent = "加载物理引擎";
document.querySelectorAll("header,main").forEach((el) => (el.inert = true));
loadPhysics()
  .then((engine) => {
    mj = engine;
    scene(location.hash === "#bench" ? 0 : 3);
    setTab(0);
    states();
    requestAnimationFrame(frame);
    document
      .querySelectorAll("header,main")
      .forEach((el) => (el.inert = false));
  })
  .catch((err) => {
    console.error(err);
    $("status").textContent = "加载失败";
    show(
      "物理引擎初始化失败",
      "请在启用 WebAssembly 和 WebGL 2 的浏览器中重新打开文件。",
    );
  });
