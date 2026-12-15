import { episodeControls } from "./episode-controls.js";
import { ic } from "./icons.js";
import { tr, message } from "./i18n/index.js";

const keys = ["WASDEQFZC", "IJKLOUHNM"];

// Pointer capture belongs to each control, never to the entire panel. Keys
// and contacts are tracked separately so lifting one finger leaves others live.
export function mountTeleop(root, controller, actions) {
  const life = new AbortController();
  const listen = (el, type, fn) =>
    el.addEventListener(type, fn, { signal: life.signal });
  const pressed = new Set();
  const pointers = new Map();
  let fine = false;
  const enabled = () =>
    !controller.replaying &&
    controller.ready &&
    !actions.paused() &&
    !actions.fault();
  const panels = [];
  function clear() {
    pointers.clear();
    pressed.clear();
    updateInput();
  }
  function panel(i) {
    const [front, left, back, right, up, down, grip] = keys[i];
    const title = tr(i ? "右臂" : "左臂");
    const el = document.createElement("section");
    el.className = "handPad";
    el.dataset.hand = i ? "right" : "left";
    el.setAttribute("aria-label", title);
    const lift = (key, label, icon) =>
      `<button type="button" data-lift="${key}">${ic(icon, 16)}${label}<kbd>${key}</kbd></button>`;
    el.innerHTML = `<div class="handTitle"><strong>${title}</strong><span></span></div>
      <div class="handTools">
        <div class="stick" role="group" aria-label="${title} · ${tr("水平移动")}">
          <b>${front}</b><b>${left}</b><b>${back}</b><b>${right}</b><i>${ic("move", 22)}</i>
        </div>
        <div class="handButtons">
          ${lift(up, tr("上升"), "raise")}${lift(down, tr("下降"), "lower")}
          <button type="button" class="grip">${ic("grip", 16)}<span></span><kbd>${grip}</kbd></button>
        </div>
      </div>
      <div class="handReadout"><span></span><small>${keys[i][7]} ↶ ↷ ${keys[i][8]}</small><span></span></div>
      <div class="handAim" title="${tr("距最近物体中心的左右、前后和高度差")}"><span></span><span></span><span></span><span></span><small>mm</small></div>`;
    root.append(el);
    const stick = el.querySelector(".stick");
    const toggle = el.querySelector(".grip");
    // A two-finger tap does not reliably generate two click events.
    function gripNow() {
      if (enabled()) controller.grip(i);
      refresh();
    }
    listen(toggle, "pointerdown", (e) => {
      if (
        e.button !== 0 ||
        !enabled() ||
        [...pointers.values()].some((p) => p.target === toggle)
      )
        return;
      toggle.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { target: toggle });
    });
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
      listen(toggle, event, (e) => {
        if (pointers.get(e.pointerId)?.target !== toggle) return;
        pointers.delete(e.pointerId);
        if (
          event === "pointerup" &&
          toggle.contains(document.elementFromPoint(e.clientX, e.clientY))
        )
          gripNow();
      });
    }
    listen(toggle, "click", (e) => {
      if (!e.detail) gripNow();
    });
    for (const target of el.querySelectorAll(".stick, [data-lift]")) {
      const track = (event) => {
        const p = pointers.get(event.pointerId);
        if (!p || p.target !== target) return;
        if (target === stick) {
          const rect = stick.getBoundingClientRect();
          const dx =
            (event.clientX - rect.left - rect.width / 2) / (rect.width * 0.38);
          const dy =
            (rect.top + rect.height / 2 - event.clientY) / (rect.height * 0.38);
          const length = Math.hypot(dx, dy);
          const scale =
            length < 0.09 ? 0 : Math.min(1, (length - 0.09) / 0.91) / length;
          p.x = dx * scale;
          p.y = dy * scale;
        }
        updateInput();
      };
      listen(target, "pointerdown", (e) => {
        if (
          e.button !== 0 ||
          !enabled() ||
          [...pointers.values()].some((p) => p.target === target)
        )
          return;
        e.preventDefault();
        target.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, { target, i, key: target.dataset.lift });
        track(e);
      });
      listen(target, "pointermove", track);
      for (const event of [
        "lostpointercapture",
        "pointerup",
        "pointercancel",
      ]) {
        listen(target, event, (e) => {
          if (pointers.get(e.pointerId)?.target === target) {
            pointers.delete(e.pointerId);
            updateInput();
          }
        });
      }
      listen(target, "contextmenu", (e) => e.preventDefault());
    }
    return {
      stick,
      toggle,
      lifts: el.querySelectorAll("[data-lift]"),
      status: el.querySelector(".handTitle span"),
      offsets: el.querySelectorAll(".handAim span"),
      readout: el.querySelectorAll(".handReadout span"),
    };
  }
  function updateInput() {
    const precision = fine || pressed.has("Shift");
    for (const [i, p] of panels.entries()) {
      const [front, left, back, right, up, down] = keys[i];
      const held = [...pointers.values()].filter((v) => v.i === i);
      const stick = held.find((v) => v.target === p.stick);
      const on = (k) => Number(pressed.has(k) || held.some((v) => v.key === k));
      const x = stick ? stick.x : on(right) - on(left);
      const y = stick ? stick.y : on(front) - on(back);
      const z = on(up) - on(down);
      const radius = 90 / Math.max(1, Math.hypot(x, y));
      p.stick.lastElementChild.style.transform = `translate(${x * radius}%,${-y * radius}%)`;
      for (const b of p.lifts)
        b.classList.toggle("active", !!on(b.dataset.lift));
      controller.hands[i].turn =
        (on(keys[i][7]) - on(keys[i][8])) * (precision ? 0.2 : 1);
      controller.hands[i].motion = [x, y, z].map((v) =>
        precision ? v * 0.2 : v,
      );
    }
    root
      .querySelector(".fine")
      ?.setAttribute("aria-pressed", String(precision));
  }
  let updateRecording;
  function render() {
    clear();
    panels.length = 0;
    root.innerHTML = `<div class="teleopBar"><span role="status"></span><button type="button" class="fine">${ic("target", 16)}${tr("精细操作")}<kbd>Shift</kbd></button></div>`;
    updateRecording = episodeControls(
      root.querySelector(".teleopBar"),
      controller,
      actions,
    );
    panels.push(panel(0), panel(1));
    listen(root.querySelector(".fine"), "click", () => {
      fine = !fine;
      updateInput();
    });
    updateInput();
    refresh();
  }
  function set(el, text) {
    if (el.textContent !== text) el.textContent = text;
  }
  function aim(nodes, xyz) {
    if (!xyz) return;
    let nearest,
      distance = Infinity;
    const [x, y, z] = xyz;
    for (const o of actions.objects) {
      const d = Math.hypot(x - o.x * 0.3, y + o.z * 0.3);
      if (d < distance) {
        nearest = o;
        distance = d;
      }
    }
    if (!nearest) {
      nodes[0].parentElement.style.display = "none";
      return;
    }
    set(nodes[0], "#" + nearest.id);
    const offsets = [
      x - nearest.x * 0.3,
      y + nearest.z * 0.3,
      (nearest.y + nearest.h / 2) * 0.3 - z,
    ];
    offsets.forEach((v, i) => {
      const mm = Math.round(1000 * v);
      const arrow =
        i === 2
          ? "Z" + (mm > 0 ? "+" : "")
          : mm === 0
            ? ""
            : (mm > 0 ? "→↑" : "←↓")[i];
      set(nodes[i + 1], arrow + (i === 2 ? mm : Math.abs(mm)));
      nodes[i + 1].classList.toggle("aligned", Math.abs(mm) <= 2);
    });
  }
  function refresh() {
    updateRecording();
    const fault = actions.fault();
    const live = enabled();
    set(
      root.querySelector("[role=status]"),
      fault
        ? message(fault)
        : actions.paused()
          ? tr("遥操已暂停")
          : controller.ready
            ? tr("双臂遥操")
            : tr("底盘停靠与躯干调姿"),
    );
    root.classList.toggle("halted", !live && !controller.replaying);
    for (const [i, p] of panels.entries()) {
      const h = controller.hands[i];
      aim(p.offsets, h.xyz);
      const state = h.limited
        ? tr("移动受限")
        : h.contacts === 2
          ? tr("双指接触")
          : h.contacts === 1
            ? tr("单指接触")
            : h.closed
              ? tr(h.width <= h.hold ? "夹爪已闭合" : "夹爪闭合中")
              : tr("张开");
      set(p.status, state);
      p.status.classList.toggle("holding", h.contacts === 2);
      set(p.toggle.querySelector("span"), tr(h.closed ? "松开" : "抓取"));
      p.toggle.disabled = !live;
      for (const b of p.lifts) b.disabled = !live;
      set(
        p.readout[0],
        tr("高度 {0} mm", h.xyz ? Math.round(h.xyz[2] * 1000) : "—"),
      );
      set(
        p.readout[1],
        tr("开度 {0} mm", Math.max(0, Math.round(h.gap * 1000))),
      );
    }
  }
  function key(e, down) {
    const k = e.code.startsWith("Shift")
      ? "Shift"
      : e.code.match(/^Key([A-Z])$/)?.[1];
    const i = keys.findIndex((row) => row.includes(k));
    if (i < 0 && k !== "Shift") return;
    if (
      down &&
      (e.metaKey ||
        e.altKey ||
        e.ctrlKey ||
        e.target.matches("input,select,textarea"))
    )
      return;
    e.preventDefault();
    if (down && (!enabled() || e.repeat)) return;
    if (down) {
      pressed.add(k);
      if (i >= 0 && k === keys[i][6]) {
        controller.grip(i);
        refresh();
      }
    } else pressed.delete(k);
    updateInput();
  }
  listen(document, "keydown", (e) => key(e, true));
  listen(document, "keyup", (e) => key(e, false));
  listen(window, "blur", actions.pause);
  listen(document, "visibilitychange", () => {
    if (document.hidden) actions.pause();
  });
  render();
  return {
    clear,
    refresh,
    render,
    dispose() {
      life.abort();
      clear();
      root.replaceChildren();
    },
  };
}
