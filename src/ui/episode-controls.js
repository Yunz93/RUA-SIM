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
      <button class="saveEpisode">JSON ↓</button></div></details>
    <details class="demoLibrary"><summary>${tr("示范库")}</summary>
      <div><p role="status"></p><ul></ul>
      <label class="outline demoImport">${tr("导入示范")}<input type="file" accept=".json,application/json" aria-label="${tr("导入示范")}"></label>
      <button class="demoBatch">${tr("批量导出")}</button></div></details>`;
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
  let shown = demos.last;
  label.value = demos.label;
  label.oninput = () => (demos.label = label.value);
  label.onchange = actions.label;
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
    refresh();
  };
  replay.onclick = actions.replay;
  get(".saveEpisode").onclick = () => {
    actions.save();
    details.open = false;
  };
  const library = get(".demoLibrary"),
    list = get(".demoLibrary ul"),
    notice = get(".demoLibrary p"),
    upload = get(".demoImport input"),
    batch = get(".demoBatch");
  const checked = new Set();
  let rendered = "";
  let exporting = false;
  batch.disabled = true;
  upload.onchange = () => {
    const file = upload.files[0];
    upload.value = "";
    if (file) void actions.import(file);
  };
  batch.onclick = async () => {
    exporting = true;
    batch.disabled = true;
    try {
      await actions.batch([...checked]);
    } finally {
      exporting = false;
      batch.disabled = !checked.size;
    }
  };
  function catalog() {
    const key = JSON.stringify([demos.id, demos.catalog]);
    if (key === rendered) return;
    rendered = key;
    list.replaceChildren(
      ...demos.catalog.map((row) => {
        const li = document.createElement("li");
        const checkbox = document.createElement("input");
        const button = document.createElement("button");
        const title = row.label || new Date(row.time).toLocaleString();
        const status = tr(
          {
            complete: "录制完成",
            interrupted: "已中断",
            limit: "达到录制上限",
          }[row.status],
        );
        button.textContent =
          title + " · " + row.duration.toFixed(2) + " s · " + status;
        button.setAttribute("aria-pressed", String(demos.id === row.id));
        button.onclick = () => actions.choose(row.id);
        checkbox.type = "checkbox";
        checkbox.checked = checked.has(row.id);
        checkbox.setAttribute("aria-label", title);
        checkbox.onchange = () => {
          if (checkbox.checked) checked.add(row.id);
          else checked.delete(row.id);
          batch.disabled = exporting || !checked.size;
        };
        li.append(checkbox, button);
        return li;
      }),
    );
    batch.disabled = exporting || !checked.size;
  }
  function set(el, text) {
    if (el.textContent !== text) el.textContent = text;
  }
  function refresh() {
    const playing = driver.replaying,
      active = rec.active;
    const duration =
      (active ? rec.episode : demos.last)?.steps.at(-1)?.t_s || 0;
    if (shown !== demos.last) {
      shown = demos.last;
      label.value = demos.label;
    }
    hz.disabled = !!demos.last && demos.last.meta.rate_hz !== 100;
    hz.value = hz.disabled ? demos.last.meta.rate_hz : demos.hz;
    mode.querySelector('[value="state"]').disabled =
      !!demos.last && !demos.last.steps[0].obs.body_qpos;
    mode.value = demos.mode;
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
    library.hidden = active || playing;
    if (library.hidden) library.open = false;
    if (library.open) {
      catalog();
      set(
        notice,
        demos.status
          ? tr(demos.status)
          : demos.catalog.length
            ? ""
            : tr("暂无示范"),
      );
    }
  }
  library.ontoggle = () => {
    if (library.open) details.open = false;
    else {
      checked.clear();
      rendered = "";
      batch.disabled = true;
    }
    refresh();
  };
  details.ontoggle = () => {
    if (details.open) library.open = false;
  };
  return refresh;
}
