import {
  Gamepad2,
  ArrowUp,
  ArrowDown,
  Grab,
  Languages,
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
  Clock3,
  Activity,
  Table2,
  PanelLeft,
  Target,
  Component,
  ArrowRightLeft,
  PackageOpen,
  Sparkles,
  Monitor,
  UnfoldHorizontal,
  Copy,
  Sun,
  Moon,
  Undo2,
  Redo2,
  PlugZap,
  Eraser,
} from "lucide";

export const icons = {
  gamepad: Gamepad2,
  raise: ArrowUp,
  lower: ArrowDown,
  grip: Grab,
  translate: Languages,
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
  copy: Copy,
  sun: Sun,
  moon: Moon,
  undo: Undo2,
  redo: Redo2,
  plug: PlugZap,
  clear: Eraser,
};

export function ic(k, n = 18, c = "currentColor") {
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

export const esc = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export const btn = (a, content, cls = "", v = "") =>
  '<button class="' +
  cls +
  '" data-action="' +
  a +
  '" data-v="' +
  v +
  '">' +
  content +
  "</button>";

export function art(type, defs, hex) {
  const [kind, , c] = defs[type],
    col = hex(c),
    s = [3, 10].includes(type) ? 0.7 : [5, 11].includes(type) ? 0.43 : 1;
  const shape =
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
