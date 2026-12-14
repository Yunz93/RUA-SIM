import { providers, supportsQuickVision } from "./planning/providers/index.js";
import { openHelp } from "./ui/help.js";
import { perceptions } from "./planning/perception.js";
import { Mission } from "./planning/mission.js";
import { MotionExecutor, atHome } from "./simulation/executor.js";
import { createPlant, traySurface } from "./simulation/plant.js";
import { wantsExchange, localPair } from "./planning/tasks/exchange.js";
import {
  exchangeState,
  exchanged,
  routes,
  compileTransfer,
  rememberRejection,
} from "./simulation/exchange.js";
import { evaluateChecks, exchangeScore } from "./simulation/scoring.js";
import { measuredTCP } from "./simulation/motion.js";
import {
  defaults,
  desktopKeys,
  profile,
  restoreConnections,
  saveConnection,
  clearConnections,
} from "./planning/connections.js";
import { resourceMap } from "./simulation/resources.js";
import { policyTypes } from "./planning/policies.js";
import {
  observation,
  requestGoal,
  offlineAction,
  validateConfig,
  plannerEndpoint,
  plannerTimeoutMs,
  modes,
} from "./planning/planner.js";
import {
  ControlLoop,
  labels,
  liveObservation,
  maxRounds,
} from "./planning/loop.js";
import g2XML from "../assets/g2/G2.urdf";
import {
  inspectURDF,
  packRobot,
  unpackRobot,
  releaseRobot,
} from "./ui/urdf.js";
import {
  stationXML,
  dynamics,
  loadPhysics,
  ends,
  carry,
} from "./simulation/physics.js";
let mj,
  sim,
  reading,
  friction = 1,
  metrics = [];
import { actionsFor } from "./planning/tasks/offline.js";
import {
  openingCheck,
  planPick,
  demoCommand,
} from "./simulation/offline-motion.js";
import { PathError } from "./simulation/servo.js";
import { robots, isStation } from "./robots/catalog.js";
import { createController } from "./robots/controller.js";
import { world, colors } from "./ui/world.js";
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
  Info,
  Save,
  Eye,
  EyeOff,
  Layers,
  MousePointer2,
  Move,
  Plus,
  Minus,
  Maximize,
  Minimize,
  Download,
  Check,
  Cpu,
  Waypoints,
  BrainCircuit,
  Scan,
  SlidersHorizontal,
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
  info: Info,
  save: Save,
  eye: Eye,
  hidden: EyeOff,
  layers: Layers,
  pointer: MousePointer2,
  move: Move,
  plus: Plus,
  minus: Minus,
  expand: Maximize,
  shrink: Minimize,
  sidebar: PanelLeft,
  download: Download,
  check: Check,
  cpu: Cpu,
  way: Waypoints,
  brain: BrainCircuit,
  scan: Scan,
  filter: SlidersHorizontal,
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
const compact = matchMedia("(max-width: 1040px)");
const treeToggle = $("toggleTree");
function showTree(open) {
  document.body.classList.toggle("tree-hidden", !open);
  treeToggle.setAttribute("aria-expanded", String(open));
  treeToggle.title = open ? "收起场景树" : "显示场景树和资产库";
}
showTree(!compact.matches);
treeToggle.onclick = () =>
  showTree(treeToggle.getAttribute("aria-expanded") !== "true");
compact.addEventListener("change", () => showTree(!compact.matches));
document.addEventListener("pointerdown", (e) => {
  if (compact.matches && !e.target.closest("#left,#toggleTree"))
    showTree(false);
});
const expandButton = document.querySelector("[data-action=expand]");
function expandView(on) {
  document.body.classList.toggle("large", on);
  expandButton.title = on ? "退出展开视口" : "展开视口";
  expandButton.setAttribute("aria-pressed", String(on));
  expandButton.innerHTML = ic(on ? "shrink" : "expand");
  treeToggle.disabled = on;
}
function foldConsole(fold) {
  $("console").classList.toggle("fold", fold);
  const toggle = document.querySelector("[data-action=fold]");
  toggle.title = fold ? "展开面板" : "折叠面板";
  toggle.setAttribute("aria-expanded", String(!fold));
  $("logs").hidden = fold;
}
$("speed").onchange = () => {
  speed = Number($("speed").value);
  $("speed").blur();
};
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
  ["can", "小圆柱", "green", 0.24, 0.32],
  ["ball", "小球体", "blue", 0.24, 0.24],
  ["box", "小长方体", "blue", 0.24, 0.24, 0.31],
  ["can", "小圆盘", "rose", 0.24, 0.12],
];
// Project files store the index into defs. Never resize an existing type.
const smaller = new Map([
  [0, 6],
  [1, 8],
  [2, 9],
  [3, 10],
  [5, 11],
]);

function sizeAdvice(o) {
  if (!o || o.kind === "tray") return "";
  const { fits, required, available } = openingCheck(executor, o.w);
  if (fits) return "";
  const small = defs[smaller.get(o.type)];
  const action =
    small && openingCheck(executor, small[3]).fits
      ? btn(
          "smaller",
          "换成 " + Math.round(small[3] * 300) + " mm " + small[1],
          "outline",
          o.id,
        )
      : "请选择更小的目标或更换夹爪。";
  return (
    `<p class="minor">夹爪最大开度 ${available} mm，目标宽 ${Math.round(o.w * 300)} mm，预留 6 mm 后需 ${required} mm。</p>` +
    action
  );
}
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
    ...(kind === "tray" ? traySurface : {}),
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
    s = [3, 10].includes(type) ? 0.7 : [5, 11].includes(type) ? 0.43 : 1;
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
let controller;
const activeRobot = () => (type === "custom" ? custom : null);
const bases = () => executor.map((g) => g.base);
const esc = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
function installRobot(robot) {
  if (isStation(type)) sceneId = 0;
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
let session = null;
const duration = ends.at(-1);
const demoEnd = () => (whole() ? duration + 3 : duration);
const complete = () => (session ? session.finished : t === demoEnd());
const chartEnd = () =>
  session ? Math.max(0.1, t, plan?.until ?? 0) : demoEnd();
const canDisturb = (item = target()) =>
  !!item &&
  item.kind !== "tray" &&
  !error &&
  (session
    ? !!loop && !session.returning && !!session.motion?.canDisturb
    : t < 2.9 && !(loop && !t));
const step = () =>
  session
    ? session.finished
      ? 6
      : 0
    : t >= demoEnd()
      ? 6
      : t >= duration
        ? 5
        : ends.findIndex((e) => e > t) - 1;
function note(s) {
  $("message").textContent = s.replace(/^CAPABILITY_MISSING · /, "");
  $("message").style.display = "block";
  clearTimeout(timer);
  timer = setTimeout(() => ($("message").style.display = "none"), 2100);
}
const runtime = $("runtime").querySelector("time");
function stamp() {
  const ms = Math.round(t * 1000);
  return (
    String(Math.floor(ms / 60000)).padStart(2, "0") +
    ":" +
    String(Math.floor(ms / 1000) % 60).padStart(2, "0") +
    "." +
    String(ms % 1000).padStart(3, "0")
  );
}
function log(s, l = "INFO") {
  logs.push({ at: stamp(), l, s });
  renderLogs();
}
const cameraLogs = new WeakMap();
function cloudLogger(scope) {
  const owner = logs;
  return (exchange) => {
    if (owner !== logs) return;
    const { direction, model, message, elapsed_ms, status } = exchange;
    const outgoing = direction === "send";
    if (outgoing && session?.frame?.image)
      cameraLogs.set(exchange, session.frame.image);
    const data =
      direction === "receive" && Object.hasOwn(message ?? {}, "assistant")
        ? message.assistant
        : message;
    const payload = outgoing && (message.user ?? message);
    const text = outgoing
      ? payload.feedback
        ? payload.stage === "blocked"
          ? "重新规划 · " + payload.feedback.error
          : [
              payload.stage,
              "接触 " + payload.feedback.contacts + "/2",
              "高度 " +
                Math.round((payload.feedback.height_m ?? 0) * 1000) +
                " mm",
              payload.allowed_actions.join(" / "),
            ].join(" · ")
        : payload.rejection
          ? "重新规划 · " + payload.rejection.reason
          : payload.instruction
      : typeof data === "string"
        ? data
        : JSON.stringify(data);
    const prefix = [
      "云端 · " + scope,
      model,
      status && "HTTP " + status,
      !outgoing && elapsed_ms + " ms",
    ]
      .filter(Boolean)
      .join(" · ");
    const summary = text.length > 110 ? text.slice(0, 110) + "…" : text;
    logs.push({
      at: stamp(),
      l: outgoing ? "发送" : direction === "error" ? "异常" : "接收",
      s: prefix + " · " + summary,
      exchange,
    });
    if (tab === 0) renderLogs();
  };
}
let visibleLogs;
function appendLine(el, q) {
  const line = document.createElement(q.exchange ? "summary" : "div");
  line.className = "line";
  const time = document.createElement("time");
  time.textContent = q.at;
  const tag = document.createElement("strong");
  tag.className =
    {
      SYS: "sys",
      DONE: "good",
      WARN: "bad",
      发送: "outgoing",
      接收: "good",
      异常: "bad",
    }[q.l] || "";
  tag.textContent = q.l;
  const text = document.createElement("span");
  text.textContent = q.s;
  line.append(time, tag, text);
  if (!q.exchange) return el.append(line);
  const details = document.createElement("details");
  details.className = "exchange";
  const pre = document.createElement("pre");
  pre.textContent = JSON.stringify(q.exchange, null, 2);
  details.append(line);
  if (cameraLogs.has(q.exchange)) {
    const photo = document.createElement("img");
    photo.src = cameraLogs.get(q.exchange);
    photo.alt = "本轮发送给模型的相机画面";
    photo.loading = "lazy";
    details.append(photo);
  }
  details.append(pre);
  el.append(details);
}
function renderLogs() {
  if (tab !== 0) visibleLogs = null;
  if (tab === 3) {
    const plot = metrics
      .map(
        ({ time, height }) =>
          ((time * 600) / chartEnd()).toFixed(2) +
          "," +
          (73 - clamp((height * 1000) / 300, 0, 1) * 68).toFixed(1),
      )
      .join(" ");
    $("logs").innerHTML =
      '<div class="between"><b>' +
      (session?.task ? "末端高度" : "目标离地高度") +
      '</b><span class="mono">峰值 ' +
      Math.round(
        (session?.task
          ? metrics.reduce((peak, sample) => Math.max(peak, sample.height), 0)
          : reading?.peak || 0) * 1000,
      ) +
      " mm　·　μ " +
      friction.toFixed(2) +
      '</span></div><svg width="100%" height="76" viewBox="0 0 600 76" preserveAspectRatio="none"><path d="M0 5H600 M0 39H600 M0 73H600" stroke="#e2e3dd" stroke-dasharray="4 4"/><polyline points="' +
      plot +
      '" stroke="#bb5418" fill="none" stroke-width="2.5" /></svg><div class="between minor"><span>0 s</span><span>' +
      Number(chartEnd().toFixed(3)) +
      " s</span></div>";
    return;
  }
  if (tab === 0) {
    const el = $("logs");
    const fresh = visibleLogs !== logs;
    const follow =
      fresh ||
      (!el.querySelector("details[open]") &&
        el.scrollHeight - el.scrollTop - el.clientHeight < 8);
    if (fresh) {
      visibleLogs = logs;
      el.replaceChildren();
    }
    for (let i = el.childElementCount; i < logs.length; i++)
      appendLine(el, logs[i]);
    if (follow) el.scrollTop = el.scrollHeight;
  } else if (tab === 1)
    $("logs").innerHTML = (
      whole() ? (actual()?.body || parkedPose()).slice(7) : joints
    )
      .map((j, i) => {
        const g = whole()
            ? { names: controller.station.joints, units: [] }
            : executor[arm],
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
  foldConsole(false);
  tab = n;
  $("tabs").innerHTML = ["运行日志", "关节状态", "协议消息", "物理数据"]
    .map((s, i) => btn("tab", s, "tab " + (n === i ? "chosen" : ""), i))
    .join("");
  renderLogs();
}
function tree() {
  const row = (id, icon, name, sub = false, col, group = false, last = false) =>
    '<div tabindex="0" class="row ' +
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
      [
        "robot",
        "bot",
        r().code + " " + (r().arms?.length > 1 ? "双臂" : r().name),
      ],
    ]) +
    category("environment", "layers", "环境", [["table", "table", "实验台"]]) +
    category(
      "objects",
      "box",
      "物体 (" + objects.length + ")",
      objects.map((o) => [o.id, o.kind, o.name, hex(o.color)]),
    );
  for (const row of $("tree").querySelectorAll(".row")) {
    const name = row.querySelector("b").textContent;
    row.title = name;
    const eye = row.querySelector("button");
    if (eye) eye.title = (hidden.has(row.dataset.v) ? "显示" : "隐藏") + name;
    if (
      collapsed.has(row.dataset.v) ||
      ["robots", "environment", "objects"].includes(row.dataset.v)
    )
      row.setAttribute("aria-expanded", String(!collapsed.has(row.dataset.v)));
  }
  $("project").innerHTML =
    ic("project", 17) + presets[sceneId] + ic("down", 14);
  $("footRobot").textContent =
    r().code + " · " + (activeRobot()?.name || r().name);
}
const whole = () => isStation(type);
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
const parkedPose = () => controller.pose(session?.rig?.gaze);
function statusStrip() {
  const s = actual(),
    base = s?.base_xyz_m;
  if ($("g2status"))
    $("g2status").textContent = base
      ? "行进 " +
        Math.round((controller.station.startY - base[1]) * 1000) +
        " mm  ·  接地 " +
        s.wheels +
        "/4  ·  " +
        (jog ? "整机试动" : armName())
      : "四轮转向  ·  2 × 7 轴  ·  " + armName();
  if ($("g2pose")) {
    const q = s?.body || parkedPose();
    $("g2pose").innerHTML = [
      [
        "底盘 X / Y",
        Math.round(q[0] * 1000) + " / " + Math.round(-q[2] * 1000) + " mm",
      ],
      ["车轮接地", s ? s.wheels + " / 4" : "待启动"],
      ...controller.readouts(q),
    ]
      .map(
        ([k, v]) =>
          '<div class="between"><span>' + k + "</span><b>" + v + "</b></div>",
      )
      .join("");
  }
}
function bodyPanel() {
  const source = controller.station.source;
  $("panel").innerHTML =
    '<div class="pad wholePanel"><div class="between"><h3>智元 G2</h3><span class="pill">整机仿真</span></div>' +
    `<section class="sourceCard">
      <div class="between"><b>G2.urdf</b><span>${source.mass_kg.toFixed(2)} kg</span></div>
      <div class="minor">${source.links} 连杆 · ${source.moving} 活动关节 · ${source.collision_count} 碰撞体</div>
      <div class="model-actions">
        ${btn("collision", ic("boxes", 14) + '<span id="toggleText">' + (collisionView ? "显示外观" : "显示碰撞体") + "</span>")}
        ${btn("sourceInfo", ic("info", 14) + "模型详情")}
      </div>
    </section><div id="g2pose"></div>` +
    btn(
      "camera",
      ic("cam", 15) + (view === 4 ? "返回整机视角" : "头部相机"),
      "outline",
      view === 4 ? 0 : 4,
    ) +
    (jog
      ? btn("endJog", "退出试动并复位", "outline danger") +
        '<div id="sliders"></div>'
      : btn("jog", "整机试动 · 底盘与关节", "outline") +
        '<p class="minor">试动会重置本轮</p>' +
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
          .join("")) +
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
  reset();
  const controls = controller.station.jog(executor);
  const group = { ...executor[arm], manual: controls.command };
  jog = {
    ...controls,
    time: 0,
    sim: createPlant(mj, { objects, friction, home: group.home, group }),
  };
  $("status").textContent = "整机试动";
  setTab(1);
  bodyPanel();
}
function jogStep(delta) {
  if (jog.fault) return;
  jog.time += delta;
  const feedback = jog.sim.advance(jog.time, () => ({ width: 0.3, q: [] }));
  jog.reading = feedback;
  if (feedback.fault) {
    jog.fault = feedback.fault;
    event("control_fault", { reason: jog.fault });
    log(jog.fault, "WARN");
    note(jog.fault + "，请退出试动后重新开始");
  }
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

function addPathStep(label) {
  const seconds = plan.until - t;
  const name = label + " · " + seconds.toFixed(2) + " s";
  session.steps.push({ name, start: t, seconds });
  return name;
}

function interruptPath(label) {
  const last = session?.steps.at(-1);
  if (!last || session.interrupted || t >= plan.until) return;
  last.seconds = Math.max(0, t - last.start);
  last.name = label + " · " + last.seconds.toFixed(2) + " s";
  session.interrupted = true;
}

function actionStatus() {
  if (session?.returning) return "回位";
  if (session?.rejection && loop) return "等待重规划";
  if (session?.swap) return "离线搬运";
  if (connection.mode === "local") return "离线抓放";
  if (loop?.paused) return "已暂停";
  return playing ? (labels[loop?.history.at(-1)?.action] ?? "执行中") : "待命";
}
function panel() {
  $("rightTabs").innerHTML = ["任务执行", "属性", ...(whole() ? ["整机"] : [])]
    .map((s, i) => btn("panel", s, "tab " + (right === i ? "chosen" : ""), i))
    .join("");
  if (loop) $("rightTabs").children[1].disabled = true;
  if (right === 2 && whole()) {
    bodyPanel();
    if (loop)
      $("panel")
        .querySelectorAll("[data-action=jog],[data-action=sourceInfo]")
        .forEach((b) => (b.disabled = true));
    return;
  }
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
        ? ["x", "z"]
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
          (connection.mode === "local"
            ? sizeAdvice(o) +
              btn(
                "assign",
                ic("target", 16) +
                  (o.kind === "tray" ? "设为放置托盘" : "设为抓取目标"),
                "outline",
              )
            : "") +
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
  const state = loop
    ? loop.paused
      ? "已暂停"
      : playing
        ? "闭环执行"
        : "决策中"
    : stopped
      ? "已终止"
      : error
        ? "异常"
        : complete()
          ? "已完成"
          : playing
            ? "执行中"
            : t
              ? "已暂停"
              : "待执行";
  const current = step();
  const phaseLabel =
    loop?.paused || (t && !playing && !loop && !error)
      ? "已暂停"
      : loop && !playing
        ? loop.dragging
          ? "调整中"
          : loop.notice
            ? "待重试"
            : "决策中"
        : stopped
          ? "已终止"
          : error
            ? "已中止"
            : playing
              ? "执行中"
              : "待开始";
  const sys = (n, s, v) =>
    '<div class="system" title="System ' +
    n +
    '"><span>' +
    "S" +
    n +
    "</span><span>" +
    s +
    "</span><small>" +
    v +
    "</small></div>";
  const pathsOnly = !!session || connection.mode !== "local";
  const pathSteps = session?.steps ?? [];
  const total = pathsOnly
    ? pathSteps.reduce((sum, path) => sum + path.seconds, 0)
    : demoEnd();
  const previous = $("pathHistory");
  const focused = previous === document.activeElement;
  const follow =
    !previous ||
    previous.scrollHeight - previous.clientHeight - previous.scrollTop <= 1;
  const scrollTop = previous?.scrollTop;
  $("panel").innerHTML =
    '<div class="pad objective"><div class="between"><h3>' +
    (session?.swap
      ? "交换位置"
      : connection.mode !== "local"
        ? "自主任务"
        : "抓放任务") +
    '</h3><span class="pill ' +
    (error && !loop
      ? "fail"
      : loop?.paused || (!playing && !complete())
        ? "wait"
        : "") +
    '">' +
    state +
    "</span></div>" +
    (loop
      ? '<div class="loop-info">' +
        esc(loop.instruction) +
        "<br>" +
        esc(
          perceptionLabel() +
            (connection.model ? " · " + connection.model : ""),
        ) +
        " · 第 " +
        loop.round +
        " 轮 · 尝试 " +
        loop.attempt +
        (loop.notice ? "<br>" + esc(loop.notice) : "") +
        "</div>"
      : error
        ? '<div class="loop-info issue">' +
          esc(error) +
          "</div>" +
          (connection.mode === "local" ? sizeAdvice(target()) : "")
        : session?.task?.answer
          ? '<div class="loop-info">' +
            esc(session.task.answer) +
            "<br>" +
            (session.task.results ? "位置验收通过" : "模型确认完成") +
            "</div>"
          : connection.mode === "local"
            ? sizeAdvice(target())
            : "") +
    (loop
      ? ""
      : btn(
          "language",
          ic("brain", 17) + "输入指令" + ic("right", 15),
          "command",
        )) +
    '</div><div class="pad progress"><div class="between"><h3>执行进度</h3>' +
    '<span class="minor path-total" title="累计路径时长，不含规划等待">共 ' +
    total.toFixed(2) +
    ' s</span><span class="minor">' +
    (pathsOnly
      ? pathSteps.length +
        ' 段路径</span></div><div id="pathHistory" class="steps" role="region" aria-label="规划历史" tabindex="0">' +
        (pathSteps.length
          ? pathSteps
              .map(
                (v, i, list) =>
                  '<div class="step ' +
                  (i === list.length - 1 && playing ? "now" : "done") +
                  '"><em>' +
                  (i + 1) +
                  "</em>" +
                  esc(v.name) +
                  "</div>",
              )
              .join("")
          : '<p class="minor">' +
            (complete()
              ? "本次无需移动末端"
              : loop
                ? "等待模型规划路径"
                : "暂无路径") +
            "</p>")
      : (current === 6 && error ? "未通过验收" : current + " / 6 已完成") +
        '</span></div><div class="steps">' +
        stages
          .map((name, i) => {
            const failed =
              !!error && (i === current || (current === 6 && i === 4));
            const done = i < current && !failed;
            const active = i === current;
            const cls = failed ? "failed" : done ? "done" : active ? "now" : "";
            return (
              '<div class="step ' +
              cls +
              '"' +
              (active ? ' aria-current="step"' : "") +
              "><em>" +
              (failed ? ic("x", 14) : done ? ic("check", 14) : i + 1) +
              "</em>" +
              name +
              (active ? "<small>" + phaseLabel + "</small>" : "") +
              "</div>"
            );
          })
          .join("")) +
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
    (loop ? "" : btn("plannerSettings", ic("sliders", 16) + "配置服务")) +
    "</div>" +
    sys(
      2,
      "任务规划",
      esc(
        issued?.model ||
          modes[issued?.planner] ||
          connection.model ||
          modes[connection.mode],
      ),
    ) +
    sys(1, "动作执行", actionStatus()) +
    sys(
      0,
      whole() ? "整机伺服" : activeRobot() ? "关节位置伺服" : "运动控制",
      whole()
        ? armName() + " · " + executor[arm].names.length + " 轴"
        : executor.length > 1
          ? (arm ? "右臂" : "左臂") + " · IK"
          : r().name,
    ) +
    "</div>";
  const paths = $("pathHistory");
  if (paths) {
    paths.scrollTop = follow ? paths.scrollHeight : scrollTop;
    if (focused) paths.focus({ preventScroll: true });
  }
  if (whole()) statusStrip();
  $("panel").querySelector("[data-action=disturb]").disabled = !canDisturb();
}
function shouldPlan() {
  return (
    !loop &&
    !playing &&
    connection.mode !== "local" &&
    ((!t && !sim) || complete() || !!error)
  );
}
function chrome() {
  $("play").innerHTML =
    ic(playing ? "pause" : "play", 15) +
    (playing ? "暂停" : complete() ? "重播" : t && !error ? "继续" : "运行");
  if (shouldPlan()) $("play").innerHTML = ic("play", 15) + "闭环运行";
  $("speed").value = String(speed);
  $("play").title = loop
    ? "暂停或继续闭环（空格）"
    : shouldPlan()
      ? perceptionLabel() + " · 开始多轮闭环（空格）"
      : "运行或暂停当前任务（空格）";
  $("status").textContent = error
    ? "任务中止"
    : playing
      ? "仿真运行中"
      : complete()
        ? "任务完成"
        : t
          ? "仿真暂停"
          : "仿真就绪";
  $("terminate").hidden = !loop;
  document.querySelector("[data-action=step]").hidden =
    connection.mode !== "local" || !!loop || !!session?.swap;
  if (loop) {
    $("play").innerHTML = loop.paused
      ? ic("play", 15) + "继续"
      : ic("pause", 15) + "暂停";
    $("status").textContent = loop.paused
      ? "闭环已暂停"
      : loop.notice
        ? "等待重试"
        : playing
          ? session?.returning
            ? "回到初始位姿"
            : session?.scan
              ? "转头观察中"
              : "闭环执行中"
          : loop.dragging
            ? "等待松开目标"
            : "第 " + loop.round + " 轮决策中";
  } else if (stopped) $("status").textContent = "已终止";
  $("status").className =
    error && !loop
      ? "failure"
      : (loop && !playing) || (!playing && t > 0 && !complete())
        ? "waiting"
        : "";
  panel();
  if (tab === 2) renderLogs();
}
const pos = (x, y, z) => ({ x, y, z }),
  home = (i) => executor[i].home;
const top = (o, extra = 0) => pos(o.x, o.h / 2 + extra, o.z);
const dest = () => pos(tray().x, target().h / 2 + 0.144, tray().z);
let origin = null;
function curve(u) {
  return carry(origin || top(target()), dest(), u, loop?.lift);
}
function motion(time) {
  return session ? plan.command(time) : demoCommand(plan, time, loop?.firmAt);
}
function trace() {
  if (session || connection.mode !== "local")
    return w.trace(
      plan?.trace ?? [],
      !!(path && plan?.trace && !hidden.has("robot")),
    );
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
function freeSpot(o, x, z) {
  return (
    Math.abs(x) + o.w / 2 <= 1.95 &&
    Math.abs(z) + o.d / 2 <= 1.34 &&
    !objects.some(
      (j) =>
        j.id !== o.id &&
        Math.abs(x - j.x0) < (o.w + j.w) / 2 + 0.05 &&
        Math.abs(z - j.z0) < (o.d + j.d) / 2 + 0.05,
    ) &&
    !bases().some((b) => Math.hypot(x - b[0], z - b[1]) < 0.48 + o.w / 2)
  );
}

// Validate candidates against the saved layout, never the animated pose.
function pickSpot(o, dest) {
  const snapshot = objects
    .filter((j) => j.id !== o.id)
    .map((j) => ({ ...j, x: j.x0, z: j.z0 }));
  const goal = snapshot.find((j) => j.id === dest?.id);
  const side = o.x0 < 0 ? -1 : 1;
  for (const z of [-0.86, -0.46, -1.17]) {
    for (const offset of [0.93, -0.93, 1.45, -1.45]) {
      const x = side * offset;
      if (!freeSpot(o, x, z)) continue;
      if (!goal || !openingCheck(executor, o.w).fits) return [x, z];
      const candidate = { ...o, x, z };
      try {
        controller.preview([...snapshot, candidate], candidate, goal);
        return [x, z];
      } catch (e) {
        if (!(e instanceof PathError)) return null;
      }
    }
  }
  return null;
}

function offerPickSpot(container, o, dest) {
  const spot = pickSpot(o, dest);
  container.textContent = "当前布局下双臂都无法按限速完成接近动作。";
  if (!spot) {
    container.textContent += "请将目标移近机械臂，或调整托盘位置。";
    return;
  }
  const [x, z] = spot;
  const move = document.createElement("button");
  move.className = "outline";
  move.id = "moveTarget";
  container.append(
    `建议将${o.name} #${o.id} 移至 X ${Math.round(x * 300)} mm、Y ${Math.round(-z * 300)} mm。已验证到托盘 #${dest.id} 的路径。`,
  );
  const resume = loop;
  move.textContent = resume ? "移动目标并继续闭环" : "移动目标并应用任务";
  move.onclick = () => {
    if (!modal.open || !move.isConnected) return;
    modal.close();
    targetId = o.id;
    trayId = dest.id;
    const current = target();
    current.x0 = x;
    current.z0 = z;
    if (resume) {
      const packet = issued;
      reset(logs.filter((q) => q.exchange));
      events = [];
      event("instruction", {
        instruction: resume.instruction,
        planner: connection.mode,
      });
      loop = resume;
      event("target_relocated", { id: o.id, x, z });
      applyDecision({ action: "goal", packet });
      return;
    }
    issued = null;
    draft = "";
    choice = null;
    right = 0;
    reset();
    note("已调整目标位置，请点击运行");
  };
  container.append(move);
}

function placement(offerMove = false) {
  try {
    if (!t && whole()) {
      executor = controller.standard;
      const result = controller.preview(objects, target(), tray());
      plan = result.plan;
      arm = plan.arm;
      executor = result.groups;
      if (offerMove && executor !== controller.standard) {
        log("已调整停靠时的躯干姿态，路径复核通过", "SYS");
        event("posture_adjusted", { radians: plan.group.posture });
      }
      return "";
    }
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
    if (
      whole() &&
      !t &&
      e instanceof PathError &&
      e.time < ends[2] &&
      offerMove &&
      !loop?.remote
    ) {
      show("抓取路径不可用", '<div id="pathAdvice"></div>');
      offerPickSpot($("pathAdvice"), target(), tray());
    }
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
  if (t > 0 && !error && sim) {
    // A frame just short of a sample boundary may round up to it in the
    // 2 ms solver. Resume at the first sample not yet recorded.
    const tick0 = metrics.length + 1;
    for (let k = tick0; k <= Math.floor(t * 20 + 1e-6); k++) {
      const sample = sim.advance(k / 20, motion);
      if (sample.fault) {
        reading = sample;
        throw Error(sample.fault);
      }
      metrics.push({
        time: sample.time,
        height: session?.task
          ? measuredTCP(executor[arm], sample)[2]
          : sample.height,
        contacts: session?.task ? sample.fingerContacts : sample.contacts,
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
    if (reading.fault) throw Error(reading.fault);
    p = reading.p;
    width = reading.width;
  }
  $("meter").innerHTML =
    ic("activity", 15) +
    "<span>指垫接触 <b>" +
    ((session?.task ? reading?.fingerContacts : reading?.contacts) || 0) +
    "/2</b></span><i></i><span>" +
    (session?.task ? "夹爪开度" : "高度") +
    " <b>" +
    Math.round(
      session?.task
        ? (reading?.width ?? executor[arm].opening / 0.3) * 300
        : (reading?.height || 0) * 1000,
    ) +
    " mm</b></span><i></i><span>μ <b>" +
    friction.toFixed(2) +
    "</b></span>";
  $("meter").classList.toggle(
    "holding",
    (session?.task ? reading?.fingerContacts : reading?.contacts) === 2,
  );
  $("meter").classList.toggle("slip", friction < 0.1);
  if ($("panel").querySelector("[data-action=disturb]"))
    $("panel").querySelector("[data-action=disturb]").disabled = !canDisturb();
  if (whole()) {
    w.wholePose(reading?.whole?.body || parkedPose());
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
  runtime.textContent = stamp();
  if (!session && s !== phase) {
    phase = s;
    if (s === 6 && o && d) {
      const placed =
        Math.abs(o.x - d.x) < (d.w - o.w) / 2 - 0.05 &&
        Math.abs(o.z - d.z) < (d.d - o.d) / 2 - 0.05 &&
        Math.abs(o.y - 0.059) < 0.006 &&
        reading?.stable >= 1 &&
        reading.peak > 0.08 &&
        reading.grasped;
      const issue = whole() ? controller.fault(reading) || checkHome() : "";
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
      recordResult(o);
    }
    chrome();
  }
  if (tab > 0) renderLogs();
}

function recordResult(o) {
  history.unshift({
    robot: r().name,
    task: session?.swap?.score
      ? session.swap.score.matches.map((item) => item.name).join(" ⇄ ")
      : (session?.task?.instruction ?? o?.name),
    arm,
    corrections,
    at: stamp(),
    peak: Math.round(
      (session?.task
        ? metrics.reduce((peak, sample) => Math.max(peak, sample.height), 0)
        : (reading?.peak ?? 0)) * 1000,
    ),
    mass_g: Math.round((o?.mass ?? 0.12) * 1000),
    reason: error,
    friction,
    result: error ? "未通过" : "完成",
  });
  saveHistory();
}
let lastPose;
const displayKey = "rua-display";
try {
  const saved = JSON.parse(localStorage.getItem(displayKey));
  if (typeof saved?.grid === "boolean") grid = saved.grid;
  if (typeof saved?.path === "boolean") path = saved.path;
} catch {}
function saveDisplay() {
  try {
    localStorage.setItem(displayKey, JSON.stringify({ grid, path }));
  } catch {
    note("显示设置仅本次生效");
  }
}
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
function reset(priorMessages = [], deferPlan = false) {
  session = null;
  loop?.cancel();
  loop = null;
  stopped = false;
  previousMetrics = [];
  if (issued?.goal.instruction) issued = null;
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
  logs = priorMessages;
  plan = null;
  const issue = deferPlan || connection.mode !== "local" ? "" : placement();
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
  log(
    issue ||
      (connection.mode === "local" ? "技能就绪 · 接触抓放" : "闭环执行器就绪"),
    issue ? "WARN" : "DONE",
  );
}
function build() {
  collisionView = false;
  controller = createController(type, activeRobot());
  executor = controller.standard;
  initialState = controller.initial;
  stages[0] = whole() ? "底盘停靠与躯干调姿" : "定位目标";
  view = 0;
  states();
  $("tiles").innerHTML = (whole() ? [6, 7, 8, 10, 4, 11] : [0, 1, 2, 3, 4, 5])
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
  const station = Object.keys(robots).find((k) => robots[k].station === n);
  if (station) type = station;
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
  if (complete() || error) reset();
  if (!t && sim) return true;
  if (!t) {
    const err = placement(true);
    if (err) {
      error = err;
      event("failed", { reason: err });
      if (!modal.open) note(err);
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
        controller.drive(executor[arm], {
          withdraw: duration + 1,
          reverseSeconds: 1.4,
        }),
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
          : executor.length > 1
            ? arm
              ? "右臂"
              : "左臂"
            : r().name),
    );
  }
  return true;
}
function relocate(o, x, z, dragging = false) {
  if (!o) return;
  const adjusting =
    loop?.paused && ["blocked", "paused"].includes(loop.stage) && !t && !sim;
  if (loop && ((!t && !adjusting) || (!session?.task && o.id !== targetId)))
    return;
  if (!t && sim) {
    playing = false;
    reset();
  }
  if (error && !t) {
    error = "";
    chrome();
  }
  if (
    error ||
    (session ? !adjusting && !canDisturb(o) : t >= 2.9) ||
    (t && !session?.task && o.id !== targetId)
  ) {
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
    if (session?.task) {
      session.task.invalidateLandmarks();
      session.initial = liveObservation(objects, true);
    }
  }
  if (t) {
    origin = top(o);
    sim?.moveTarget(o);
    if (session) {
      t = reading.time;
      plan = session.motion.plan;
      session.task.invalidateLandmarks();
      session.rejection = null;
      if (!session.interrupted) {
        interruptPath("路径中断 · 目标移动");
        corrections++;
      }
    }
    if (loop) {
      playing = false;
      sync();
      trace();
      loop.dragging = dragging;
      if (dragging) {
        loop.cancel();
        loop.stage = "moved";
      } else loop.observe("moved");
      chrome();
      return;
    }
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
  const camera = $("view");
  const names = cameraNames();
  if (camera.options.length !== names.length)
    camera.replaceChildren(...names.map((name, i) => new Option(name, i)));
  camera.value = String(view);
  for (const direction of ["zoomIn", "zoomOut"])
    document.querySelector("[data-action=" + direction + "]").disabled =
      view === 4;
  $("zoom").title = "恢复自由视角";
}
$("view").onchange = () => {
  dispatch("camera", $("view").value);
  $("view").blur();
};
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
function show(title, content, topic) {
  if (playing) {
    playing = false;
    event("paused");
    chrome();
  }
  modal.innerHTML =
    '<div class="between"><h3>' +
    title +
    '</h3><div class="tools">' +
    (topic
      ? '<button data-action="help" data-v="' +
        topic +
        '" title="使用帮助" aria-label="使用帮助">' +
        ic("help") +
        "</button>"
      : "") +
    '<button data-action="close" aria-label="关闭">' +
    ic("x") +
    "</button></div></div>" +
    content;
  modal.showModal();
}
async function download(name, content, xml = "") {
  const filename = name + (xml || ".json");
  const data = xml ? content : JSON.stringify(content, null, 2);
  if (window.__TAURI__?.core) {
    try {
      const saved = await window.__TAURI__.core.invoke("save_export", {
        name: filename,
        content: data,
      });
      if (saved) note("文件已保存");
    } catch {
      window.alert("保存失败，请检查磁盘空间和目录权限，然后重新导出。");
    }
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([data], {
      type: xml ? "application/xml" : "application/json",
    }),
  );
  a.download = filename;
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
    await download("RUA-SIM", project);
  } catch (e) {
    note("无法保存模型资源");
  }
}
let connection = profile("local");
const visual = () =>
  connection.mode !== "local" && connection.perception !== "truth";
const perceptionLabel = () =>
  connection.mode === "local" ? "离线演示" : perceptions[connection.perception];
let visualDraft = "";
let issued = null,
  draft = "",
  pending,
  events = [],
  runID = "";
function plannerSettings() {
  show(
    "规划服务",
    '<div class="serviceFields"><div><label for="mode">接入方式</label><select id="mode">' +
      Object.entries(modes)
        .map(([key, v]) => '<option value="' + key + '">' + v + "</option>")
        .join("") +
      '</select></div><div id="perceptionField">' +
      '<label for="perception">感知模式</label><select id="perception">' +
      Object.entries(perceptions)
        .map(
          ([key, label]) =>
            '<option value="' + key + '">' + label + "</option>",
        )
        .join("") +
      '</select><div class="minor" id="perceptionInfo"></div></div></div><div id="remote"><label for="url" id="urlLabel"></label><input id="url" type="url"><div id="requestUrl" class="minor"></div>' +
      '<div id="chat" class="serviceFields"><div><label for="model">模型名称</label><input id="model" placeholder="服务提供的模型 ID"></div>' +
      '<div id="flashOptions" hidden><label for="visionEffort">视觉推理 · DeepSeek Flash</label><select id="visionEffort"><option value="adaptive">首轮快速响应（默认）</option><option value="low">全程低强度思考</option><option value="fast">全程快速响应</option></select></div></div>' +
      '<label for="key">API Key · 可选</label><input type="password" id="key" autocomplete="off">' +
      '<label class="remember"><input type="checkbox" id="rememberKey">' +
      (desktopKeys
        ? "在系统凭据库记住密钥"
        : "在此浏览器记住密钥（仅限个人设备）") +
      "</label>" +
      '<div id="http" class="minor">任务协议 v4 · 返回 JSON 动作对象</div>' +
      '<p class="minor">每次最多 ' +
      maxRounds +
      " 轮，可能产生费用。</p></div>" +
      '<p id="notice" role="alert"></p><button hidden id="sessionConnection">仅本次使用</button>' +
      '<div class="between serviceActions"><button id="forgetConnection">清除全部配置</button><button class="primary" id="saveConnection">应用并编辑指令</button></div>',
    "service",
  );
  const fill = (c) => {
    for (const k of Object.keys(defaults)) $(k).value = c[k];
    $("rememberKey").checked = c.key ? !!c.remember : desktopKeys;
    $("notice").textContent = c.unavailable
      ? "无法读取已保存的密钥，请重新输入或清除配置"
      : "";
  };
  fill(connection);
  const render = () => {
    const mode = $("mode").value;
    const provider = providers[mode];
    $("remote").hidden = !provider;
    $("perceptionField").hidden = !provider;
    $("perception").disabled = !provider;
    if (!provider) return;
    $("chat").hidden = !!provider.raw;
    $("http").hidden = !provider.raw;
    $("perceptionInfo").textContent = {
      vision: "RGB 画面 · 需支持图片输入",
      assisted: "RGB 画面与深度 · 需支持图片输入",
      truth: "共享物体身份、位置、尺寸和物理参数",
    }[$("perception").value];
    $("urlLabel").textContent = provider.raw
      ? "完整请求地址 · POST"
      : "服务地址";
    $("url").placeholder = provider.defaultURL ?? provider.placeholder;
    $("requestUrl").textContent = "";
    $("flashOptions").hidden = true;
    const config = {
      mode,
      url: $("url").value.trim(),
      model: $("model").value.trim(),
    };
    if (config.url) {
      try {
        $("requestUrl").textContent = "POST " + plannerEndpoint(config);
        $("flashOptions").hidden =
          $("perception").value === "truth" || !supportsQuickVision(config);
      } catch (e) {
        $("requestUrl").textContent = e.message;
      }
    }
  };
  $("perception").onchange = render;
  $("model").oninput = render;
  $("mode").onchange = () => {
    fill(profile($("mode").value));
    if (
      $("mode").value === "chat" &&
      location.protocol === "http:" &&
      location.hostname === "127.0.0.1" &&
      !$("url").value
    )
      $("url").value = location.origin + "/v1/chat/completions";
    render();
  };
  $("url").oninput = () => {
    $("key").value = "";
    render();
  };
  render();
  const save = $("saveConnection"),
    forget = $("forgetConnection");
  const submit = async (clear, sessionOnly = false) => {
    const c = clear
      ? { ...defaults }
      : Object.fromEntries(
          Object.keys(defaults).map((k) => [k, $(k).value.trim()]),
        );
    try {
      validateConfig(c);
    } catch (e) {
      $("notice").textContent = e.message;
      return;
    }
    if (sessionOnly) {
      connection = c;
      chrome();
      modal.close();
      language();
      return;
    }
    const remember = $("rememberKey").checked;
    $("sessionConnection").hidden = true;
    save.disabled = forget.disabled = true;
    try {
      if (clear) await clearConnections();
      else await saveConnection(c, remember);
      connection = profile(c.mode);
      chrome();
      if (!save.isConnected || !modal.open) return;
      if (clear) {
        fill(connection);
        render();
        $("notice").textContent = "已清除本机规划服务配置和密钥";
      } else {
        modal.close();
        language();
      }
    } catch {
      if (!save.isConnected || !modal.open) return;
      $("notice").textContent = clear
        ? "清除失败，请检查本机存储权限"
        : "保存失败，请检查存储权限或仅本次使用";
      if (!clear) $("sessionConnection").hidden = false;
    } finally {
      save.disabled = forget.disabled = false;
    }
  };
  $("sessionConnection").onclick = () => submit(false, true);
  save.onclick = () => submit(false);
  forget.onclick = () => {
    forget.textContent = "确认清除全部？";
    forget.onclick = () => submit(true);
  };
}
let loop = null;
let stopped = false;
let previousMetrics = [];
const milestones = new Map([
  [1, "dock"],
  [3.4, "aligned"],
  [4.2, "closed"],
  [7.3, "transfer"],
]);

function startLoop(instruction) {
  pending?.abort();
  modal.close();
  issued = null;
  if (visual()) visualDraft = instruction;
  else draft = instruction;
  right = 0;
  choice = null;
  executor = controller.standard;
  reset([], true);
  // Cloud planning begins with the instruction, without an inferred task type.
  events = [];
  logs = [];
  event("instruction", { instruction, planner: connection.mode });
  setTab(0);
  loop = new ControlLoop(
    instruction,
    decideNext,
    applyDecision,
    endLoop,
    reportRecovery,
  );

  loop.remote = connection.mode !== "local";
  const swap = !loop.remote && wantsExchange(instruction);
  if (loop.remote || swap) {
    session = {
      swap: swap ? {} : null,
      steps: [],
      visual: visual(),
      ...(loop.remote
        ? {
            task: new Mission(instruction, visual()),
            motion: new MotionExecutor(controller, (options) =>
              createPlant(mj, { ...options, objects, friction }),
            ),
            initial: liveObservation(objects, true),
          }
        : { rig: controller.rig(true) }),
      finished: false,
      rejection: null,
    };
    trace();
  }
  if (session?.visual) {
    if (collisionView) {
      collisionView = false;
      w.collisions(false);
      states();
    }
    log(
      perceptionLabel() +
        " · " +
        (r().camera.kind === "head" ? "头部相机" : "固定工位相机") +
        " · 不发送场景真值",
      "SYS",
    );
  }
  if (loop.remote) {
    issued = {
      instruction,
      planner: connection.mode,
      model: connection.model,
      goal: { instruction },
    };
    event("goal", { goal: issued.goal });
  }
  loop.observe(loop.remote ? "start" : "goal");
}

function reportRecovery(reason) {
  event(loop.paused ? "paused" : "recovering", { reason, round: loop.round });
  log(reason, "WARN");
  chrome();
}

function endLoop(reason, cancelled = false) {
  interruptPath(cancelled ? "路径已终止" : "路径中断");
  loop?.cancel();
  loop = null;
  playing = false;
  stopped = cancelled;
  error = reason;
  event(cancelled ? "terminated" : "failed", { reason });
  if (session && reading && !cancelled) recordResult(target());
  if (session && !sim && whole()) w.wholePose(initialState);
  log(reason, "WARN");
  note(reason);
  chrome();
}

function toggleLoop() {
  loop.paused = !loop.paused;
  event(loop.paused ? "paused" : "resumed");
  if (loop.paused) {
    playing = false;
    loop.cancel();
    log("闭环已暂停", "SYS");
  } else if (loop.dragging) {
    playing = false;
  } else if (loop.stage) {
    loop.observe(loop.stage);
  } else {
    playing = true;
    prev = performance.now();
  }
  chrome();
}

async function taskTurn(stage, signal, trace, previous_request_error) {
  const owner = session;
  const feedback = owner.motion.feedback();
  const { robot, sensors } = feedback;
  const data = {
    round: loop.round,
    attempt: loop.attempt,
    stage,
    history: loop.history,
    rejection: owner.rejection,
    interrupted: owner.interrupted,
    previous_request_error,
  };
  if (session.visual) {
    const start = performance.now();
    session.frame = w.capture(connection.perception === "assisted");

    const capture_ms = Math.round(performance.now() - start);
    event("camera", {
      round: loop.round,
      mode: connection.perception,
      sensors,
      capture_ms,
    });
    log(
      "第 " +
        loop.round +
        " 轮 · " +
        perceptionLabel() +
        " · " +
        robot.camera +
        " 640×480 · 取帧 " +
        capture_ms +
        " ms",
      "SYS",
    );
  } else {
    feedback.robot = { ...robot, friction };
    data.objects = liveObservation(objects, true);
    data.initial_xyz_m = Object.fromEntries(
      owner.initial.map((o) => [o.id, o.xyz_m]),
    );
    event("observation", {
      stage,
      round: loop.round,
      sensors,
      objects: data.objects,
    });
    log("第 " + loop.round + " 轮 · " + perceptionLabel(), "SYS");
  }
  const wait = { start: performance.now(), receivedHeaders: false, signal };
  if (session.visual) owner.wait = wait;
  try {
    return await owner.task.observe(
      connection,
      data,
      feedback,
      owner.frame,
      signal,
      trace,
      () => {
        wait.receivedHeaders = true;
      },
    );
  } finally {
    if (owner.wait === wait) owner.wait = null;
  }
}
function playReturn() {
  session.returning = true;
  addPathStep(
    session.swap
      ? "回位并检查两个落点"
      : session.scan
        ? "头部回位"
        : "松爪、抬升并回位",
  );
  loop.until = plan.until;
  event("return_start", { until: plan.until });
  log("开始回位 · 保留物体落点", "SYS");
  trace();
  playing = true;
  prev = performance.now();
  chrome();
}
function checkHome(deviation = controller.homeError(reading, executor[arm])) {
  event("return_end", { deviation });
  return atHome(deviation) ? "" : "回位误差超出容差，请检查仿真记录";
}
function finishReturn() {
  const problem = checkHome();
  if (problem) return endLoop(problem);
  if (session.swap) {
    const { score } = session.swap;
    const passed = score.passed(sim) && reading.settledFor >= 1;
    event("swap_result", {
      passed,
      stable_ms: Math.round(reading.settledFor * 1000),
      errors_mm: score.matches.map((o, i) =>
        Math.hypot(
          o.x * 300 - score.goals[i][0] * 1000,
          -o.z * 300 - score.goals[i][1] * 1000,
        ),
      ),
    });
    if (!passed) return endLoop("已回位，但两个物体未在对方原位稳定放置");
  }
  completeTask(true);
}
function completeTask(homeChecked = false) {
  if (sim && !homeChecked) {
    const issue = checkHome();
    if (issue) return endLoop(issue);
  }
  const task = session.task;
  if (task?.checks) {
    task.results = evaluateChecks(
      task.checks,
      session.initial,
      liveObservation(objects, true),
      session.visual,
    );
    event("position_checks", { results: task.results });
    if (!task.results.every((c) => c.passed))
      return endLoop("已回位，指定的位置验收未通过");
  }
  session.finished = true;
  event("completed", {
    attempt: loop.attempt,
    answer: task?.answer,
    criteria: task?.criteria,
  });
  loop = null;
  playing = false;
  log(
    task
      ? task.answer +
          " · " +
          (task.results ? "位置验收通过" : "模型确认完成") +
          " · 已回位"
      : "交换验收通过 · 已回到初始位姿",
    "DONE",
  );
  recordResult(target());
  chrome();
}
function rejectMotion(reason, proposal, detail, system = 1) {
  session.rejection = { reason, proposal, detail, system };
  event("plan_rejected", session.rejection);
  log(reason + (loop.remote ? " · 交回模型调整" : " · 重新选择路径"), "WARN");
  loop.observe("blocked");
}
function exchangeTurn(items) {
  const state = session.swap.state;
  if (!state) return localPair(loop.instruction, items);
  if (exchanged(state)) return { action: "finish" };
  const candidates = routes(state, executor);
  if (!candidates.length)
    throw Error("当前没有可达的交换路径，请检查物体、托盘位置与夹爪开度");
  return { action: "transfer", ...candidates[0] };
}
function bindExchange(result) {
  const swap = session.swap;
  const ids = result.ids;
  if (!Array.isArray(ids) || ids.length !== 2 || new Set(ids).size !== 2)
    throw Error("请选择两个不同的交换物体");
  const pair = ids.map((id) => {
    const o = find(id);
    if (!o || o.kind === "tray") throw Error("交换对象必须是可移动物体");
    return {
      center: [o.x * 0.3, -o.z * 0.3, o.h * 0.15],
      height: o.h * 0.3,
      width: o.w * 0.3,
      depth: o.d * 0.3,
    };
  });
  const surface = [tray().x * 0.3, -tray().z * 0.3, 0.059 * 0.3];
  // Never overwrite the original ground-truth goals after physics has begun.
  if (sim) throw Error("搬运已启动，请用 source_xyz_m 修正抓取中心");
  swap.score = exchangeScore(objects, pair, ids);
  swap.state = exchangeState(pair, surface);
  const items = swap.score.matches.map((o) => o.id);
  targetId = items[0];
  issued = {
    instruction: loop.instruction,
    planner: connection.mode,
    model: connection.model,
    goal: { skill: "swap", items },
  };
  event("goal", { goal: issued.goal });
  session.rejection = null;
  loop.observe("ready");
}
function actOnExchange(result) {
  const run = loop,
    swap = session.swap;

  if (result.action === "pair") {
    if (!tray()) return endLoop("交换任务需要一个空托盘作为中转区");
    try {
      return bindExchange(result);
    } catch (e) {
      return endLoop(e.message);
    }
  }
  const { state, score } = swap;
  if (result.action === "finish") {
    if (!state || !exchanged(state))
      return rejectMotion("两个物体尚未完成交换", result);
    sim.watchPlacement(score.matches.map((o, i) => [o, score.goals[i]]));
    const hold = motion(t);
    const rig = session.rig;
    if (whole()) {
      rig.withdraw = t + 0.2;
      rig.reverseSeconds = Math.max(1.4, executor[arm].minDock);
    }
    plan = {
      trace: [],
      command: () => hold,
      until: whole() ? rig.withdraw + rig.reverseSeconds + 0.6 : t + 1.2,
    };
    return playReturn();
  }
  if (!state || result.action !== "transfer")
    return rejectMotion("请先定位两个物体，再选择搬运路径", result);
  let next;
  try {
    next = compileTransfer(state, executor, result, t, !!sim);
  } catch (e) {
    if (!(e instanceof PathError)) throw e;
    rememberRejection(state, result);
    return rejectMotion(e.message, result, e.detail);
  }
  const object = score.matches[next.object];
  targetId = object.id;
  arm = next.arm;
  if (!sim) {
    session.dockEnd = next.dockSeconds;
    for (const k of [...issued.goal.items, trayId, "robot"]) hidden.delete(k);
    sim = dynamics(
      mj,
      objects,
      bases(),
      friction,
      object,
      home(arm),
      tray(),
      controller.drive(next.group, session.rig, next.dockSeconds),
      true,
    );
  }
  sim.selectTransfer(next.group, object, next.goal);
  if (session.rejection) {
    corrections++;
    run.attempt++;
  }
  session.rejection = null;
  session.last = result;
  swap.current = next.object;
  plan = next;
  run.until = next.until;
  const label =
    (executor.length === 1 ? "机械臂" : armName()) +
    " · " +
    result.from +
    " → " +
    result.to;
  log(addPathStep(label), "SYS");
  event("transfer", {
    resources: next.binding,
    proposal: result,
    points: next.points,
    until: next.until,
    group: next.group.id,
  });
  tree();
  trace();
  playing = true;
  prev = performance.now();
  chrome();
}
function finishTransfer() {
  const { state, score, current } = session.swap;
  const move = session.last;
  if (reading.grasped && reading.peak > 0.04) score.lifted.add(current);
  state.lastContact = {
    both_fingers: reading.held,
    released: reading.fingerContacts === 0,
  };
  if (!reading.grasped || reading.stable < 1)
    return endLoop("搬运未稳定落位，请检查夹持与中转区");
  state.at[current] = move.to;
  state.moves.push({ from: move.from, to: move.to, arm: move.arm });
  event("transfer_end", {
    from: move.from,
    to: move.to,
    contacts: state.lastContact,
  });
  loop.observe("feedback");
}

function actOnMotion(result) {
  const { task, motion: runner } = session;
  let intent;
  try {
    intent = task.accept(result, session.frame);
    if (result.landmarks) event("landmarks", { landmarks: task.landmarks });
  } catch (e) {
    return rejectMotion(e.message, result, undefined, 2);
  }
  if (intent.action === "observe") {
    session.rejection = null;
    return loop.observe("observe");
  }
  let accepted;
  try {
    accepted = runner.submit(
      intent,
      task.references(
        session.visual ? undefined : liveObservation(objects, true),
      ),
    );
  } catch (e) {
    if (!(e instanceof PathError)) throw e;
    return rejectMotion(e.message, intent, e.detail);
  }
  if (!accepted) return completeTask();
  sim = runner;
  executor = runner.groups;
  arm = runner.arm;
  plan = accepted.plan;
  session.scan = accepted.scan;
  if (accepted.first) {
    event("accepted", {
      resources: plan.binding,
      group: runner.group.id,
      frame: "world_z_up",
    });
    hidden.delete("robot");
    tree();
  }
  if (intent.action === "retry") loop.attempt++;
  if (session.rejection) corrections++;
  session.rejection = null;
  session.interrupted = false;
  if (intent.action === "return_home") return playReturn();
  loop.until = plan.until;
  const name = addPathStep(
    labels[intent.action] +
      (intent.points ? " · " + intent.points.length + " 个路径点" : ""),
  );
  event(accepted.scan ? "head_motion" : "path", {
    proposal: intent,
    until: plan.until,
    attempt: loop.attempt,
  });
  if (plan.timings?.length) {
    event("retimed", { timings: plan.timings });
    log("按关节或夹爪限速延长 " + plan.timings.length + " 段运动时间", "SYS");
  }
  log(runner.group.id + " · " + name, "SYS");
  trace();
  prev = performance.now();
  playing = true;
  chrome();
}
async function decideNext(stage, signal, previousFailure) {
  playing = false;
  chrome();
  const { round, instruction, attempt, history } = loop;
  const traceCloud = cloudLogger("第 " + round + " 轮");
  if (loop.remote) return taskTurn(stage, signal, traceCloud, previousFailure);
  const items = liveObservation(objects);
  if (session?.swap) return exchangeTurn(items);
  if (stage === "goal") {
    log("第 " + round + " 轮 · 解析抓放指令", "SYS");
    const packet = await requestGoal(
      connection,
      instruction,
      items,
      signal,
      traceCloud,
    );
    if (packet.action === "stop") return packet;
    return { action: "goal", packet };
  }

  const feedback = {
    previous_request_error: previousFailure,
    sim_ms: Math.round(t * 1000),
    arm: sim ? executor[arm].id : undefined,
    contacts: reading?.contacts ?? 0,
    grasped: reading?.grasped ?? false,
    gripper_m: reading ? reading.width * 0.3 : undefined,
    height_m: reading?.height,
    peak_m: reading?.peak,
    stable_ms: Math.round((reading?.stable ?? 0) * 1000),
    friction,
    mass_kg: target().mass ?? 0.12,
    corrections,
    docking_error_m: reading?.whole?.docking_error_m,
    error: error || undefined,
  };
  const allowed_actions = actionsFor(stage, feedback);
  const observation = {
    instruction,
    goal: issued.goal,
    round,
    attempt,
    stage,
    objects: items,
    feedback,
    history: history.slice(),
    allowed_actions,
  };
  event("observation", {
    round,
    stage,
    attempt,
    feedback,
    objects: items,
    allowed_actions,
  });
  log(
    stage === "blocked"
      ? `第 ${round} 轮 · 请求模型调整抓放方案`
      : `第 ${round} 轮 · 接触 ${feedback.contacts}/2 · 高度 ${Math.round((feedback.height_m ?? 0) * 1000)} mm`,
    "SYS",
  );
  return { action: offlineAction(observation) };
}

function applyDecision(result) {
  const { action, packet, reason } = result;
  const run = loop;
  event("decision", {
    round: run.round,
    action,
    attempt: run.attempt,
    reason,
  });
  log(`第 ${run.round} 轮 · ${labels[action]}`, "INFO");
  if (action === "stop")
    return endLoop(reason || error || "规划器已终止任务", true);
  if (action === "ask_user") {
    run.paused = true;
    run.stage = "paused";
    run.notice = (reason || "请调整目标位置") + " · 调整后点击继续";
    return reportRecovery(run.notice);
  }
  if (run.remote) return actOnMotion(result);
  if (session?.swap) return actOnExchange(result);
  switch (action) {
    case "goal":
    case "approach":
    case "replan": {
      if (action === "goal") {
        issued = packet;
        targetId = packet.goal.target;
        trayId = packet.goal.destination;
        event("goal", { goal: issued.goal });
      }
      if (!t && !sim) {
        if (!check()) {
          if (run.stage !== "blocked") {
            loop = null;
            chrome();
          }
          return;
        }
        run.until = 1;
        break;
      }
      origin = top(target());
      replan = t > 1 ? { t, p: lastPose } : null;
      const issue = placement();
      if (issue) {
        if (t >= 2.9 || run.round >= maxRounds) return endLoop(issue);
        run.paused = true;
        run.stage = "moved";
        run.notice = issue + "。请把目标拖回可达范围，再点击继续";
        return reportRecovery(run.notice);
      }
      if (action === "replan") {
        corrections++;
        event("replanned", { group: executor[arm].id });
      }
      trace();
      run.until = t < 1 ? 1 : 3.4;
      break;
    }
    case "grip":
    case "grip_firm":
      if (action === "grip_firm") run.firmAt = t;
      run.until = 4.2;
      break;
    case "carry":
    case "carry_low":
    case "carry_firm":
      run.until = 7.3;
      if (action === "carry_firm") run.firmAt ??= t;
      if (action === "carry_low") {
        const start = { ...target(), x: origin.x, z: origin.z };
        const snapshot = objects.map((o) => (o === target() ? start : o));
        try {
          plan = planPick(
            executor,
            snapshot,
            start,
            tray(),
            executor[arm].id,
            t,
            null,
            motion(t).q,
            0.6,
          );
        } catch (e) {
          if (!(e instanceof PathError)) throw e;
          // The original, fully checked transfer is still valid at this checkpoint.
          reportRecovery("低弧路径不可用，沿已验证的标准路径搬运");
          run.history.at(-1).action = "carry";
          break;
        }
        run.lift = 0.6;
        trace();
      }
      break;
    case "release":
      run.until = demoEnd();
      break;
    case "retry": {
      const next = planPick(
        executor,
        objects,
        target(),
        tray(),
        executor[arm].id,
        0,
        null,
        null,
      );
      previousMetrics.push(metrics);
      metrics = [];
      run.attempt++;
      run.firmAt = 3.4;
      run.lift = undefined;
      sim.retry();
      t = 0;
      phase = 0;
      error = "";
      replan = null;
      plan = next;
      origin = top(target());
      trace();
      run.until = 1;
      break;
    }
  }
  prev = performance.now();
  playing = true;
  chrome();
}

function reachCheckpoint() {
  if (session) {
    playing = false;
    if (session.swap)
      return session.returning ? finishReturn() : finishTransfer();
    session.scan = false;
    let feedback;
    try {
      feedback = session.motion.checkpoint();
    } catch (e) {
      if (e instanceof PathError)
        return rejectMotion(e.message, session.motion.last, e.detail);
      throw e;
    }
    if (feedback.deviation) {
      const issue = checkHome(feedback.deviation);
      if (issue) return endLoop(issue);
    }
    if (session.returning) return completeTask(true);
    return loop.observe(feedback.stage);
  }
  if (!complete()) {
    loop.observe(milestones.get(t));
    return;
  }
  // Only retry after returning home, when the same object is back on the table.
  if (
    error &&
    loop.attempt === 1 &&
    Math.abs(target().y) < 0.006 &&
    !controller.fault(reading)
  ) {
    loop.observe("failed");
    return;
  }
  loop = null;
  chrome();
}

function language() {
  show(
    connection.mode === "local" ? "输入抓放指令" : "输入任务指令",
    '<div class="between planmode"><span>' +
      perceptionLabel() +
      (connection.model ? " · " + esc(connection.model) : "") +
      "</span>" +
      btn("connection", ic("sliders", 15) + "配置服务") +
      "</div>" +
      '<textarea aria-label="抓放指令" id="instruction" rows="2" maxlength="500" placeholder="把橙色方块放入托盘"></textarea>' +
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
      (connection.mode === "local"
        ? ""
        : '<p class="minor transfer">向 ' +
          esc(new URL(connection.url).host) +
          (visual()
            ? " 发送指令、" +
              (r().camera.kind === "head" ? "头部" : "工位") +
              "相机画面和传感器反馈"
            : " 发送指令与仿真真值") +
          "</p>") +
      '<div id="preview" role="status"></div><div class="inbar commands">' +
      btn("task", "手动选择") +
      '<button id="ask">仅预览</button><button id="accept" hidden>仅应用</button><button id="execute" hidden>运行预览</button><button id="startLoop" class="primary">开始闭环</button></div>',
    "start",
  );
  const input = $("instruction"),
    notice = $("preview"),
    ask = $("ask"),
    exec = $("execute"),
    apply = $("accept");
  const sentence = (a, b) =>
    a && b ? "把" + a.name + " #" + a.id + " 放入" + b.name + " #" + b.id : "";
  if (connection.mode !== "local") {
    if (visual()) modal.querySelector(".refs")?.remove();
    ask.hidden = true;
    modal.querySelector('[data-action="task"]').hidden = true;
    input.placeholder = "例如，观察桌面并描述物体的相对位置";
    input.setAttribute("aria-label", "任务指令");
  }
  input.value = visual()
    ? visualDraft
    : draft || (connection.mode === "local" ? sentence(target(), tray()) : "");
  ask.hidden = connection.mode !== "local" || wantsExchange(input.value);
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
  let packet,
    source = target(),
    dest = tray();
  const clear = () => {
    if (visual()) visualDraft = input.value;
    else draft = input.value;
    pending?.abort();
    notice.textContent = "";
    ask.hidden = connection.mode !== "local" || wantsExchange(input.value);
    ask.disabled = false;
    $("startLoop").disabled = false;
    exec.hidden = apply.hidden = true;
    ask.textContent = "仅预览";
  };
  $("startLoop").onclick = () => {
    if (!input.value.trim() || input.value.trim().length > 500) {
      notice.className = "problem";
      notice.textContent = "请输入 1～500 字的任务指令";
      return;
    }
    startLoop(input.value.trim());
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $("startLoop").click();
    }
  };
  input.oninput = clear;
  for (const b of modal.querySelectorAll("[data-ref]"))
    b.onclick = () => {
      const o = find(b.dataset.ref);
      if (connection.mode !== "local") {
        input.setRangeText(
          " #" + o.id + " ",
          input.selectionStart,
          input.selectionEnd,
          "end",
        );
        clear();
        input.focus();
        return;
      }
      if (o.kind === "tray") dest = o;
      else source = o;
      input.value = sentence(source, dest);
      clear();
    };
  ask.onclick = async () => {
    if (connection.mode !== "local") return;
    clear();
    const ac = (pending = new AbortController());
    ask.disabled = true;
    $("startLoop").disabled = true;
    ask.textContent = "正在规划…";
    try {
      const snapshot = objects.map((o) => ({ ...o, x: o.x0, z: o.z0 }));
      const result = await requestGoal(
        connection,
        input.value.trim(),
        observation(snapshot),
        ac.signal,
        cloudLogger("预览"),
      );
      if (ac.signal.aborted || !notice.isConnected) return;
      packet = result;
      const a = snapshot.find((o) => o.id === packet.goal.target),
        b = snapshot.find((o) => o.id === packet.goal.destination);
      const { group } = controller.preview(snapshot, a, b).plan;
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
        if (whole() && e instanceof PathError && e.time < ends[2])
          offerPickSpot(
            notice,
            find(packet.goal.target),
            find(packet.goal.destination),
          );
        else
          notice.textContent = e.message.replace(/^CAPABILITY_MISSING · /, "");
      }
    } finally {
      if (ac === pending) {
        ask.disabled = false;
        if (notice.isConnected) $("startLoop").disabled = false;
        ask.textContent = "仅预览";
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
    reset(
      logs.filter((q) => q.exchange?.observation_id === packet.observation_id),
    );
    setTab(0);
    if (start) dispatch("play", "preview");
  }
  exec.onclick = () => commit(true);
  apply.onclick = () => commit(false);
}
function currentGoal() {
  return (
    issued?.goal ||
    (connection.mode !== "local"
      ? null
      : {
          skill: "pick_place",
          target: targetId,
          destination: trayId,
        })
  );
}
const eventLayers = {
  retimed: 1,
  control_fault: 0,
  instruction: 2,
  goal: 2,
  decision: 2,
  completed: 2,
  position_checks: 2,
  landmarks: 2,
  plan_rejected: 1,
  accepted: 1,
  path: 1,
  head_motion: 1,
  return_start: 1,
  transfer_end: 1,
  return_end: 0,
  camera: 0,
};
function event(kind, detail = {}) {
  events.push({
    type: kind,
    system: eventLayers[kind],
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
    perception: session ? connection.perception : undefined,
    planner: issued?.planner || events[0]?.planner || "manual",
    goal: !issued && events[0]?.type === "instruction" ? null : currentGoal(),
    state: loop
      ? loop.paused
        ? "paused"
        : playing
          ? "running"
          : "thinking"
      : stopped
        ? "terminated"
        : error
          ? "failed"
          : complete()
            ? "completed"
            : playing
              ? "running"
              : t
                ? "paused"
                : "ready",
    reason: error || undefined,
    stage: session ? loop?.stage || session.steps.at(-1)?.name : stages[step()],
    corrections,
    result: session?.task
      ? {
          answer: session.task.answer,
          criteria: session.task.criteria,
          verification: session.task.results
            ? "position_checks"
            : session.finished
              ? "model"
              : undefined,
          checks: session.task.results,
        }
      : reading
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
      ? {
          urdf: controller.station.source,
          joint_order: controller.station.joints,
          feedback: reading?.whole,
        }
      : undefined,
    final_objects:
      session?.task && !loop && !session.visual
        ? liveObservation(objects, true)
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

const duringLoop = new Set([
  "tab",
  "fold",
  "panel",
  "camera",
  "collision",
  "fit",
  "zoomIn",
  "zoomOut",
  "grid",
  "path",
  "expand",
  "disturb",
  "drag",
  "move",
  "select",
  "export",
]);
function dispatch(a, v) {
  if (a === "help") {
    if (loop && !loop.paused) return note("请先暂停任务再查看帮助");
    if (playing) {
      playing = false;
      event("paused");
      chrome();
    }
    openHelp(v, ic);
    return;
  }
  if (a === "dragEnd") {
    if (loop?.dragging) {
      loop.dragging = false;
      loop.observe("moved");
      chrome();
    }
    return;
  }
  if (loop) {
    if (a === "pick" || (session?.visual && a === "collision")) return;
    if (a === "panel" && Number(v) === 1) return;
    if (a === "play") return toggleLoop();
    if (a === "terminate") return endLoop("已终止闭环任务", true);
    if (a === "reset") {
      endLoop("已终止闭环任务", true);
      reset();
      return;
    }
    if (!duringLoop.has(a)) return note("请先终止闭环任务再修改配置");
  }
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
      const s = controller.station.source,
        c = s.collisions;
      show(
        "智元 G2 · URDF 模型",
        `<p>AgibotTech / GenieSim · ${s.name}</p>
        <div class="sourceCard"><b>G2.urdf</b><p>${s.links} 个连杆 · ${s.joints} 个关节 · 总质量 ${s.mass_kg.toFixed(3)} kg<br>${s.moving} 个活动关节中有 ${s.mimic} 个跟随关节</p>
        <b>${s.collision_count} 个碰撞体</b><p>${c.sphere} 个球体 · ${c.cylinder} 个圆柱 · ${c.box} 个盒体 · ${c.mesh} 个网格凸包</p>
        <div class="minor">SHA-256</div><code>${s.sha256}</code></div>
        <p class="minor">仿真模型 · 自碰撞检查仅覆盖部分连杆</p>` +
          btn("saveURDF", ic("download", 16) + "下载 G2.urdf", "outline") +
          btn(
            "saveMJCF",
            ic("download", 16) + "下载 MuJoCo 工位 XML",
            "outline",
          ),
        "robot",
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
      } else if (session?.swap && v !== "preview") {
        return startLoop(events[0].instruction);
      } else if (v !== "preview" && shouldPlan()) {
        const text = (visual() ? visualDraft : draft).trim();
        return text ? startLoop(text) : language();
      } else if (check()) {
        if (t) event("resumed");
        playing = true;
        prev = performance.now();
      }
      chrome();
      break;
    case "step":
      if (connection.mode !== "local" || session?.swap) return;
      playing = false;
      if (check()) {
        t = step() === 5 ? demoEnd() : ends[step() + 1];
        update();
      }
      break;
    case "reset":
      reset();
      note("场景已重置");
      break;
    case "fold":
      foldConsole(!$("console").classList.contains("fold"));
      break;
    case "tab":
      setTab(n);
      break;
    case "panel":
      right = n;
      panel();
      $("panel").scrollTop = 0;
      break;
    case "pick":
      pick(v);
      break;
    case "inspect":
      if (compact.matches && !["robots", "environment", "objects"].includes(v))
        showTree(false);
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
      relocate(find(v[0]), v[1], v[2], true);
      break;
    case "grid":
      grid = !grid;
      saveDisplay();
      w.grid(grid);
      states();
      break;
    case "path":
      path = !path;
      saveDisplay();
      trace();
      states();
      break;
    case "fit":
      view = 0;
      w.fit();
      states();
      break;
    case "camera":
      view = n;
      w.fit(n);
      states();
      if (whole() && right === 2) panel();
      break;
    case "expand":
      expandView(!document.body.classList.contains("large"));
      break;
    case "zoomIn":
    case "zoomOut":
      w.zoom(a === "zoomIn" ? 1.1 : 1 / 1.1);
      break;
    case "disturb": {
      if (!canDisturb()) break;
      const o = target(),
        x = o.x + (o.x < 0.7 ? 1 : -1) / 6;
      relocate(o, x, o.z);
      if (!error && !loop) {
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
        "<p>切换会重置进度。G2 使用专用工位。</p>" +
          item(
            "scene",
            3,
            "bot",
            "智元 G2 · 整机仿真",
            "四轮底盘 · 双臂双夹爪",
            whole(),
          ) +
          item("urdf", "", "boxes", "导入 URDF", "关节试动与执行组绑定") +
          Object.keys(robots)
            .filter((k) => !isStation(k) && (k !== "custom" || custom))
            .sort((a, b) => (robots[b].count ?? 100) - (robots[a].count ?? 100))
            .map((k) =>
              item(
                "profile",
                k,
                "bot",
                robots[k].code + " · " + robots[k].name,
                robots[k].description,
                k === type,
              ),
            )
            .join(""),
        "robot",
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
        "<p>切换模板会替换当前布局。</p>" +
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
          item("objects", "", "box", "管理当前物体", "编辑或添加"),
        "scene",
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
        (connection.mode === "local"
          ? item("task", "", "path", "抓取与放置", "离线演示", true)
          : item(
              "language",
              "",
              "brain",
              "自主任务",
              "观察、规划与反馈",
              true,
            )) +
          item(
            "help",
            "physics",
            "way",
            "抓放技能说明",
            "定位 · 夹持 · 搬运 · 放置",
          ) +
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
        "<p>网关接口预览 · 未接入实际模型</p>" +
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
    case "physics":
      show(
        "接触物理实验",
        '<p class="minor">切换预设会重置本轮</p>' +
          item(
            "friction",
            "1",
            "box",
            "标准抓取 · μ 1.00",
            "默认指垫",
            friction === 1,
          ) +
          item(
            "friction",
            "0.02",
            "activity",
            "低摩擦 · μ 0.02",
            "易滑落",
            friction === 0.02,
          ) +
          '<label>目标质量（克）</label><input type="number" id="mass" min="20" max="1000" step="10" value="' +
          Math.round((target()?.mass ?? 0.12) * 1000) +
          '">' +
          btn("friction", "应用质量并重置", "primary massApply", friction),
        "physics",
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
    case "plannerSettings":
    case "connection":
      plannerSettings();
      break;
    case "settings":
      show(
        "工作台配置",
        item("connection", "", "brain", "规划服务", modes[connection.mode]) +
          item(
            "robot",
            "",
            "bot",
            r().code + " · " + r().name,
            "切换本体配置",
          ) +
          (connection.mode === "local"
            ? item("task", "", "target", "任务目标", "绑定抓取物体与托盘")
            : "") +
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
          item("load", "", "folder", "打开项目", "本地 JSON"),
        "start",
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
        history.length
          ? history
              .slice(0, 10)
              .map(
                (h, i) =>
                  '<div class="item"><div><b>#' +
                  (history.length - i) +
                  "　" +
                  h.robot +
                  " · " +
                  esc(h.task) +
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
          : "<p>暂无实验记录</p>",
        "logs",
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
              Math.round(d[3] * 300) +
                " mm" +
                (d[0] !== "tray" && !openingCheck(executor, d[3]).fits
                  ? " · 超出夹爪开度"
                  : ""),
            ),
          )
          .join(""),
      );
      break;
    case "new": {
      const id = "obj" + ++serial,
        o = object(n, 0, 0, id);
      let spot = whole() && o.kind !== "tray" ? pickSpot(o, tray()) : null;
      const fallback = whole() && o.kind !== "tray" && !spot;
      for (let z = 0.97; z >= -1.14 && !spot; z -= 0.22)
        for (let x = 1.94 - o.w / 2; x >= -1.95 + o.w / 2; x -= 0.22) {
          if (!freeSpot(o, x, z)) continue;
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
      note(
        fallback
          ? "未找到推荐抓取位置，请拖动调整布局"
          : "已添加 · 拖动调整位置",
      );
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
    case "smaller": {
      const o = find(v);
      if (!o || !smaller.has(o.type)) break;
      const next = object(smaller.get(o.type), o.x0, o.z0, o.id);
      if (!openingCheck(executor, next.w).fits) break;
      Object.assign(o, next);
      issued = null;
      draft = "";
      w.rebuild(objects);
      reset();
      note("已换成" + o.name + "，位置和质量不变");
      break;
    }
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
              (!tr && !openingCheck(executor, o.w).fits
                ? " · 超出夹爪开度"
                : "") +
              "</option>",
          )
          .join("");
      show(
        "配置抓放任务",
        '<label>抓取物体</label><select id="source">' +
          options(false) +
          '</select><label>放置区域</label><select id="destination">' +
          options(true) +
          "</select><p>应用后重置本轮</p>" +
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
        previousMetrics,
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
      typeof j.type !== "string" ||
      !Object.hasOwn(robots, j.type) ||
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
    $("helpPage").open ||
    $("inspector").open ||
    modal.open ||
    e.target.matches("input,select,textarea")
  )
    return;
  if (e.key === "Enter" && e.target.matches("#tree .row")) {
    const id = e.target.dataset.v;
    e.target.click();
    if (!modal.open)
      $("tree")
        .querySelector('[data-v="' + id + '"]')
        ?.focus();
    return;
  }
  if (loop && e.key === "Escape") {
    e.preventDefault();
    dispatch("terminate");
    return;
  }
  if (e.key === "Escape") {
    if (document.body.classList.contains("large")) expandView(false);
    else if (compact.matches) showTree(false);
  }
  if (e.code === "Space") {
    e.preventDefault();
    if (!e.repeat) dispatch("play");
  }
});
let prev = performance.now();
function updateVisionWait(now) {
  const wait = session?.wait;
  if (!wait || wait.signal.aborted || !loop || loop.paused) return;
  const seconds = Math.max(0, Math.floor((now - wait.start) / 1000));
  const phase = wait.receivedHeaders ? "等待完整回复" : "等待服务响应";
  const label =
    "第 " +
    loop.round +
    " 轮 · " +
    phase +
    " " +
    seconds +
    "/" +
    plannerTimeoutMs(true) / 1000 +
    " s";
  if ($("status").textContent !== label) $("status").textContent = label;
}
function frame(now) {
  const dt = clamp((now - prev) / 1000, 0, 0.15);
  prev = now;
  if (session?.wait) updateVisionWait(now);
  if (jog) jogStep(dt);
  else if (playing) {
    t = Math.min(loop?.until ?? demoEnd(), t + dt * speed);
    try {
      update();
      if (loop && t === loop.until) reachCheckpoint();
    } catch (e) {
      if (session?.motion) reading = session.motion.reading;
      t = reading?.time ?? 0;
      event("control_fault", { reason: e.message });
      endLoop(e.message);
    }
  }
  w.refresh();
  requestAnimationFrame(frame);
}
try {
  w = world($("canvas"), dispatch);
  w.grid(grid);
} catch (err) {
  show(
    "无法初始化三维视口",
    "<p>请使用支持 WebGL 2 的桌面浏览器，开启图形加速后重新打开文件。</p>",
  );
  throw err;
}
$("status").textContent = "加载物理引擎";
document.querySelectorAll("header,main").forEach((el) => (el.inert = true));
Promise.all([loadPhysics(), restoreConnections().catch(() => profile("local"))])
  .then(([engine, saved]) => {
    connection = saved;
    if (saved.unavailable) note("无法读取已保存的规划密钥，请检查配置");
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
