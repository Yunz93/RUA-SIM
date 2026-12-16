import { tr, message } from "./i18n/index.js";
import { ic } from "./icons.js";
import { providers, supportsQuickVision } from "../planning/providers/index.js";
import {
  defaults,
  desktopKeys,
  pageOnly,
  canRememberKeys,
  profile,
  saveConnection,
  clearConnections,
} from "../planning/connections.js";
import {
  validateConfig,
  plannerEndpoint,
  testConnection,
  modes,
} from "../planning/planner.js";
import { perceptions } from "../planning/perception.js";
import { maxRounds } from "../planning/loop.js";
const $ = (id) => document.getElementById(id);

export function openPlannerSettings({
  connection,
  show,
  modal,
  beginRequest,
  apply,
  editInstruction,
}) {
  const canPersist = canRememberKeys();
  show(
    tr("规划服务"),
    '<div class="serviceFields"><div><label for="mode">' +
      tr("接入方式") +
      '</label><select id="mode">' +
      Object.entries(modes)
        .map(([key, v]) => '<option value="' + key + '">' + tr(v) + "</option>")
        .join("") +
      '</select></div><div id="perceptionField">' +
      '<label for="perception">' +
      tr("感知模式") +
      '</label><select id="perception">' +
      Object.entries(perceptions)
        .map(
          ([key, label]) =>
            '<option value="' + key + '">' + tr(label) + "</option>",
        )
        .join("") +
      '</select><div class="minor" id="perceptionInfo"></div></div></div><div id="remote"><label for="url" id="urlLabel"></label><input id="url" type="url"><div id="requestUrl" class="minor"></div>' +
      '<div id="chat" class="serviceFields"><div><label for="model">' +
      tr("模型名称") +
      '</label><input id="model" placeholder="' +
      tr("服务提供的模型 ID") +
      '"></div>' +
      '<div id="flashOptions" hidden><label for="visionEffort">' +
      tr("视觉推理 · DeepSeek Flash") +
      '</label><select id="visionEffort"><option value="adaptive">' +
      tr("首轮快速响应（默认）") +
      '</option><option value="low">' +
      tr("全程低强度思考") +
      '</option><option value="fast">' +
      tr("全程快速响应") +
      "</option></select></div></div>" +
      '<label for="key">' +
      tr("API Key · 可选") +
      '</label><div class="keyField"><input type="password" id="key" autocomplete="off"><button type="button" id="toggleKey" title="' +
      tr("显示密钥") +
      '" aria-label="' +
      tr("显示密钥") +
      '" aria-pressed="false">' +
      ic("eye", 16) +
      "</button></div>" +
      (pageOnly
        ? '<p class="minor">' +
          tr("服务配置和密钥仅在当前页面有效，刷新或关闭后清除。") +
          "</p>"
        : '<label class="remember"><input type="checkbox" id="rememberKey"' +
          (canPersist ? "" : " disabled") +
          ">" +
          (desktopKeys
            ? tr("在系统凭据库记住密钥")
            : canPersist
              ? tr("在此浏览器记住密钥（仅限个人设备）")
              : tr("当前环境仅支持 HTTPS 或本机地址保存密钥")) +
          "</label>") +
      '<div id="http" class="minor">' +
      tr("任务协议 v4 · 返回 JSON 动作对象") +
      "</div>" +
      '<p class="minor">' +
      tr("每次最多 {0} 轮，可能产生费用。", maxRounds) +
      "</p></div>" +
      '<p id="notice" role="alert"></p><button hidden id="sessionConnection">' +
      tr("仅本次使用") +
      "</button>" +
      '<div class="between serviceActions"><button id="forgetConnection">' +
      tr("清除全部配置") +
      '</button><div class="serviceRight"><button type="button" id="testConnection" hidden>' +
      ic("plug", 14) +
      tr("测试连接") +
      '</button><button class="primary" id="saveConnection">' +
      tr("应用并编辑指令") +
      "</button></div></div>",
    "service",
  );
  let keyFromSaved = false;
  let savedOrigin = "";
  const originOf = (u) => {
    try {
      return new URL(u).origin;
    } catch {
      return "";
    }
  };
  const fill = (c) => {
    for (const k of Object.keys(defaults)) $(k).value = c[k];
    keyFromSaved = !!c.key;
    savedOrigin = originOf(c.url);
    $("key").type = "password";
    $("toggleKey").setAttribute("aria-pressed", "false");
    $("toggleKey").innerHTML = ic("eye", 16);
    if (!pageOnly)
      $("rememberKey").checked =
        canPersist && (c.key ? !!c.remember : desktopKeys);
    $("notice").className = "";
    $("notice").textContent = c.unavailable
      ? tr("无法读取已保存的密钥，请重新输入或清除配置")
      : "";
  };
  fill(connection);
  const render = () => {
    const mode = $("mode").value;
    const provider = providers[mode];
    $("remote").hidden = !provider;
    $("perceptionField").hidden = !provider;
    $("perception").disabled = !provider;
    $("testConnection").hidden = !provider;
    if (!provider) return;
    $("chat").hidden = !!provider.raw;
    $("http").hidden = !provider.raw;
    $("perceptionInfo").textContent = {
      vision: tr("RGB 画面 · 需支持图片输入"),
      assisted: tr("RGB 画面与深度 · 需支持图片输入"),
      truth: tr("共享物体身份、位置、尺寸和物理参数"),
    }[$("perception").value];
    $("urlLabel").textContent = provider.raw
      ? tr("完整请求地址 · POST")
      : tr("服务地址");
    $("url").placeholder = provider.defaultURL ?? message(provider.placeholder);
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
        $("requestUrl").textContent = message(e.message);
      }
    }
  };
  $("toggleKey").onclick = () => {
    const showKey = $("key").type === "password";
    $("key").type = showKey ? "text" : "password";
    $("toggleKey").setAttribute("aria-pressed", String(showKey));
    $("toggleKey").title = showKey ? tr("隐藏密钥") : tr("显示密钥");
    $("toggleKey").setAttribute(
      "aria-label",
      showKey ? tr("隐藏密钥") : tr("显示密钥"),
    );
    $("toggleKey").innerHTML = ic(showKey ? "hidden" : "eye", 16);
  };
  $("key").oninput = () => {
    keyFromSaved = false;
  };
  $("perception").onchange = render;
  $("model").oninput = render;
  $("mode").onchange = () => {
    fill(profile($("mode").value));
    if (
      $("mode").value === "chat" &&
      location.protocol === "http:" &&
      (location.hostname === "127.0.0.1" ||
        location.hostname === "localhost") &&
      !$("url").value
    )
      $("url").value = location.origin + "/v1/chat/completions";
    render();
  };
  $("url").oninput = () => {
    if (keyFromSaved && originOf($("url").value.trim()) !== savedOrigin) {
      $("key").value = "";
      keyFromSaved = false;
      $("notice").className = "";
      $("notice").textContent = tr("服务地址已变更，已清空原保存密钥");
    }
    render();
  };
  render();
  const save = $("saveConnection"),
    forget = $("forgetConnection"),
    probe = $("testConnection");
  probe.onclick = async () => {
    const c = Object.fromEntries(
      Object.keys(defaults).map((k) => [k, $(k).value.trim()]),
    );
    try {
      validateConfig(c);
    } catch (e) {
      $("notice").className = "";
      $("notice").textContent = message(e.message);
      return;
    }
    const ac = beginRequest();
    probe.disabled = save.disabled = true;
    probe.textContent = tr("测试中…");
    $("notice").className = "";
    $("notice").textContent = "";
    try {
      const { latency_ms } = await testConnection(c, ac.signal);
      if (ac.signal.aborted || !probe.isConnected) return;
      $("notice").className = "ok";
      $("notice").textContent = tr("连接成功 · {0} ms", latency_ms);
    } catch (e) {
      if (!ac.signal.aborted && probe.isConnected) {
        $("notice").className = "";
        $("notice").textContent = message(e.message);
      }
    } finally {
      if (probe.isConnected) {
        probe.disabled = save.disabled = false;
        probe.innerHTML = ic("plug", 14) + tr("测试连接");
      }
    }
  };
  const submit = async (clear, sessionOnly = false) => {
    const c = clear
      ? { ...defaults }
      : Object.fromEntries(
          Object.keys(defaults).map((k) => [k, $(k).value.trim()]),
        );
    try {
      validateConfig(c);
    } catch (e) {
      $("notice").className = "";
      $("notice").textContent = message(e.message);
      return;
    }
    if (sessionOnly) {
      apply(c);
      modal.close();
      editInstruction();
      return;
    }
    const remember = canPersist && $("rememberKey").checked;
    $("sessionConnection").hidden = true;
    save.disabled = forget.disabled = probe.disabled = true;
    try {
      if (clear) await clearConnections();
      else await saveConnection(c, remember);
      const saved = profile(c.mode);
      apply(saved);
      if (!save.isConnected || !modal.open) return;
      if (clear) {
        fill(saved);
        render();
        $("notice").textContent = pageOnly
          ? tr("已清除当前页面的服务配置和密钥")
          : tr("已清除本机规划服务配置和密钥");
      } else {
        modal.close();
        editInstruction();
      }
    } catch {
      if (!save.isConnected || !modal.open) return;
      $("notice").textContent = clear
        ? tr("清除失败，请检查本机存储权限")
        : tr("保存失败，请检查存储权限或仅本次使用");
      if (!clear) $("sessionConnection").hidden = false;
    } finally {
      save.disabled = forget.disabled = probe.disabled = false;
    }
  };
  $("sessionConnection").onclick = () => submit(false, true);
  save.onclick = () => submit(false);
  forget.onclick = () => {
    forget.textContent = tr("确认清除全部？");
    forget.onclick = () => submit(true);
  };
}
