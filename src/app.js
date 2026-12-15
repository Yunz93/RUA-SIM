import {
  exportEpisode,
  recordedPlayback,
} from "./simulation/teleop-recorder.js";
import { createTeleop } from "./simulation/teleop.js";
import {
  episodeArchive,
  episodeLibrary,
  readEpisodes,
} from "./simulation/episode-library.js";
import { mountTeleop } from "./ui/teleop.js";
import { SimulationClock } from "./runtime/clock.ts";
import { sampleMotion } from "./runtime/telemetry.ts";
import { tr, message, locale, setLocale, bindShell } from "./ui/i18n/index.js";
import { openPlannerSettings } from "./ui/planner-settings.js";
import { openHelp } from "./ui/help.js";
import { perceptions } from "./planning/perception.js";
import { Mission } from "./planning/mission.js";
import { MotionExecutor, atHome } from "./simulation/executor.js";
import { createPlant, traySurface } from "./simulation/plant.js";
import { wantsExchange, localPair } from "./planning/tasks/exchange.js";
import {
  isOfflineSequence,
  offlineSequence,
} from "./planning/tasks/sequence.js";
import { executeSequence } from "./simulation/offline-sequence.js";
import {
  exchangeState,
  exchanged,
  routes,
  compileTransfer,
  rememberRejection,
} from "./simulation/exchange.js";
import { evaluateChecks, exchangeScore } from "./simulation/scoring.js";
import { measuredTCP } from "./simulation/motion.js";
import { profile, restoreConnections } from "./planning/connections.js";
import { resourceMap } from "./simulation/resources.js";
import { policyTypes } from "./planning/policies.js";
import {
  observation,
  requestGoal,
  offlineAction,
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
import { icons, ic, esc, btn, art as renderArt } from "./ui/icons.js";
import {
  loadRunHistory,
  saveRunHistory,
  clearRunHistory,
  UndoStack,
} from "./ui/history.js";
import { themePreference, applyTheme, onThemeChange } from "./ui/theme.js";
import { createConsoleView } from "./ui/console-view.js";

const $ = (id) => document.getElementById(id);
const undoStack = new UndoStack(40);
let logFilter = "all";
document
  .querySelectorAll("[data-icon]")
  .forEach((b) => b.insertAdjacentHTML("afterbegin", ic(b.dataset.icon)));
const renderShell = bindShell();
renderShell();
$("locale").value = locale;
const compact = matchMedia("(max-width: 1040px)");
const treeToggle = $("toggleTree");
function showTree(open) {
  document.body.classList.toggle("tree-hidden", !open);
  treeToggle.setAttribute("aria-expanded", String(open));
  treeToggle.title = open ? tr("收起场景树") : tr("显示场景树和资产库");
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
  expandButton.title = on ? tr("退出展开视口") : tr("展开视口");
  expandButton.setAttribute("aria-pressed", String(on));
  expandButton.innerHTML = ic(on ? "shrink" : "expand");
  treeToggle.disabled = on;
}
function foldConsole(fold) {
  $("console").classList.toggle("fold", fold);
  const toggle = document.querySelector("[data-action=fold]");
  toggle.title = fold ? tr("展开面板") : tr("折叠面板");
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
function renderNav() {
  $("rail").innerHTML = nav
    .map(
      ([a, i, s], n) =>
        (n === 4 ? "<hr>" : "") +
        btn(a, ic(i, 21) + tr(s), n === 0 ? "active" : ""),
    )
    .join("");
}
renderNav();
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
          tr("换成 {0} mm {1}", Math.round(small[3] * 300), tr(small[1])),
          "outline",
          o.id,
        )
      : tr("请选择更小的目标或更换夹爪。");
  return (
    '<p class="minor">' +
    tr(
      "夹爪最大开度 {0} mm，目标宽 {1} mm，预留 6 mm 后需 {2} mm。",
      available,
      Math.round(o.w * 300),
      required,
    ) +
    "</p>" +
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
// Protocol names stay stable across language changes, including saved scenes.
const objectName = (o) => tr(o.name);
const robotName = () => (activeRobot() ? r().name : tr(r().name));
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
const art = (t) => renderArt(t, defs, hex);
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
function installRobot(robot) {
  if (isStation(type)) sceneId = 0;
  releaseRobot(custom);
  custom = robot;
  robots.custom.name = robot.name.slice(0, 36);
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
    ? !!loop &&
      !session.sequence &&
      !session.returning &&
      !!session.motion?.canDisturb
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
let activeNotice = "";
function note(s) {
  activeNotice = s.replace(/^CAPABILITY_MISSING · /, "");
  $("message").textContent = message(activeNotice);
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
const verbatimLength = Symbol("verbatimLength");
function log(s, l = "INFO", verbatim = "") {
  logs.push({ at: stamp(), l, s, [verbatimLength]: verbatim.length });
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
function logText(q) {
  // Leave the user instruction, model reply and expanded JSON verbatim.
  const keep = q[verbatimLength];
  if (keep) return q.s.slice(0, keep) + message(q.s.slice(keep));
  if (q.exchange?.direction === "send") {
    const payload = q.exchange.message?.user ?? q.exchange.message;
    if (payload?.feedback || payload?.rejection) return message(q.s);
  }
  if (q.exchange)
    return q.s.replace(/^云端 · (第 \d+ 轮|预览)/, (prefix) => message(prefix));
  if (q.s.startsWith("System 2 · "))
    return q.s.replace(
      /^System 2 · 离线规则 · /,
      "System 2 · " + tr("离线规则") + " · ",
    );
  return message(q.s);
}
const consoleView = createConsoleView({
  el: $("logs"),
  cameraLogs,
  logText,
  onCopy: (ok) => note(ok ? "已复制到剪贴板" : "复制失败"),
});
function renderLogs() {
  const g = whole()
    ? { names: controller.station.joints, units: [] }
    : executor[arm] || { names: [], units: [] };
  const protoSig =
    runID +
    ":" +
    events.length +
    ":" +
    (loop ? (loop.paused ? "lp" : playing ? "lr" : "lt") : "") +
    ":" +
    (stopped ? 1 : 0) +
    ":" +
    error +
    ":" +
    (complete() ? 1 : 0) +
    ":" +
    (playing ? 1 : 0) +
    ":" +
    (t > 0 ? 1 : 0) +
    ":" +
    arm +
    ":" +
    corrections;
  consoleView.render({
    tab,
    logs,
    filter: logFilter,
    metrics,
    chartEnd: chartEnd(),
    session,
    reading,
    friction,
    whole: whole(),
    actualBody: actual()?.body,
    parkedPose: parkedPose(),
    joints,
    jointNames: g.names,
    jointUnits: g.units,
    protocol,
    protocolSig: protoSig,
  });
}
function renderTiles() {
  $("tiles").innerHTML = (whole() ? [6, 7, 8, 10, 4, 11] : [0, 1, 2, 3, 4, 5])
    .map((i) => btn("new", art(i) + tr(defs[i][1]), "", i))
    .join("");
}
function renderTabs() {
  $("tabs").innerHTML = [
    tr("运行日志"),
    tr("关节状态"),
    tr("协议消息"),
    tr("物理数据"),
  ]
    .map(
      (s, i) =>
        '<button role="tab" aria-selected="' +
        (tab === i) +
        '" class="tab ' +
        (tab === i ? "chosen" : "") +
        '" data-action="tab" data-v="' +
        i +
        '">' +
        s +
        "</button>",
    )
    .join("");
  if ($("logFilter")) $("logFilter").hidden = tab !== 0;
  if ($("clearLogs")) $("clearLogs").hidden = tab !== 0;
}
function setTab(n) {
  foldConsole(false);
  tab = n;
  renderTabs();
  renderLogs();
}
function tree() {
  const row = (id, icon, name, sub = false, col, group = false, last = false) =>
    '<div role="treeitem" aria-selected="' +
    (choice === id) +
    '" tabindex="0" class="row ' +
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
    esc(name) +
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
    category("robots", "bot", tr("机器人"), [
      [
        "robot",
        "bot",
        r().code + " " + (r().arms?.length > 1 ? tr("双臂") : robotName()),
      ],
    ]) +
    category("environment", "layers", tr("环境"), [
      ["table", "table", tr("实验台")],
    ]) +
    category(
      "objects",
      "box",
      tr("物体 ({0})", objects.length),
      objects.map((o) => [o.id, o.kind, objectName(o), hex(o.color)]),
    );
  for (const row of $("tree").querySelectorAll(".row")) {
    const name = row.querySelector("b").textContent;
    row.title = name;
    const eye = row.querySelector("button");
    if (eye)
      eye.title = (hidden.has(row.dataset.v) ? tr("显示") : tr("隐藏")) + name;
    if (
      collapsed.has(row.dataset.v) ||
      ["robots", "environment", "objects"].includes(row.dataset.v)
    )
      row.setAttribute("aria-expanded", String(!collapsed.has(row.dataset.v)));
  }
  $("project").innerHTML =
    ic("project", 17) + tr(presets[sceneId]) + ic("down", 14);
  $("footRobot").textContent =
    r().code + " · " + (activeRobot()?.name || robotName());
}
const whole = () => isStation(type);
let collisionView = false;
let initialState = [],
  jog = null;
const cameraNames = () => [
  tr("自由视角"),
  tr("俯视图"),
  tr("正视图"),
  tr("侧视图"),
  ...(whole() ? [tr("头部相机")] : []),
];
const armName = () => (arm === 0 ? "左臂" : "右臂");
const actual = () => jog?.reading?.whole || reading?.whole;
const parkedPose = () => controller.pose(session?.rig?.gaze);
function statusStrip() {
  const s = actual(),
    base = s?.base_xyz_m;
  if ($("g2status"))
    $("g2status").textContent = base
      ? tr(
          "行进 {0} mm  ·  接地 {1}/4  ·  {2}",
          Math.round((controller.station.startY - base[1]) * 1000),
          s.wheels,
          jog ? tr("整机试动") : tr(armName()),
        )
      : tr("四轮转向  ·  2 × 7 轴  ·  {0}", tr(armName()));
  if ($("g2pose")) {
    const q = s?.body || parkedPose();
    const entries = [
      [
        tr("底盘 X / Y"),
        Math.round(q[0] * 1000) + " / " + Math.round(-q[2] * 1000) + " mm",
      ],
      [tr("车轮接地"), s ? s.wheels + " / 4" : tr("待启动")],
      ...controller.readouts(q).map(([k, v]) => [tr(k), v]),
    ];
    const box = $("g2pose");
    if (box.childElementCount !== entries.length) {
      box.innerHTML = entries
        .map(
          ([k, v]) =>
            '<div class="between"><span>' +
            esc(k) +
            "</span><b>" +
            esc(v) +
            "</b></div>",
        )
        .join("");
    } else {
      for (let i = 0; i < entries.length; i++) {
        const row = box.children[i];
        if (row.firstChild.textContent !== entries[i][0])
          row.firstChild.textContent = entries[i][0];
        if (row.lastChild.textContent !== entries[i][1])
          row.lastChild.textContent = entries[i][1];
      }
    }
  }
}
function bodyPanel() {
  const source = controller.station.source;
  $("panel").innerHTML =
    '<div class="pad wholePanel"><div class="between"><h3>' +
    tr("智元 G2") +
    '</h3><span class="pill">' +
    tr("整机仿真") +
    "</span></div>" +
    `<section class="sourceCard">
      <div class="between"><b>G2.urdf</b><span>${source.mass_kg.toFixed(2)} kg</span></div>
      <div class="minor">${source.links} ${tr("连杆")} · ${source.moving} ${tr("活动关节")} · ${source.collision_count} ${tr("碰撞体")}</div>
      <div class="model-actions">
        ${btn("collision", ic("boxes", 14) + '<span id="toggleText">' + (collisionView ? tr("显示外观") : tr("显示碰撞体")) + "</span>")}
        ${btn("sourceInfo", ic("info", 14) + tr("模型详情"))}
      </div>
    </section><div id="g2pose"></div>` +
    btn(
      "camera",
      ic("cam", 15) + (view === 4 ? tr("返回整机视角") : tr("头部相机")),
      "outline",
      view === 4 ? 0 : 4,
    ) +
    (jog
      ? btn("endJog", tr("退出试动并复位"), "outline danger") +
        '<div id="sliders"></div>'
      : teleopButton() +
        btn("jog", tr("整机试动 · 底盘与关节"), "outline") +
        '<p class="minor">' +
        tr("试动会重置本轮") +
        "</p>" +
        "<h3>" +
        tr("执行资源") +
        "</h3>" +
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
      label.textContent = tr(c.label);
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
let teleop = null;
const episodeStore = episodeLibrary();
const demos = {
  mode: "physics",
  last: null,
  id: null,
  catalog: [],
  status: "",
  camera: false,
  hz: 100,
  label: "",
  speed: 1,
};
let episodeList;
let episodeSelection = 0;
function updateEpisodes() {
  teleop?.ui.refresh();
}
function loadEpisodeList() {
  return (episodeList ??= episodeStore
    .list()
    .then((rows) => {
      demos.catalog = rows.reverse().sort((a, b) => b.time - a.time);
      demos.status = "";
    })
    .catch(() => {
      episodeList = null;
      demos.status = "无法打开本地示范库";
    })
    .finally(updateEpisodes));
}
function selectEpisode(row, episode) {
  demos.id = row?.id ?? null;
  demos.last = episode;
  demos.label = row?.label ?? "";
  if (episode && !episode.steps[0].obs.body_qpos) demos.mode = "physics";
  updateEpisodes();
}
async function storeEpisodes(episodes, select = false) {
  const version = episodeSelection;
  await loadEpisodeList();
  try {
    const rows = await episodeStore.add(episodes);
    demos.catalog = [...rows.reverse(), ...demos.catalog];
    demos.status = "示范已保存到本机";
    if (select && version === episodeSelection) {
      // The label may have been edited while IndexedDB committed the episode.
      const row = rows[0];
      row.label = demos.label;
      demos.id = row.id;
      if (row.label) await episodeStore.label(row);
    }
  } catch {
    demos.status = "示范保存失败，请先导出 JSON";
  }
  updateEpisodes();
}
function finishRecording(status = "interrupted") {
  if (!teleop) return;
  const episode = teleop.driver.recording.stop(status);
  if (!episode?.steps.length || teleop.savedEpisode === episode) return;
  teleop.savedEpisode = episode;
  episodeSelection++;
  selectEpisode(null, episode);
  void storeEpisodes([episode], true);
}
function teleopButton() {
  return whole() && !teleop && !jog && !playing && !loop
    ? btn(
        "teleop",
        ic("gamepad", 18) + tr("双臂遥操") + ic("right", 15),
        "outline teleopStart",
      )
    : "";
}
function teleopChrome() {
  const { paused, fault, ui } = teleop;
  $("play").disabled = !!fault;
  $("play").innerHTML =
    ic(paused ? "play" : "pause", 15) + tr(paused ? "继续" : "暂停");
  $("play").title = tr("暂停或继续遥操（空格）");
  $("terminate").hidden = false;
  $("terminate").textContent = tr("退出遥操");
  $("terminate").title = tr("退出遥操并返回工作台（Esc）");
  document.querySelector("header [data-action=reset]").title = tr("遥操复位");
  ui.refresh();
}
function pauseTeleop(paused) {
  if (!teleop || teleop.fault) return;
  teleop.paused = paused;
  teleop.ui.clear();
  solverClock.restart();
  teleopChrome();
}
function startTeleop(replay = null) {
  finishRecording();
  if (!whole() || loop || jog || playing) return;
  if (!episodeList) void loadEpisodeList();
  const previous = teleop?.previous || {
    view,
    large: document.body.classList.contains("large"),
  };
  const layout = replay
    ? structuredClone(replay.meta.layout)
    : objects.map((o) => ({
        ...o,
        x: o.x0 ?? o.x,
        z: o.z0 ?? o.z,
        y: 0,
        rotation: null,
      }));
  const driver =
    replay && demos.mode === "state"
      ? recordedPlayback(replay, layout)
      : createTeleop(
          mj,
          controller.standard,
          layout,
          replay?.meta.friction ?? friction,
          replay,
        );
  teleop?.ui.dispose();
  teleop?.driver.dispose();
  const state = {
    driver,
    layout,
    previous,
    paused: false,
    fault: "",
    visible: new Set(),
  };
  teleop = state;
  w.rebuild(layout);
  state.ui = mountTeleop($("teleop"), driver, {
    objects: layout.filter((o) => o.kind !== "tray"),
    paused: () => state.paused,
    fault: () => state.fault,
    pause: () => pauseTeleop(true),
    demos,
    record() {
      if (driver.recording.active) finishRecording("complete");
      else {
        driver.recording.start(
          demos.camera
            ? (reading) => {
                w.wholePose(reading.whole.body);
                w.sync(layout, null, state.visible);
                return w.capture(false);
              }
            : null,
        );
      }
    },
    replay: () => startTeleop(driver.replaying ? null : demos.last),
    save: () => download("episode", prepareEpisode(demos.last, demos.label)),
    async choose(id) {
      const version = ++episodeSelection;
      try {
        const row = demos.catalog.find((row) => row.id === id);
        const episode = await episodeStore.load(id);
        if (!row || !episode) throw Error();
        if (
          version === episodeSelection &&
          teleop === state &&
          !driver.recording.active
        )
          selectEpisode(row, episode);
      } catch {
        demos.status = "无法读取示范";
        updateEpisodes();
      }
    },
    async label() {
      const row = demos.catalog.find((row) => row.id === demos.id);
      if (!row) return;
      row.label = demos.label;
      try {
        await episodeStore.label(row);
      } catch {
        demos.status = "示范标签保存失败";
      }
      updateEpisodes();
    },
    async import(file) {
      try {
        if (file.size > 256 * 1024 * 1024) throw Error();
        await storeEpisodes(readEpisodes(JSON.parse(await file.text())));
      } catch {
        demos.status = "示范文件格式无效";
        updateEpisodes();
      }
    },
    async batch(ids) {
      try {
        const episodes = [];
        for (const id of ids) {
          const row = demos.catalog.find((row) => row.id === id);
          const episode = await episodeStore.load(id);
          if (!row || !episode) throw Error();
          episodes.push(prepareEpisode(episode, row.label));
        }
        await download("episode-library", episodeArchive(episodes));
      } catch {
        demos.status = "无法读取示范";
        updateEpisodes();
      }
    },
  });
  document.body.classList.add("remote");
  for (const id of ["rail", "left", "right", "console"]) $(id).inert = true;
  expandView(true);
  w.move(false);
  w.trace([], false);
  view = 0;
  w.controlView();
  states();
  teleopChrome();
  solverClock.restart();
  stepTeleop(0);
}
function prepareEpisode(episode, label) {
  return episode.meta.rate_hz === 100
    ? exportEpisode(episode, demos.hz, label)
    : { ...episode, meta: { ...episode.meta, instruction: label } };
}
function exitTeleop() {
  finishRecording();
  const { previous, driver, ui } = teleop;
  ui.dispose();
  driver.dispose();
  teleop = null;
  w.rebuild(objects);
  document.body.classList.remove("remote");
  for (const id of ["rail", "left", "right", "console"]) $(id).inert = false;
  $("play").disabled = false;
  renderShell();
  expandView(previous.large);
  view = previous.view;
  w.fit(view);
  w.move(tool === "move");
  w.wholePose(reading?.whole?.body || parkedPose());
  sync();
  trace();
  states();
  chrome();
  solverClock.restart();
}
function stepTeleop(seconds) {
  const state = teleop;
  if (state.paused) return;
  try {
    const { driver } = state;
    const result = driver.advance(
      Math.min(0.05, seconds) * (driver.replaying ? demos.speed : 1),
    );
    if (driver.recording.episode && !driver.recording.active) finishRecording();
    if (driver.finished) pauseTeleop(true);
    w.wholePose(result.whole.body);
    w.sync(state.layout, null, state.visible);
    state.fault = result.fault;
  } catch (e) {
    state.fault = e.message;
  }
  if (state.fault) {
    finishRecording();
    state.paused = true;
    state.ui.clear();
    teleopChrome();
  } else state.ui.refresh();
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
  $("status").textContent = tr("整机试动");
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
  if (session?.returning) return tr("回位");
  if (session?.rejection && loop) return tr("等待重规划");
  if (session?.swap) return tr("离线搬运");
  if (connection.mode === "local") return tr("离线抓放");
  if (loop?.paused) return tr("已暂停");
  return playing
    ? (tr(labels[loop?.history.at(-1)?.action]) ?? tr("执行中"))
    : tr("待命");
}
function panel() {
  $("rightTabs").innerHTML = [
    tr("任务执行"),
    tr("属性"),
    ...(whole() ? [tr("整机")] : []),
  ]
    .map(
      (s, i) =>
        '<button role="tab" aria-selected="' +
        (right === i) +
        '" class="tab ' +
        (right === i ? "chosen" : "") +
        '" data-action="panel" data-v="' +
        i +
        '">' +
        s +
        "</button>",
    )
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
      esc(
        o
          ? objectName(o)
          : choice === "table"
            ? tr("实验台")
            : r().code + " · " + robotName(),
      ) +
      "</h3>" +
      (o
        ? ["x", "z"]
            .map((a, i) => {
              const mm = Math.round(o[a] * (i ? -300 : 300));
              const min = i ? -360 : -585;
              const max = i ? 360 : 585;
              return (
                '<label class="between axisRow"><span>' +
                (i ? "Y" : "X") +
                " " +
                tr("轴") +
                '</span><span class="axisInput"><input type="number" data-axis-num="' +
                a +
                '" min="' +
                min +
                '" max="' +
                max +
                '" step="1" value="' +
                mm +
                '" aria-label="' +
                (i ? "Y" : "X") +
                ' mm"><b id="v' +
                a +
                '">' +
                mm +
                ' mm</b></span></label><input type="range" data-axis="' +
                a +
                '" min="' +
                min +
                '" max="' +
                max +
                '" value="' +
                mm +
                '">'
              );
            })
            .join("") +
          "<label>" +
          tr("尺寸（长 × 宽 × 高）") +
          "</label>" +
          [o.w, o.d, o.h].map((x) => Math.round(x * 300)).join(" × ") +
          " mm" +
          (o.kind !== "tray"
            ? (o.kind === "box"
                ? '<label for="objYaw">' +
                  tr("物体偏航角") +
                  ' (°)</label><input type="number" id="objYaw" data-prop="yaw" min="-180" max="180" value="' +
                  (o.yaw_deg ?? 0) +
                  '">'
                : "") +
              '<label for="objMass">' +
              tr("质量（克）") +
              '</label><input type="number" id="objMass" data-prop="mass" min="20" max="1000" step="10" value="' +
              Math.round((o.mass ?? 0.12) * 1000) +
              '"><label>' +
              tr("颜色") +
              '</label><div class="swatches">' +
              Object.keys(names)
                .map(
                  (col) =>
                    '<button type="button" class="swatchBtn swatch-' +
                    col +
                    (o.color === col ? " active" : "") +
                    '" data-action="objColor" data-v="' +
                    col +
                    '" title="' +
                    tr(names[col]) +
                    '" aria-label="' +
                    tr(names[col]) +
                    '" aria-pressed="' +
                    (o.color === col) +
                    '"></button>',
                )
                .join("") +
              "</div>"
            : "") +
          (connection.mode === "local"
            ? sizeAdvice(o) +
              btn(
                "assign",
                ic("target", 16) +
                  (o.kind === "tray" ? tr("设为放置托盘") : tr("设为抓取目标")),
                "outline",
              )
            : "") +
          btn("delete", ic("trash", 16) + tr("删除物体"), "outline danger")
        : choice === "table"
          ? "<p>" +
            tr("尺寸 1290 × 834 mm") +
            "</p>" +
            btn("scenes", tr("切换场景"), "outline")
          : (whole()
              ? "<p>" +
                tr("四轮移动底盘 · 双臂双夹爪") +
                "</p>" +
                btn("panel", tr("查看整机状态"), "outline", 2)
              : "<p>" + tr("固定基座 · 平行夹爪") + "</p>") +
            btn("robot", ic("swap") + tr("切换构型"), "outline") +
            btn("objects", tr("场景物体"), "outline")) +
      "</div>";
    return;
  }
  const state = loop
    ? loop.paused
      ? tr("已暂停")
      : playing
        ? tr("闭环执行")
        : tr("决策中")
    : stopped
      ? tr("已终止")
      : error
        ? tr("异常")
        : complete()
          ? tr("已完成")
          : playing
            ? tr("执行中")
            : t
              ? tr("已暂停")
              : tr("待执行");
  const current = step();
  const phaseLabel =
    loop?.paused || (t && !playing && !loop && !error)
      ? tr("已暂停")
      : loop && !playing
        ? loop.dragging
          ? tr("调整中")
          : loop.notice
            ? tr("待重试")
            : tr("决策中")
        : stopped
          ? tr("已终止")
          : error
            ? tr("已中止")
            : playing
              ? tr("执行中")
              : tr("待开始");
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
      ? tr("交换位置")
      : connection.mode !== "local"
        ? tr("自主任务")
        : tr("抓放任务")) +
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
        " · " +
        tr("第 {0} 轮 · 尝试 {1}", loop.round, loop.attempt) +
        (loop.notice ? "<br>" + esc(message(loop.notice)) : "") +
        "</div>"
      : error
        ? '<div class="loop-info issue">' +
          esc(message(error)) +
          "</div>" +
          (connection.mode === "local" ? sizeAdvice(target()) : "")
        : session?.task?.answer
          ? '<div class="loop-info">' +
            esc(session.task.answer) +
            "<br>" +
            (session.task.results ? tr("位置验收通过") : tr("模型确认完成")) +
            "</div>"
          : connection.mode === "local"
            ? sizeAdvice(target())
            : "") +
    (loop
      ? ""
      : btn(
          "language",
          ic("brain", 17) + tr("输入指令") + ic("right", 15),
          "command",
        )) +
    teleopButton() +
    '</div><div class="pad progress"><div class="between"><h3>' +
    tr("执行进度") +
    "</h3>" +
    '<span class="minor path-total" title="' +
    tr("累计路径时长，不含规划等待") +
    '">' +
    tr("共 {0} s", total.toFixed(2)) +
    '</span><span class="minor">' +
    (pathsOnly
      ? tr("{0} 段路径", pathSteps.length) +
        '</span></div><div id="pathHistory" class="steps" role="region" aria-label="' +
        tr("规划历史") +
        '" tabindex="0">' +
        (pathSteps.length
          ? pathSteps
              .map(
                (v, i, list) =>
                  '<div class="step ' +
                  (i === list.length - 1 && playing ? "now" : "done") +
                  '"><em>' +
                  (i + 1) +
                  "</em>" +
                  esc(message(v.name)) +
                  "</div>",
              )
              .join("")
          : '<p class="minor">' +
            (complete()
              ? tr("本次无需移动末端")
              : loop
                ? tr("等待模型规划路径")
                : tr("暂无路径")) +
            "</p>")
      : (current === 6 && error
          ? tr("未通过验收")
          : tr("{0} / 6 已完成", current)) +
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
              tr(name) +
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
    btn("disturb", ic("disturb", 16) + tr("扰动目标 · 5 cm"), "outline") +
    '</div><div class="pad" id="systems"><div class="between"><h3>' +
    tr("系统状态") +
    "</h3>" +
    (loop ? "" : btn("plannerSettings", ic("sliders", 16) + tr("配置服务"))) +
    "</div>" +
    sys(
      2,
      tr("任务规划"),
      esc(
        issued?.model ||
          tr(modes[issued?.planner]) ||
          connection.model ||
          tr(modes[connection.mode]),
      ),
    ) +
    sys(1, tr("动作执行"), actionStatus()) +
    sys(
      0,
      whole()
        ? tr("整机伺服")
        : activeRobot()
          ? tr("关节位置伺服")
          : tr("运动控制"),
      whole()
        ? tr(armName()) + " · " + tr("{0} 轴", executor[arm].names.length)
        : executor.length > 1
          ? (arm ? tr("右臂") : tr("左臂")) + " · IK"
          : robotName(),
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
  if (teleop) return teleopChrome();
  $("play").innerHTML =
    ic(playing ? "pause" : "play", 15) +
    (playing
      ? tr("暂停")
      : complete()
        ? tr("重播")
        : t && !error
          ? tr("继续")
          : tr("运行"));
  if (shouldPlan()) $("play").innerHTML = ic("play", 15) + tr("闭环运行");
  $("speed").value = String(speed);
  $("play").title = loop
    ? tr("暂停或继续闭环（空格）")
    : shouldPlan()
      ? perceptionLabel() + " · " + tr("开始多轮闭环（空格）")
      : tr("运行或暂停当前任务（空格）");
  $("status").textContent = error
    ? tr("任务中止")
    : playing
      ? tr("仿真运行中")
      : complete()
        ? tr("任务完成")
        : t
          ? tr("仿真暂停")
          : tr("仿真就绪");
  $("terminate").textContent = tr("终止");
  $("terminate").hidden = !loop;
  document.querySelector("[data-action=step]").hidden =
    connection.mode !== "local" || !!loop || !!session?.swap;
  if (loop) {
    $("play").innerHTML = loop.paused
      ? ic("play", 15) + tr("继续")
      : ic("pause", 15) + tr("暂停");
    $("status").textContent = loop.paused
      ? tr("闭环已暂停")
      : loop.notice
        ? tr("等待重试")
        : playing
          ? session?.returning
            ? tr("回到初始位姿")
            : session?.scan
              ? tr("转头观察中")
              : tr("闭环执行中")
          : loop.dragging
            ? tr("等待松开目标")
            : tr("第 {0} 轮决策中", loop.round);
  } else if (stopped) $("status").textContent = tr("已终止");
  $("status").className =
    error && !loop
      ? "failure"
      : (loop && !playing) || (!playing && t > 0 && !complete())
        ? "waiting"
        : "";
  updateFooterMode();
  panel();
  if (tab === 2) renderLogs();
}
function updateFooterMode() {
  const el = $("footMode");
  if (!el) return;
  const label =
    connection.mode === "local"
      ? tr("本地运行")
      : tr("云端") + " · " + tr(modes[connection.mode] || connection.mode);
  const textNode = [...el.childNodes].find((n) => n.nodeType === 3);
  if (textNode) {
    if (textNode.data !== label) textNode.data = label;
  } else {
    el.append(document.createTextNode(label));
  }
  el.classList.toggle("remote", connection.mode !== "local");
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
      plan?.otherTrace,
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
  container.textContent = tr("当前布局下双臂都无法按限速完成接近动作。");
  if (!spot) {
    container.textContent += tr("请将目标移近机械臂，或调整托盘位置。");
    return;
  }
  const [x, z] = spot;
  const move = document.createElement("button");
  move.className = "outline";
  move.id = "moveTarget";
  container.append(
    tr(
      "建议将{0} 移至 X {1} mm、Y {2} mm。已验证到托盘 {3} 的路径。",
      objectName(o) + " #" + o.id,
      Math.round(x * 300),
      Math.round(-z * 300),
      "#" + dest.id,
    ),
  );
  const resume = loop;
  move.textContent = resume
    ? tr("移动目标并继续闭环")
    : tr("移动目标并应用任务");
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
      show(tr("抓取路径不可用"), '<div id="pathAdvice"></div>');
      offerPickSpot($("pathAdvice"), target(), tray());
    }
    return e.message;
  }
}
let replan = null;
let meterState = null;
function meter() {
  const el = $("meter");
  const isTask = !!session?.task;
  const modeKey = locale + ":" + (isTask ? "t" : "o");
  if (!meterState || meterState.key !== modeKey) {
    el.innerHTML =
      ic("activity", 15) +
      "<span>" +
      tr("指垫接触") +
      " <b></b></span><i></i><span>" +
      (isTask ? tr("夹爪开度") : tr("高度")) +
      " <b></b></span><i></i><span>μ <b></b></span>";
    const bs = el.querySelectorAll("b");
    meterState = { key: modeKey, c: bs[0], h: bs[1], f: bs[2] };
  }
  const contacts = (isTask ? reading?.fingerContacts : reading?.contacts) || 0;
  const cText = contacts + "/2";
  const hText =
    Math.round(
      isTask
        ? (reading?.width ?? executor[arm].opening / 0.3) * 300
        : (reading?.height || 0) * 1000,
    ) + " mm";
  const fText = friction.toFixed(2);
  if (meterState.c.textContent !== cText) meterState.c.textContent = cText;
  if (meterState.h.textContent !== hText) meterState.h.textContent = hText;
  if (meterState.f.textContent !== fText) meterState.f.textContent = fText;
  el.classList.toggle("holding", contacts === 2);
  el.classList.toggle("slip", friction < 0.1);
}
function update() {
  const o = target(),
    d = tray(),
    s = step();
  let p = home(arm),
    width = 0.46;
  if (t > 0 && !error && sim) {
    reading = sampleMotion({
      sim,
      command: motion,
      until: t,
      objects,
      metrics,
      tcpHeight: session?.task
        ? (sample) => measuredTCP(executor[arm], sample)[2]
        : undefined,
      feedback: (q) => activeRobot().feedback(q),
    });
    if (reading.fault) throw Error(reading.fault);
    p = reading.p;
    width = reading.width;
  }
  meter();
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
        i === arm ? reading?.yaw_deg : 0,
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
    instruction: !!session?.task?.instruction && !session?.swap?.score,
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
  saveRunHistory(history);
}
history = loadRunHistory();
function captureSceneSnapshot() {
  return {
    friction,
    targetId,
    trayId,
    serial,
    objects: objects.map((o) => ({
      id: o.id,
      type: o.type,
      color: o.color,
      mass: o.mass,
      yaw_deg: o.yaw_deg,
      x0: o.x0,
      z0: o.z0,
    })),
  };
}
function pushUndo() {
  if (!loop && !jog && !t) undoStack.push(captureSceneSnapshot());
}
function applySceneSnapshot(snap) {
  if (!snap) return;
  friction = snap.friction;
  targetId = snap.targetId;
  trayId = snap.trayId;
  serial = Math.max(serial, snap.serial || 0);
  objects = snap.objects.map((s) => {
    const o = object(s.type, s.x0, s.z0, s.id);
    if (s.color && Object.hasOwn(names, s.color)) {
      o.color = s.color;
      o.name = names[s.color] + defs[s.type][1];
    }
    if (Number.isFinite(s.mass)) o.mass = s.mass;
    o.yaw_deg = s.yaw_deg;
    o.x0 = s.x0;
    o.z0 = s.z0;
    return o;
  });
  issued = null;
  draft = "";
  w.rebuild(objects);
  choice = null;
  right = 0;
  reset();
}
function hasOverlap(o) {
  return (
    objects.some(
      (j) =>
        j.id !== o.id &&
        Math.abs(o.x - j.x) < (o.w + j.w) / 2 &&
        Math.abs(o.z - j.z) < (o.d + j.d) / 2,
    ) ||
    bases().some((b) => Math.hypot(o.x - b[0], o.z - b[1]) < 0.48 + o.w / 2)
  );
}
let dragSnapshotTaken = false;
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
  renderTiles();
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

  if (!t && dragging && !dragSnapshotTaken) {
    pushUndo();
    dragSnapshotTaken = true;
  }
  x = clamp(x, -2.11 + o.w / 2, 2.11 - o.w / 2);
  z = clamp(z, -1.35 + o.d / 2, 1.35 - o.d / 2);
  o.x = x;
  o.z = z;
  if (!t) {
    o.x0 = x;
    o.z0 = z;
    w.setOverlap(hasOverlap(o));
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
    const xmm = Math.round(o.x * 300);
    const zmm = Math.round(-o.z * 300);
    $("vx").textContent = xmm + " mm";
    $("vz").textContent = zmm + " mm";
    const rx = document.querySelector("[data-axis=x]");
    const rz = document.querySelector("[data-axis=z]");
    if (rx) rx.value = xmm;
    if (rz) rz.value = zmm;
    const nx = document.querySelector("[data-axis-num=x]");
    const nz = document.querySelector("[data-axis-num=z]");
    if (nx && document.activeElement !== nx) nx.value = xmm;
    if (nz && document.activeElement !== nz) nz.value = zmm;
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
    ? tr("恢复机器人外观")
    : tr("显示 URDF 碰撞体");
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
  if (
    camera.options.length !== names.length ||
    camera.options[0]?.text !== names[0]
  )
    camera.replaceChildren(...names.map((name, i) => new Option(name, i)));
  camera.value = String(view);
  for (const direction of ["zoomIn", "zoomOut"])
    document.querySelector("[data-action=" + direction + "]").disabled =
      view === 4;
  $("zoomStrip")?.classList.toggle("headLocked", view === 4);
  $("zoom").title =
    view === 4
      ? tr("头部相机不支持缩放，点击恢复自由视角")
      : tr("恢复自由视角");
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
        '" title="' +
        tr("使用帮助") +
        '" aria-label="' +
        tr("使用帮助") +
        '">' +
        ic("help") +
        "</button>"
      : "") +
    '<button data-action="close" aria-label="' +
    tr("关闭") +
    '">' +
    ic("x") +
    "</button></div></div>" +
    content;
  modal.showModal();
}
async function download(name, content, xml = "") {
  const filename = name + (xml || ".json");
  const data = xml
    ? content
    : JSON.stringify(content, null, name.startsWith("episode") ? 0 : 2);
  if (window.__TAURI__?.core) {
    try {
      const saved = await window.__TAURI__.core.invoke("save_export", {
        name: filename,
        content: data,
      });
      if (saved) note("文件已保存");
    } catch {
      show(
        tr("导出失败"),
        "<p>" +
          tr("保存失败，请检查磁盘空间和目录权限，然后重新导出。") +
          "</p>",
      );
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
const perceptionKey = () =>
  connection.mode === "local" ? "离线演示" : perceptions[connection.perception];
const perceptionLabel = () => tr(perceptionKey());
let visualDraft = "";
let issued = null,
  draft = "",
  pending,
  events = [],
  runID = "";
function plannerSettings() {
  openPlannerSettings({
    connection,
    show,
    modal,
    beginRequest() {
      pending?.abort();
      pending = new AbortController();
      return pending;
    },
    apply(next) {
      connection = next;
      chrome();
    },
    editInstruction: language,
  });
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
  const sequence = !loop.remote && isOfflineSequence(instruction);
  const swap = !loop.remote && !sequence && wantsExchange(instruction);
  if (loop.remote || swap || sequence) {
    session = {
      swap: swap ? {} : null,
      sequence,
      steps: [],
      visual: loop.remote && visual(),
      ...(swap
        ? { rig: controller.rig(true) }
        : {
            task: new Mission(instruction, loop.remote && visual()),
            motion: new MotionExecutor(controller, (options) =>
              createPlant(mj, { ...options, objects, friction }),
            ),
            initial: liveObservation(objects, true),
          }),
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
      perceptionKey() +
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
    solverClock.restart();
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
        perceptionKey() +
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
    log("第 " + loop.round + " 轮 · " + perceptionKey(), "SYS");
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
  solverClock.restart();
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
    task?.answer,
  );
  recordResult(target());
  chrome();
}
function rejectMotion(reason, proposal, detail, system = 1) {
  session.rejection = { reason, proposal, detail, system };
  event("plan_rejected", session.rejection);
  if (session.sequence)
    return endLoop(`离线步骤 ${session.sequenceStep} · ${reason}`);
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
  solverClock.restart();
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
  if (runner.last?.adjusted) {
    event("path_adjusted", { proposal: runner.last });
    log(tr("预检后已调整并复检路径"), "SYS");
  }
  if (plan.timings?.length) {
    event("retimed", { timings: plan.timings });
    log("按关节或夹爪限速延长 " + plan.timings.length + " 段运动时间", "SYS");
  }
  log(runner.group.id + " · " + name, "SYS");
  trace();
  solverClock.restart();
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
  if (session?.sequence) {
    if (!session.program) {
      const steps = offlineSequence(instruction, items);
      issued = {
        instruction,
        planner: "local",
        goal: { skill: "sequence", steps },
      };
      event("goal", { goal: issued.goal });
      session.program = executeSequence(
        steps,
        session.motion,
        () => liveObservation(objects, true),
        (kind, detail) => {
          session.sequenceStep = detail.step;
          targetId = detail.object;
          event(kind, detail);
          if (kind === "offline_step_start")
            log(
              tr("离线步骤 {0}/{1}", detail.step, steps.length) +
                " · #" +
                detail.object,
              "SYS",
            );
        },
      );
    }
    return session.program.next().value;
  }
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
  if (run.remote || session?.sequence) return actOnMotion(result);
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
  solverClock.restart();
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
    connection.mode === "local" ? tr("输入抓放指令") : tr("输入任务指令"),
    '<div class="between planmode"><span>' +
      perceptionLabel() +
      (connection.model ? " · " + esc(connection.model) : "") +
      "</span>" +
      btn("connection", ic("sliders", 15) + tr("配置服务")) +
      "</div>" +
      '<textarea aria-label="' +
      tr("抓放指令") +
      '" id="instruction" rows="2" maxlength="500" placeholder="' +
      tr("把橙色方块放入托盘") +
      '"></textarea>' +
      '<div class="refs">' +
      objects
        .map(
          (o) =>
            '<button data-ref="' +
            o.id +
            '"><i class="swatch swatch-' +
            o.color +
            '"></i>' +
            objectName(o) +
            " #" +
            o.id +
            "</button>",
        )
        .join("") +
      "</div>" +
      (connection.mode === "local"
        ? ""
        : '<p class="minor transfer">' +
          (visual()
            ? tr(
                "向 {0} 发送指令、{1}相机画面和传感器反馈",
                esc(new URL(connection.url).host),
                tr(r().camera.kind === "head" ? "头部" : "工位"),
              )
            : tr(
                "向 {0} 发送指令与仿真真值",
                esc(new URL(connection.url).host),
              )) +
          "</p>") +
      '<div id="preview" role="status"></div><div class="inbar commands">' +
      btn("task", tr("手动选择")) +
      '<button id="ask">' +
      tr("仅预览") +
      '</button><button id="accept" hidden>' +
      tr("仅应用") +
      '</button><button id="execute" hidden>' +
      tr("运行预览") +
      '</button><button id="startLoop" class="primary">' +
      tr("开始闭环") +
      "</button></div>",
    "start",
  );
  const input = $("instruction"),
    notice = $("preview"),
    ask = $("ask"),
    exec = $("execute"),
    apply = $("accept");
  const sentence = (a, b) =>
    a && b
      ? tr(
          "把{0} 放入{1}",
          objectName(a).toLowerCase() + " #" + a.id,
          objectName(b).toLowerCase() + " #" + b.id,
        )
      : "";
  if (connection.mode !== "local") {
    if (visual()) modal.querySelector(".refs")?.remove();
    ask.hidden = true;
    modal.querySelector('[data-action="task"]').hidden = true;
    input.placeholder = tr("例如，观察桌面并描述物体的相对位置");
    input.setAttribute("aria-label", tr("任务指令"));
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
    ask.textContent = tr("仅预览");
  };
  $("startLoop").onclick = () => {
    if (!input.value.trim() || input.value.trim().length > 500) {
      notice.className = "problem";
      notice.textContent = tr("请输入 1～500 字的任务指令");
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
    ask.textContent = tr("正在规划…");
    try {
      const snapshot = objects.map((o) => ({ ...o, x: o.x0, z: o.z0 }));
      const draft = input.value.trim();
      if (isOfflineSequence(draft)) {
        const steps = offlineSequence(draft, observation(snapshot));
        notice.className = "success";
        notice.textContent = tr(
          "识别到 {0} 个离线步骤，点击开始闭环执行。",
          steps.length,
        );
        return;
      }
      const result = await requestGoal(
        connection,
        draft,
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
        objectName(a) +
        " #" +
        a.id +
        " → " +
        objectName(b) +
        " #" +
        b.id +
        "\n" +
        r().code +
        " · " +
        group.id +
        " · " +
        tr("取放路径可达") +
        " · " +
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
          notice.textContent = message(
            e.message.replace(/^CAPABILITY_MISSING · /, ""),
          );
      }
    } finally {
      if (ac === pending) {
        ask.disabled = false;
        if (notice.isConnected) $("startLoop").disabled = false;
        ask.textContent = tr("仅预览");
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
  offline_step_start: 2,
  offline_step_end: 2,
  offline_hold: 0,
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
  "clearLogs",
]);
function switchLanguage(value) {
  if (!setLocale(value)) return;
  $("locale").value = locale;
  renderShell();
  $("message").textContent = message(activeNotice);
  renderNav();
  showTree(!document.body.classList.contains("tree-hidden"));
  expandView(document.body.classList.contains("large"));
  foldConsole($("console").classList.contains("fold"));
  states();
  tree();
  renderTiles();
  renderTabs();
  meterState = null;
  meter();
  chrome();
  teleop?.ui.render();
  if (jog) $("status").textContent = tr("整机试动");
  if (session?.wait) updateVisionWait(performance.now());
  // Retain expanded requests, scroll and the original wire data.
  if (tab === 0) consoleView.relocalizeLogs(logs, logFilter);
  else {
    consoleView.resetCaches();
    renderLogs();
  }
  $("helpPage").replaceChildren();
}
$("locale").onchange = (event) => {
  switchLanguage(event.target.value);
  event.target.blur();
};
$("logFilter").onchange = (event) => {
  logFilter = event.target.value;
  renderLogs();
  event.target.blur();
};
function dispatch(a, v) {
  if (teleop) {
    if (a === "play")
      return teleop.driver.finished
        ? startTeleop(demos.last)
        : pauseTeleop(!teleop.paused);
    if (a === "reset") return startTeleop();
    if (a === "terminate") return exitTeleop();
    if (a === "contextLost") pauseTeleop(true);
    if (
      ![
        "camera",
        "grid",
        "collision",
        "fit",
        "zoomIn",
        "zoomOut",
        "contextLost",
        "contextRestored",
      ].includes(a)
    )
      return;
  }
  if (a === "contextLost") {
    playing = false;
    note("三维视口上下文已丢失，正在尝试恢复");
    chrome();
    return;
  }
  if (a === "contextRestored") {
    w.rebuild(teleop?.layout ?? objects);
    w.buildRobot(type, activeRobot());
    if (teleop) {
      w.collisions(collisionView);
      const result = teleop.driver.advance(0);
      w.wholePose(result.whole.body);
      w.sync(teleop.layout, null, teleop.visible);
    } else {
      sync();
      trace();
    }
    note("三维视口已恢复");
    return;
  }
  if (a === "clearLogs") {
    logs = [];
    consoleView.resetCaches();
    renderLogs();
    note("日志已清空");
    return;
  }
  if (a === "undo" || a === "redo") {
    if (loop || jog || t) {
      note("请先重置，再编辑场景");
      return;
    }
    const snap =
      a === "undo"
        ? undoStack.undo(captureSceneSnapshot())
        : undoStack.redo(captureSceneSnapshot());
    if (!snap) return;
    applySceneSnapshot(snap);
    note(a === "undo" ? "已撤销上一步布局修改" : "已重做布局修改");
    return;
  }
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
    dragSnapshotTaken = false;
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
        $("toggleText").textContent = collisionView
          ? tr("显示外观")
          : tr("显示碰撞体");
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
        tr("智元 G2 · URDF 模型"),
        `<p>AgibotTech / GenieSim · ${s.name}</p>
        <div class="sourceCard"><b>G2.urdf</b><p>${tr("{0} 个连杆 · {1} 个关节 · 总质量 {2} kg", s.links, s.joints, s.mass_kg.toFixed(3))}<br>${tr("{0} 个活动关节中有 {1} 个跟随关节", s.moving, s.mimic)}</p>
        <b>${tr("{0} 个碰撞体", s.collision_count)}</b><p>${tr("{0} 个球体 · {1} 个圆柱 · {2} 个盒体 · {3} 个网格凸包", c.sphere, c.cylinder, c.box, c.mesh)}</p>
        <div class="minor">SHA-256</div><code>${s.sha256}</code></div>
        <p class="minor">${tr("仿真模型 · 自碰撞检查仅覆盖部分连杆")}</p>` +
          btn("saveURDF", ic("download", 16) + tr("下载 G2.urdf"), "outline") +
          btn(
            "saveMJCF",
            ic("download", 16) + tr("下载 MuJoCo 工位 XML"),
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
    case "teleop":
      startTeleop();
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
        solverClock.restart();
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
      if (teleop) w.controlView();
      else w.fit();
      states();
      break;
    case "camera":
      view = n;
      if (teleop && !n) w.controlView();
      else w.fit(n);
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
        tr("切换机器人构型"),
        "<p>" +
          tr("切换会重置进度。G2 使用专用工位。") +
          "</p>" +
          item(
            "scene",
            3,
            "bot",
            tr("智元 G2 · 整机仿真"),
            tr("四轮底盘 · 双臂双夹爪"),
            whole(),
          ) +
          item(
            "urdf",
            "",
            "boxes",
            tr("导入 URDF"),
            tr("关节试动与执行组绑定"),
          ) +
          Object.keys(robots)
            .filter((k) => !isStation(k) && (k !== "custom" || custom))
            .sort((a, b) => (robots[b].count ?? 100) - (robots[a].count ?? 100))
            .map((k) =>
              item(
                "profile",
                k,
                "bot",
                robots[k].code + " · " + tr(robots[k].name),
                tr(robots[k].description),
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
        tr("场景模板"),
        "<p>" +
          tr("切换模板会替换当前布局。") +
          "</p>" +
          presets
            .map((s, i) =>
              item(
                "scene",
                i,
                "layers",
                tr(s),
                [
                  tr("方块、圆柱和托盘"),
                  tr("多物品分拣"),
                  tr("单个目标和托盘"),
                  tr("加载智元 G2、双侧目标与托盘"),
                ][i],
                i === sceneId,
              ),
            )
            .join("") +
          item("objects", "", "box", tr("管理当前物体"), tr("编辑或添加")),
        "scene",
      );
      break;
    case "scene":
      scene(n);
      break;
    case "objects":
      show(
        tr("场景物体"),
        objects
          .map((o) =>
            item(
              "pick",
              o.id,
              art(o.type),
              objectName(o),
              "X " +
                Math.round(o.x * 300) +
                " · Y " +
                Math.round(-o.z * 300) +
                " mm",
            ),
          )
          .join("") + btn("add", ic("plus") + tr("添加物体"), "outline"),
      );
      break;
    case "skills":
      show(
        tr("技能库"),
        (connection.mode === "local"
          ? item("task", "", "path", tr("抓取与放置"), tr("离线演示"), true)
          : item(
              "language",
              "",
              "brain",
              tr("自主任务"),
              tr("观察、规划与反馈"),
              true,
            )) +
          item(
            "help",
            "physics",
            "way",
            tr("抓放技能说明"),
            tr("定位 · 夹持 · 搬运 · 放置"),
          ) +
          item(
            "policyInfo",
            "",
            "brain",
            tr("可选 VLA 策略"),
            tr("适配接口 · 未加载模型"),
          ),
      );
      break;
    case "policyInfo":
      show(
        tr("可选 VLA 策略"),
        "<p>" +
          tr("网关接口预览 · 未接入实际模型") +
          "</p>" +
          Object.values(policyTypes)
            .map(
              (s) =>
                '<div class="item"><div><h4>' +
                s.label +
                '</h4><div class="minor">' +
                tr("{0} 个执行组", s.groups) +
                " · " +
                s.cameras.join(" / ") +
                "</div></div></div>",
            )
            .join("") +
          btn("skills", tr("返回技能库"), "outline"),
      );
      break;
    case "physics":
      show(
        tr("接触物理实验"),
        '<p class="minor">' +
          tr("切换预设会重置本轮") +
          "</p>" +
          item(
            "friction",
            "1",
            "box",
            tr("标准抓取 · μ 1.00"),
            tr("默认指垫"),
            friction === 1,
          ) +
          item(
            "friction",
            "0.02",
            "activity",
            tr("低摩擦 · μ 0.02"),
            tr("易滑落"),
            friction === 0.02,
          ) +
          '<div class="serviceFields"><div><label for="customFriction">' +
          tr("摩擦系数 μ") +
          '</label><input type="number" id="customFriction" min="0.01" max="2" step="0.01" value="' +
          friction +
          '"></div><div><label for="mass">' +
          tr("目标质量（克）") +
          '</label><input type="number" id="mass" min="20" max="1000" step="10" value="' +
          Math.round((target()?.mass ?? 0.12) * 1000) +
          '"></div></div>' +
          btn("friction", tr("应用参数并重置"), "primary massApply", "custom"),
        "physics",
      );
      break;
    case "friction": {
      const mass = Number($("mass").value);
      if (!Number.isFinite(mass) || mass < 20 || mass > 1000) {
        note("质量范围 20～1000 克");
        break;
      }
      const nextFriction =
        v === "custom" ? Number($("customFriction").value) : n;
      if (
        !Number.isFinite(nextFriction) ||
        nextFriction < 0.01 ||
        nextFriction > 2
      ) {
        note("摩擦系数范围 0.01～2.00");
        break;
      }
      pushUndo();
      friction = +nextFriction.toFixed(3);
      if (target()) target().mass = mass / 1000;
      pick(null);
      reset();
      setTab(3);
      note("物理参数已应用");
      break;
    }
    case "objColor": {
      const o = find(choice);
      if (!o || o.kind === "tray" || !Object.hasOwn(names, v) || o.color === v)
        break;
      if (t) {
        note("请先重置，再编辑场景");
        break;
      }
      pushUndo();
      o.color = v;
      o.name = names[v] + defs[o.type][1];
      issued = null;
      draft = "";
      w.rebuild(objects);
      reset();
      pick(o.id);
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
        tr("工作台配置"),
        '<label class="between languageRow">' +
          ic("translate", 20) +
          tr("界面语言") +
          '<select id="settingsLocale">' +
          $("locale").innerHTML +
          "</select></label>" +
          '<label class="between languageRow">' +
          ic(themePreference === "dark" ? "moon" : "sun", 20) +
          tr("外观主题") +
          '<select id="settingsTheme"><option value="light">' +
          tr("浅色") +
          '</option><option value="dark">' +
          tr("深色") +
          '</option><option value="system">' +
          tr("跟随系统") +
          "</option></select></label>" +
          item(
            "connection",
            "",
            "brain",
            tr("规划服务"),
            tr(modes[connection.mode]),
          ) +
          item(
            "robot",
            "",
            "bot",
            esc(r().code + " · " + robotName()),
            tr("切换本体配置"),
          ) +
          (connection.mode === "local"
            ? item(
                "task",
                "",
                "target",
                tr("任务目标"),
                tr("绑定抓取物体与托盘"),
              )
            : "") +
          item(
            "configGrid",
            "",
            "grid",
            tr("地面网格"),
            grid ? tr("已开启") : tr("已关闭"),
            grid,
          ) +
          item(
            "configPath",
            "",
            "path",
            tr("搬运轨迹"),
            path ? tr("已开启") : tr("已关闭"),
            path,
          ) +
          item("save", "", "save", tr("保存项目"), tr("导出本地 JSON")) +
          item("load", "", "folder", tr("打开项目"), tr("本地 JSON")),
        "start",
      );
      $("settingsLocale").value = locale;
      $("settingsLocale").onchange = (event) => {
        switchLanguage(event.target.value);
        dispatch("settings");
        $("settingsLocale").focus();
      };
      $("settingsTheme").value = themePreference;
      $("settingsTheme").onchange = (event) => {
        applyTheme(event.target.value);
        dispatch("settings");
        $("settingsTheme").focus();
      };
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
        tr("实验记录"),
        history.length
          ? '<div class="minor">' +
              tr("显示全部 {0} 条记录", history.length) +
              '</div><div class="historyList">' +
              history
                .map(
                  (h, i) =>
                    '<div class="item"><div><b>#' +
                    (history.length - i) +
                    "　" +
                    esc(tr(h.robot)) +
                    " · " +
                    esc(
                      h.instruction
                        ? h.task
                        : h.task
                            .split(" ⇄ ")
                            .map((name) => tr(name))
                            .join(" ⇄ "),
                    ) +
                    '</b><div class="minor">' +
                    h.at +
                    "　" +
                    tr("扰动 {0} 次", h.corrections) +
                    (h.friction
                      ? " · μ " +
                        h.friction +
                        " · " +
                        tr("峰值") +
                        " " +
                        h.peak +
                        " mm"
                      : "") +
                    '</div></div><span class="pill ' +
                    (h.result === "完成" ? "" : "fail") +
                    '">' +
                    tr(h.result) +
                    "</span></div>",
                )
                .join("") +
              '</div><div class="between historyActions"><button id="clearHistoryBtn" class="outline danger">' +
              tr("清空记录") +
              "</button>" +
              btn("history", tr("导出历史记录"), "outline") +
              "</div>"
          : "<p>" + tr("暂无实验记录") + "</p>",
        "logs",
      );
      if ($("clearHistoryBtn")) {
        const clearBtn = $("clearHistoryBtn");
        clearBtn.onclick = () => {
          clearBtn.textContent = tr("确认清空？");
          clearBtn.onclick = () => {
            history = [];
            clearRunHistory();
            modal.close();
            note("实验记录已清空");
          };
        };
      }
      break;
    case "add":
      show(
        tr("添加物体"),
        defs
          .map((d, i) =>
            item(
              "new",
              i,
              art(i),
              tr(d[1]),
              Math.round(d[3] * 300) +
                " mm" +
                (d[0] !== "tray" && !openingCheck(executor, d[3]).fits
                  ? " · " + tr("超出夹爪开度")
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
      pushUndo();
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
      if (!find(choice)) break;
      pushUndo();
      objects = objects.filter((o) => o.id !== choice);
      if (choice === targetId) targetId = null;
      if (choice === trayId) trayId = null;
      w.rebuild(objects);
      pick(null);
      reset();
      note("物体已删除，可按 Ctrl/Cmd+Z 撤销");
      break;
    case "smaller": {
      const o = find(v);
      if (!o || !smaller.has(o.type)) break;
      const next = object(smaller.get(o.type), o.x0, o.z0, o.id);
      if (!openingCheck(executor, next.w).fits) break;
      pushUndo();
      Object.assign(o, next);
      issued = null;
      draft = "";
      w.rebuild(objects);
      reset();
      note("已换成" + o.name + "，位置和质量不变");
      break;
    }
    case "assign":
      pushUndo();
      issued = null;
      draft = "";
      if (find(choice).kind === "tray") trayId = choice;
      else targetId = choice;
      pick(null);
      reset();
      break;
    case "task": {
      const options = (isTray) =>
        objects
          .filter((o) => (o.kind === "tray") === isTray)
          .map(
            (o) =>
              '<option value="' +
              o.id +
              '" ' +
              (o.id === (isTray ? trayId : targetId) ? "selected" : "") +
              ">" +
              objectName(o) +
              " · " +
              o.id +
              (!isTray && !openingCheck(executor, o.w).fits
                ? " · " + tr("超出夹爪开度")
                : "") +
              "</option>",
          )
          .join("");
      show(
        tr("配置抓放任务"),
        "<label>" +
          tr("抓取物体") +
          '</label><select id="source">' +
          options(false) +
          "</select><label>" +
          tr("放置区域") +
          '</label><select id="destination">' +
          options(true) +
          "</select><p>" +
          tr("应用后重置本轮") +
          "</p>" +
          btn("apply", tr("应用任务"), "primary") +
          btn("add", tr("添加物体"), "outline"),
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
          color: o.color,
          mass: o.mass,
          yaw_deg: o.yaw_deg,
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
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    if (file.size > 68 * 1024 * 1024) throw Error("文件过大");
    const j = JSON.parse(await file.text());
    if (
      typeof j.type !== "string" ||
      !Object.hasOwn(robots, j.type) ||
      ![0, 1, 2, 3].includes(j.sceneId) ||
      !Array.isArray(j.objects) ||
      j.objects.length > 60
    )
      throw Error();
    const ids = new Set();
    const arr = j.objects.map(({ type, x, z, id, mass, color, yaw_deg }) => {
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
      const item = {
        ...object(type, x, z, id),
        mass: Number.isFinite(mass) ? clamp(mass, 0.02, 1) : 0.12,
        x0: x,
        z0: z,
      };
      if (item.kind === "box" && Number.isFinite(yaw_deg))
        item.yaw_deg = clamp(yaw_deg, -180, 180);
      if (color && item.kind !== "tray" && Object.hasOwn(names, color)) {
        item.color = color;
        item.name = names[color] + defs[type][1];
      }
      return item;
    });
    if (
      (j.targetId != null &&
        !arr.some((o) => o.kind !== "tray" && o.id === j.targetId)) ||
      (j.trayId != null &&
        !arr.some((o) => o.kind === "tray" && o.id === j.trayId))
    )
      throw Error();
    if (j.type === "custom") installRobot(await unpackRobot(j.robot));
    undoStack.clear();
    serial = Math.max(0, ...arr.map((o) => Number(o.id.slice(3)) || 0));
    friction =
      Number.isFinite(j.friction) && j.friction >= 0.01 && j.friction <= 2
        ? +j.friction.toFixed(3)
        : 1;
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
  const axis = e.target.dataset.axis || e.target.dataset.axisNum;
  if (axis) {
    const val = Number(e.target.value);
    if (!Number.isFinite(val)) return;
    const o = find(choice);
    relocate(
      o,
      axis === "x" ? val / 300 : o.x,
      axis === "z" ? -val / 300 : o.z,
    );
  }
});
document.addEventListener("change", (e) => {
  if (e.target.dataset.prop === "yaw") {
    const o = find(choice);
    if (!o || o.kind !== "box") return;
    if (t || loop || jog || teleop || !e.target.checkValidity()) {
      e.target.value = o.yaw_deg ?? 0;
      return;
    }
    pushUndo();
    o.yaw_deg = Number(e.target.value);
    reset();
    pick(o.id);
  }
  if (e.target.dataset.prop === "mass") {
    const o = find(choice);
    if (!o || o.kind === "tray") return;
    const g = Number(e.target.value);
    if (!Number.isFinite(g) || g < 20 || g > 1000) {
      note("质量范围 20～1000 克");
      e.target.value = Math.round((o.mass ?? 0.12) * 1000);
      return;
    }
    if (t) {
      note("请先重置，再编辑场景");
      e.target.value = Math.round((o.mass ?? 0.12) * 1000);
      return;
    }
    pushUndo();
    o.mass = g / 1000;
    reset();
    pick(o.id);
    note("物理参数已应用");
  }
});
// Console height drag handle.
{
  const handle = $("consoleResize");
  const panelEl = $("console");
  let startY = 0,
    startH = 0;
  const onMove = (e) => {
    const next = clamp(
      startH + (startY - e.clientY),
      100,
      Math.round(innerHeight * 0.55),
    );
    panelEl.style.height = next + "px";
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    document.body.classList.remove("resizing");
  };
  handle?.addEventListener("pointerdown", (e) => {
    if (panelEl.classList.contains("fold")) return;
    e.preventDefault();
    startY = e.clientY;
    startH = panelEl.getBoundingClientRect().height;
    document.body.classList.add("resizing");
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  });
}
window.addEventListener("beforeunload", (e) => {
  if (loop?.remote) {
    e.preventDefault();
    e.returnValue = tr("正在运行云端任务，确定离开？");
  }
});
document.addEventListener("keydown", (e) => {
  if (teleop) {
    if (e.target.matches("input,select,textarea")) return;
    if (e.key === "Escape" || e.code === "Space") {
      e.preventDefault();
      if (!e.repeat) dispatch(e.key === "Escape" ? "terminate" : "play");
    }
    return;
  }
  if (
    $("helpPage").open ||
    $("inspector").open ||
    modal.open ||
    e.target.matches("input,select,textarea")
  )
    return;
  if (e.target.matches("#tree .row")) {
    if (e.key === "Enter") {
      const id = e.target.dataset.v;
      e.target.click();
      if (!modal.open)
        $("tree")
          .querySelector('[data-v="' + id + '"]')
          ?.focus();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const rows = [...$("tree").querySelectorAll(".row")];
      const idx = rows.indexOf(e.target);
      const next = rows[idx + (e.key === "ArrowDown" ? 1 : -1)];
      next?.focus();
      return;
    }
  }
  const mod = e.metaKey || e.ctrlKey;
  if (mod && !e.altKey) {
    const k = e.key.toLowerCase();
    if (k === "s") {
      e.preventDefault();
      dispatch("save");
      return;
    }
    if (k === "z") {
      e.preventDefault();
      dispatch(e.shiftKey ? "redo" : "undo");
      return;
    }
    if (k === "y") {
      e.preventDefault();
      dispatch("redo");
      return;
    }
  }
  if (loop && e.key === "Escape") {
    e.preventDefault();
    dispatch("terminate");
    return;
  }
  if (e.key === "Escape") {
    if (document.body.classList.contains("large")) expandView(false);
    else if (compact.matches) showTree(false);
    return;
  }
  if (e.code === "Space") {
    e.preventDefault();
    if (!e.repeat) dispatch("play");
    return;
  }
  if (mod || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key === "v") dispatch("select");
  else if (key === "g") dispatch("move");
  else if (key === "f") dispatch("fit");
  else if (key === "r" && !loop) dispatch("reset");
  else if (
    (e.key === "Delete" || e.key === "Backspace") &&
    !loop &&
    !t &&
    find(choice)
  ) {
    e.preventDefault();
    dispatch("delete");
  } else if (/^[1-5]$/.test(key)) {
    const idx = Number(key) - 1;
    if (idx < cameraNames().length) dispatch("camera", idx);
  }
});
const solverClock = new SimulationClock();
function updateVisionWait(now) {
  const wait = session?.wait;
  if (!wait || wait.signal.aborted || !loop || loop.paused) return;
  const seconds = Math.max(0, Math.floor((now - wait.start) / 1000));
  const phase = wait.receivedHeaders ? tr("等待完整回复") : tr("等待服务响应");
  const label =
    tr("第 {0} 轮 · {1}", loop.round, phase) +
    " " +
    seconds +
    "/" +
    plannerTimeoutMs(true) / 1000 +
    " s";
  if ($("status").textContent !== label) $("status").textContent = label;
}
async function simulate(dt, current) {
  if (teleop) return stepTeleop(dt);
  if (jog) return jogStep(dt);
  if (!playing) return;
  const owner = sim,
    segment = plan,
    start = t;
  const valid = () =>
    current() && playing && sim === owner && plan === segment && t === start;
  const until = Math.min(loop?.until ?? demoEnd(), start + dt * speed);
  try {
    const commit = await owner?.prepare(until, motion);
    if (!valid() || (commit && !commit())) return;
    t = until;
    update();
    if (loop && t === loop.until) reachCheckpoint();
  } catch (e) {
    if (!current() || sim !== owner || plan !== segment || !playing) return;
    if (session?.motion) reading = session.motion.reading;
    t = reading?.time ?? 0;
    event("control_fault", { reason: e.message });
    endLoop(e.message);
  }
}
function frame(now) {
  if (session?.wait) updateVisionWait(now);
  w.refresh();
  requestAnimationFrame(frame);
}
try {
  w = world($("canvas"), dispatch);
  w.grid(grid);
  onThemeChange((dark) => w.setTheme(dark));
  applyTheme();
} catch (err) {
  show(
    tr("无法初始化三维视口"),
    "<p>" +
      tr("请使用支持 WebGL 2 的桌面浏览器，开启图形加速后重新打开文件。") +
      "</p>",
  );
  throw err;
}
$("status").textContent = tr("加载物理引擎");
document.querySelectorAll("header,main").forEach((el) => (el.inert = true));
Promise.all([loadPhysics(), restoreConnections().catch(() => profile("local"))])
  .then(([engine, saved]) => {
    connection = saved;
    if (saved.unavailable) note("无法读取已保存的规划密钥，请检查配置");
    mj = engine;
    scene(location.hash === "#bench" ? 0 : 3);
    setTab(0);
    states();
    solverClock.start(simulate);
    requestAnimationFrame(frame);
    document
      .querySelectorAll("header,main")
      .forEach((el) => (el.inert = false));
  })
  .catch((err) => {
    console.error(err);
    $("status").textContent = tr("加载失败");
    show(
      tr("物理引擎初始化失败"),
      tr("请在启用 WebAssembly 和 WebGL 2 的浏览器中重新打开文件。"),
    );
  });
