import { tr, message } from "./i18n/index.js";
import { ic } from "./icons.js";

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

async function copyText(text, onDone) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.className = "sr-copy";
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    onDone?.(true);
  } catch {
    onDone?.(false);
  }
}

export function createConsoleView({
  el,
  cameraLogs,
  logText: formatLogText,
  onCopy,
}) {
  let visibleLogs = null;
  let visibleFilter = "all";
  let lastRenderedCount = 0;
  let lastJointKey = "";
  let jointRows = [];
  let lastProtocolSig = "";
  let lastChartSig = "";

  function matchesFilter(entry, filter) {
    if (filter === "all") return true;
    if (filter === "warn") return entry.l === "WARN" || entry.l === "异常";
    if (filter === "sys") return entry.l === "SYS" || entry.l === "DONE";
    if (filter === "cloud") return !!entry.exchange;
    return true;
  }

  function logText(q) {
    if (formatLogText) return formatLogText(q);
    if (q.exchange)
      return q.s.replace(/^云端 · (第 \d+ 轮|预览)/, (prefix) =>
        message(prefix),
      );
    if (q.s.startsWith("System 2 · "))
      return q.s.replace(
        /^System 2 · 离线规则 · /,
        "System 2 · " + tr("离线规则") + " · ",
      );
    return message(q.s);
  }

  function appendLine(q) {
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
    tag.textContent = tr(q.l);
    const text = document.createElement("span");
    text.textContent = logText(q);
    line.append(time, tag, text);
    if (!q.exchange) return el.append(line);
    const details = document.createElement("details");
    details.className = "exchange";
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "copyJson";
    copyBtn.innerHTML = ic("copy", 13) + "<span>" + tr("复制 JSON") + "</span>";
    const serialized = JSON.stringify(q.exchange, null, 2);
    copyBtn.onclick = (e) => {
      e.stopPropagation();
      copyText(serialized, onCopy);
    };
    const pre = document.createElement("pre");
    pre.textContent = serialized;
    details.append(line);
    if (cameraLogs.has(q.exchange)) {
      const photo = document.createElement("img");
      photo.src = cameraLogs.get(q.exchange);
      photo.alt = tr("本轮发送给模型的相机画面");
      photo.loading = "lazy";
      details.append(photo);
    }
    details.append(copyBtn, pre);
    el.append(details);
  }

  function resetCaches() {
    visibleLogs = null;
    lastRenderedCount = 0;
    lastJointKey = "";
    jointRows = [];
    lastProtocolSig = "";
    lastChartSig = "";
  }

  function render({
    tab,
    logs,
    filter,
    metrics,
    chartEnd,
    session,
    reading,
    friction,
    whole,
    actualBody,
    parkedPose,
    joints,
    jointNames,
    jointUnits,
    protocol,
    protocolSig,
  }) {
    if (tab !== 0) {
      visibleLogs = null;
      lastRenderedCount = 0;
    }
    if (tab !== 1) {
      lastJointKey = "";
      jointRows = [];
    }
    if (tab !== 2) lastProtocolSig = "";
    if (tab !== 3) lastChartSig = "";

    if (tab === 3) {
      const peakVal = Math.round(
        (session?.task
          ? metrics.reduce((peak, sample) => Math.max(peak, sample.height), 0)
          : reading?.peak || 0) * 1000,
      );
      const endVal = Number(chartEnd.toFixed(3));
      const sig =
        metrics.length +
        ":" +
        endVal +
        ":" +
        peakVal +
        ":" +
        friction.toFixed(2) +
        ":" +
        !!session?.task;
      if (sig === lastChartSig && el.querySelector("polyline")) return;
      lastChartSig = sig;
      const plot = metrics
        .map(
          ({ time, height }) =>
            ((time * 600) / chartEnd).toFixed(2) +
            "," +
            (73 - clamp((height * 1000) / 300, 0, 1) * 68).toFixed(1),
        )
        .join(" ");
      el.innerHTML =
        '<div class="between"><b>' +
        (session?.task ? tr("末端高度") : tr("目标离地高度")) +
        '</b><span class="mono">' +
        tr("峰值") +
        " " +
        peakVal +
        " mm　·　μ " +
        friction.toFixed(2) +
        '</span></div><svg width="100%" height="76" viewBox="0 0 600 76" preserveAspectRatio="none"><path d="M0 5H600 M0 39H600 M0 73H600" stroke="var(--edge)" stroke-dasharray="4 4"/><polyline points="' +
        plot +
        '" stroke="var(--accent)" fill="none" stroke-width="2.5" /></svg><div class="between minor"><span>0 s</span><span>' +
        endVal +
        " s</span></div>";
      return;
    }

    if (tab === 0) {
      const fresh = visibleLogs !== logs || visibleFilter !== filter;
      const follow =
        fresh ||
        (!el.querySelector("details[open]") &&
          el.scrollHeight - el.scrollTop - el.clientHeight < 8);
      if (fresh) {
        visibleLogs = logs;
        visibleFilter = filter;
        lastRenderedCount = 0;
        el.replaceChildren();
      }
      for (let i = lastRenderedCount; i < logs.length; i++) {
        if (matchesFilter(logs[i], filter)) appendLine(logs[i]);
      }
      lastRenderedCount = logs.length;
      if (follow) el.scrollTop = el.scrollHeight;
      return;
    }

    if (tab === 1) {
      const values = whole ? (actualBody || parkedPose).slice(7) : joints;
      const key =
        (whole ? "whole:" : "arm:") +
        values.length +
        ":" +
        (jointNames[0] || "");
      if (key !== lastJointKey || jointRows.length !== values.length) {
        lastJointKey = key;
        jointRows = [];
        el.replaceChildren();
        const frag = document.createDocumentFragment();
        for (let i = 0; i < values.length; i++) {
          const row = document.createElement("div");
          row.className = "angle";
          const name = document.createElement("span");
          name.textContent = jointNames[i] ?? "J" + (i + 1);
          const bar = document.createElement("progress");
          bar.max = 360;
          const readout = document.createElement("span");
          readout.className = "mono";
          row.append(name, bar, readout);
          frag.append(row);
          jointRows.push({ bar, readout, slide: jointUnits[i] === "m" });
        }
        el.append(frag);
      }
      for (let i = 0; i < values.length; i++) {
        const { bar, readout, slide } = jointRows[i];
        const v = values[i] * (slide ? 1000 : 180 / Math.PI);
        bar.value = clamp(slide ? v : v + 180, 0, 360);
        const text = v.toFixed(2) + (slide ? " mm" : "°");
        if (readout.textContent !== text) readout.textContent = text;
      }
      return;
    }

    // tab === 2: Protocol JSON
    if (protocolSig === lastProtocolSig && el.querySelector(".protocolWrap > pre")) return;
    lastProtocolSig = protocolSig;
    const text = JSON.stringify(protocol(), null, 2);
    let pre = el.querySelector(".protocolWrap > pre");
    if (!pre) {
      el.replaceChildren();
      const wrap = document.createElement("div");
      wrap.className = "protocolWrap";
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "copyJson";
      copyBtn.innerHTML = ic("copy", 13) + "<span>" + tr("复制 JSON") + "</span>";
      copyBtn.onclick = () => copyText(pre.textContent, onCopy);
      pre = document.createElement("pre");
      wrap.append(copyBtn, pre);
      el.append(wrap);
    }
    pre.textContent = text;
  }

  function relocalizeLogs(logs, filter) {
    const filtered = logs.filter((q) => matchesFilter(q, filter));
    const rows = [...el.querySelectorAll(".line")];
    for (let i = 0; i < Math.min(rows.length, filtered.length); i++) {
      rows[i].querySelector("strong").textContent = tr(filtered[i].l);
      rows[i].querySelector("span").textContent = logText(filtered[i]);
    }
    for (const img of el.querySelectorAll("img"))
      img.alt = tr("本轮发送给模型的相机画面");
    for (const btn of el.querySelectorAll(".copyJson span"))
      btn.textContent = tr("复制 JSON");
  }

  return { render, resetCaches, relocalizeLogs };
}
