import { tr } from "./i18n/index.js";

export function episodeControls(bar, driver, actions) {
  const { demos } = actions;
  const rec = driver.recording;
  const root = document.createElement("div");
  root.className = "episodeControls";
  bar.append(root);
  root.innerHTML = `<button class="record"></button>
    <label><input type="checkbox">${tr("头部相机")}</label>
    <time></time><button class="replay"></button>
    <select aria-label="${tr("回放速度")}">${[0.5, 1, 2].map((v) => `<option value="${v}">${v}×</option>`).join("")}</select>
    <select class="replayMode" aria-label="${tr("回放方式")}"><option value="physics">${tr("物理重演")}</option><option value="state">${tr("轨迹回看")}</option></select>
    <details><summary>${tr("导出示范")}</summary>
      <div><input type="text" maxlength="240" placeholder="${tr("任务标签")}" aria-label="${tr("任务标签")}">
      <select aria-label="${tr("采样率")}">${[20, 50, 100].map((v) => `<option value="${v}">${v} Hz</option>`).join("")}</select>
      <button class="saveEpisode">JSON ↓</button></div></details>`;
  const get = (s) => root.querySelector(s);
  const record = get(".record"),
    replay = get(".replay"),
    camera = get("input"),
    time = get("time"),
    speed = get("select"),
    details = get("details"),
    label = get("details input"),
    hz = get("details select");
  const mode = get(".replayMode");
  mode.value = demos.mode;
  mode.onchange = () => {
    demos.mode = mode.value;
    mode.blur();
  };
  camera.checked = demos.camera;
  camera.onchange = () => {
    demos.camera = camera.checked;
    camera.blur();
  };
  label.value = demos.label;
  label.oninput = () => (demos.label = label.value);
  for (const [el, key] of [
    [hz, "hz"],
    [speed, "speed"],
  ]) {
    el.value = demos[key];
    el.onchange = () => {
      demos[key] = Number(el.value);
      el.blur();
    };
  }
  record.onclick = () => {
    actions.record();
    label.value = demos.label;
    refresh();
  };
  replay.onclick = actions.replay;
  get(".saveEpisode").onclick = () => {
    actions.save();
    details.open = false;
  };
  function set(el, text) {
    if (el.textContent !== text) el.textContent = text;
  }
  function refresh() {
    const playing = driver.replaying,
      active = rec.active;
    const duration =
      (active ? rec.episode : demos.last)?.steps.length / 100 || 0;
    record.hidden = playing;
    record.disabled =
      !active && (!driver.ready || actions.paused() || !!actions.fault());
    record.classList.toggle("recording", active);
    set(record, tr(active ? "停止录制" : "录制"));
    camera.parentElement.hidden = playing || active;
    time.hidden = !active && !demos.last;
    const status = demos.last?.meta.status;
    const prefix = playing
      ? driver.progress.toFixed(2) + " / "
      : active
        ? ""
        : status === "interrupted"
          ? tr("已中断") + " "
          : "";
    set(time, prefix + duration.toFixed(2) + " s");
    replay.hidden = active || !demos.last;
    set(replay, tr(playing ? "停止回放" : "回放"));
    speed.hidden = active || !demos.last;
    mode.hidden = active || !demos.last || playing;
    details.hidden = active || !demos.last;
    if (details.hidden) details.open = false;
  }
  return refresh;
}
