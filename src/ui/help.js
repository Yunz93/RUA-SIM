import { tr, locale } from "./i18n/index.js";
import english from "./i18n/help.js";
import { maxRounds } from "../planning/loop.js";
import { plannerTimeoutMs } from "../planning/planner.js";
import { g2Source } from "../simulation/g2.js";

const chinese = {
  start: [
    "运行任务",
    "play",
    `
    <h4>自主任务</h4>
    <p>连接模型后点「输入指令」。例如“只观察，描述桌面上的物体”或“把橙色方块沿世界 X 轴负方向平移 6 厘米，保持其他物体不动”。模型根据每轮观测选择动作。G2 可以转头、停靠和调整躯干姿态，收臂后可以换臂。</p>
    <h4>离线抓放</h4>
    <p>点「输入指令」，输入“把橙色小方块放到灰色托盘里”，按回车开始。离线模式也可以依次点选物体和托盘来组合指令。同名物体用 #ID 区分。</p>
    <p>用「然后」连接最多四步，例如“把橙色方块放进托盘，然后把蓝色方块放进托盘”。也可以输入“把蓝色方块抬高 8 厘米，悬停两秒后放回原位”。</p>
    <h4>离线交换两个物品</h4>
    <p>在 G2 整机工位留出空托盘，输入“交换两个物品的位置”。A、B 表示两个原位，P、Q 是托盘上的临时落点。每次搬运后，机械臂收回，再选择下一步。回位时会检查两个物品是否都已在对方原位稳定停留。</p>
    <h4>预览和执行</h4>
    <p>离线抓放可用「仅预览」检查目标与路径。手动指定目标使用场景位置和本地几何规划。视觉模式由模型观察相机画面、寻找目标并分段规划。</p>
    <h4>常用按键</h4>
    <dl><dt>提交指令</dt><dd><kbd>Enter</kbd></dd>
    <dt>指令换行</dt><dd><kbd>Shift</kbd> + <kbd>Enter</kbd></dd>
    <dt>暂停或继续</dt><dd><kbd>空格</kbd></dd>
    <dt>关闭弹窗，或在工作台终止闭环</dt><dd><kbd>Esc</kbd></dd></dl>`,
  ],
  service: [
    "规划服务",
    "brain",
    `
    <h4>连接模型</h4>
    <p>选择 DeepSeek、Anthropic Messages 或 Gemini generateContent 后，填写模型 ID 和密钥。已有 DeepSeek 直连配置可以继续使用「OpenAI 兼容」。每种接入方式单独保存，切换后请核对实际 POST 地址。</p>
    <p>OpenAI 兼容服务支持基础地址或完整 Chat Completions 地址。HTTP JSON 使用完整请求地址，服务须按 v4 请求中的 instructions 返回一个 JSON 动作对象。直连需要服务允许跨域。</p>
    <h4>感知模式</h4>
    <p><b>纯视觉自主</b> 使用相机 RGB 画面、标定和机器人反馈。<b>RGB-D</b> 还使用深度采样和图像区域提示。两者都需要支持图片输入的模型，不发送场景真值。</p>
    <p><b>仿真真值</b> 提供物体身份、坐标、尺寸和物理参数，适合对照测试。离线规则在本机运行，不调用模型。</p>
    <h4>DeepSeek Flash 官方直连</h4>
    <p>默认首轮快速响应，后续规划使用低强度思考。也可以选择全程低强度思考，或用快速响应关闭额外思考。</p>
    <h4>配置和费用</h4>
    <p>配置保存在本机。勾选记住密钥后，桌面端使用系统凭据库，浏览器仅建议在个人设备上保存。密钥不写入项目和日志。外部服务按轮接收观测和反馈，每次任务最多 ${maxRounds} 轮，可能产生费用。</p>`,
  ],
  scene: [
    "场景与视角",
    "layers",
    `
    <h4>调整视角</h4>
    <p>拖动空白处旋转视角，滚轮缩放。在视角菜单切换到头部相机可查看机器人看到的画面。工作台的自由视角不会改变模型收到的相机画面。</p>
    <h4>摆放物体</h4>
    <p>从资产库添加物体，切换到移动工具后拖动。也可以选中物体，在「属性」调整 X、Y 坐标。桌面中心为原点，单位为毫米。</p>
    <h4>保存布局</h4>
    <p>切换场景模板会重建桌面。先用「保存项目」导出 JSON，以后通过「打开项目」恢复布局。小屏幕可从「配置」找到这两个操作。</p>`,
  ],
  robot: [
    "机器人与 URDF",
    "bot",
    `
    <h4>G2 双臂遥操</h4><p>点击「双臂遥操」，停靠后可同时拖动两个方向盘。左臂用 WASD 移动、E/Q 升降、F 抓放。右臂用 IJKL 移动、O/U 升降、H 抓放。方向以机器人自身为准。</p>
    <p>底部箭头指向最近物体，Z 为负时下降。按住 Shift 微调，对准物体中心后合爪，看到双指接触再抬起。空格暂停，Esc 返回工作台。遥操使用初始布局副本。Z/C 和 N/M 分别转动左右手腕。</p>
    <h4>示范录制与回放</h4>
    <p>停靠后点「录制」，最多记录 60 秒仿真时间。提前勾选「头部相机」会每秒保存 10 帧。停止后可选「物理重演」重新模拟输入，或选「轨迹回看」查看实测位姿。复位会中断录制。</p>
    <p>录完的示范自动保存到本机。打开「示范库」可选择历史记录回放，或勾选多段导出归档。可导入单段和归档 JSON。「导出示范」可编辑任务标签，选择 20、50 或 100 Hz 下载当前示范。</p>
    <h4>整机试动</h4>
    <p>在「整机」试动底盘、躯干、头部和双臂。拖动滑块发送伺服目标，进入试动会重置本轮，退出时复位。G2 双臂共用躯干和四轮底盘，头部相机随关节转动。</p>
    <h4>导入机器人</h4>
    <p>在「机器人」选择「导入 URDF」，同时选中外部 STL 或 OBJ。试动关节后点「配置执行组」，选择末端和夹爪。试动值用作逆解初值，未配双指可用虚拟指垫。沿末端 X 轴开合的平移双指可使用 mimic 联动，末端选在双指之前。</p>
    <h4>G2 模型与导出</h4>
    <p>模型来自 AgibotTech / GenieSim，外观使用 ${g2Source.visual_meshes} 个精简 DAE。原始网格随源码提供。工位 XML 含初始布局和碰撞网格，用 start 关键帧复位，不含任务控制器。</p>
    <p>仿真使用 URDF 碰撞体并修正部分惯量，轮胎和伺服参数为仿真设置。夹爪按 mimic 比率驱动，未求解 ${g2Source.loops} 个闭链约束，自碰撞检查仅覆盖部分连杆。仿真结果不能直接用于硬件。</p>`,
  ],
  physics: [
    "技能与物理",
    "activity",
    `
    <h4>闭环执行的三层分工</h4>
    <p><b>S2 任务规划</b> 模型根据观测决定下一步、是否重试和何时完成。</p>
    <p><b>S1 动作执行</b> 根据机器人能力计算路径、安排停靠和换臂。仅当模型允许降速时才延长超速段的时长，无法执行的路径交回模型调整。</p>
    <p><b>S0 伺服控制</b> 每 2 毫秒推进一次仿真，返回关节和接触反馈。整机发生控制故障时停止执行。</p>
    <h4>夹持与搬运</h4>
    <p>双指由位置伺服驱动，通过摩擦夹住物体。降低指垫摩擦系数或增大质量，可观察滑落。高度表示物体中心相对初始位置的变化。重力为 9.81 m/s²，仿真步长为 2 ms。</p>
    <h4>完成与验收</h4>
    <p>正常结束时机器人会松爪回位。「模型确认完成」表示模型给出了结果。模型指定位置和容差时，仿真器还会在回位后独立核对落点。离线抓放要求物体在托盘内稳定至少 1 秒。</p>`,
  ],
  logs: [
    "日志与排查",
    "monitor",
    `
    <h4>查看模型往返消息</h4>
    <p>在「运行日志」中展开「发送」和「接收」查看每轮请求与回复。点导出按钮保存实验记录。「实验」保留本机最近的任务结果。</p>
    <h4>等待模型回复</h4>
    <p>取帧耗时单独记录。收到响应头后仍需等正文完整返回。视觉请求每轮最多等待 ${plannerTimeoutMs(true) / 1000} 秒，超时暂停后点「继续」重新观察。</p>
    <h4>路径与接触异常</h4>
    <p>路径不可达或超速时，闭环会把原因发回模型重新规划。若模型请求调整，可移动目标后点「继续」。接触前可用「扰动目标」观察纠偏。抓取滑落时检查双指接触、摩擦系数和目标质量。</p>`,
  ],
};

// A second native dialog keeps the underlying form, its draft and its focus.
export function openHelp(topic, icon) {
  const topics = {
    ...(locale === "en" ? english : chinese),
    about: [tr("关于与许可"), "info", ""],
  };
  const page = document.getElementById("helpPage");
  if (!page.children.length) {
    page.innerHTML = `<div class="between"><h3 id="helpTitle">${tr("使用帮助")}</h3>
      <button aria-label="${tr("关闭帮助")}" autofocus>${icon("x")}</button></div>
      <div class="helpLayout">
        <div class="helpTopics" role="navigation" aria-label="${tr("帮助主题")}">
          ${Object.entries(topics)
            .map(
              ([id, [label, glyph]]) =>
                `<button data-topic="${id}">${icon(glyph, 16)}${label}</button>`,
            )
            .join("")}
        </div>
        <article tabindex="0" aria-labelledby="topicTitle"></article>
      </div>`;
    page.querySelector("button").onclick = () => page.close();
    for (const link of page.querySelectorAll("[data-topic]"))
      link.onclick = () => select(link.dataset.topic);
  }
  function select(id) {
    for (const link of page.querySelectorAll("[data-topic]"))
      link.setAttribute("aria-current", String(link.dataset.topic === id));
    const article = page.querySelector("article");
    const [label, , content] = topics[id];
    article.innerHTML = `<h3 id="topicTitle">${label}</h3>${content}`;
    if (id === "about") showLicenses(article);
    article.scrollTop = 0;
  }
  select(Object.hasOwn(topics, topic) ? topic : "start");
  page.showModal();
}

function showLicenses(article) {
  const { version, sections } = JSON.parse(
    document.getElementById("licenses").textContent,
  );
  const intro = document.createElement("p");
  intro.textContent = `RUA SIM ${version} · Apache-2.0`;
  article.append(intro);
  for (const [label, text] of Object.entries(sections)) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = label;
    details.append(summary);
    // Only lay out the long upstream texts when requested.
    details.ontoggle = () => {
      if (!details.open || details.querySelector("pre")) return;
      const pre = document.createElement("pre");
      pre.textContent = text;
      details.append(pre);
    };
    article.append(details);
  }
}
