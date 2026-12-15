import english from "./ui.js";
import messages from "./messages.js";

const preference = "rua-sim.ui-language";
export let locale = "zh-CN";
try {
  if (localStorage.getItem(preference) === "en") locale = "en";
} catch {
  // Private browsing can disable storage on file URLs.
}
export function setLocale(value) {
  if (!["zh-CN", "en"].includes(value) || locale === value) return false;
  locale = value;
  try {
    localStorage.setItem(preference, locale);
  } catch {
    // The current window can still switch languages.
  }
  return true;
}

export function tr(key, ...values) {
  const label =
    locale === "en" && Object.hasOwn(english, key) ? english[key] : key;
  return values.length
    ? label.replace(/\{(\d+)\}/g, (_, i) => values[i])
    : label;
}

// Bind the static shell once, before any user content is mounted. Keep the
// original nodes so icons, focus, event listeners and select values survive.
export function bindShell() {
  const bindings = [];
  for (const root of document.querySelectorAll("title, header, main, footer")) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const key = node.data.trim();
      if (Object.hasOwn(english, key))
        bindings.push(() => (node.data = tr(key)));
    }
    for (const el of root.querySelectorAll("[title],[aria-label]")) {
      for (const attr of ["title", "aria-label"]) {
        const key = el.getAttribute(attr);
        if (key && Object.hasOwn(english, key))
          bindings.push(() => el.setAttribute(attr, tr(key)));
      }
    }
  }
  return () => {
    document.documentElement.lang = locale;
    window.__TAURI__?.core
      ?.invoke("set_ui_locale", { locale })
      .catch(() => console.warn("Could not update the native menu language."));
    for (const render of bindings) render();
  };
}

// Diagnostics are stored in the simulator's original language for replay.
// Only match complete, known messages. Never rewrite arbitrary user text.
const patterns = Object.entries(messages)
  .filter(([key]) => key.includes("{0}"))
  .map(([key, value]) => [
    new RegExp(
      "^" +
        key
          .split(/\{\d+\}/)
          .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join("(.+?)") +
        "$",
    ),
    value,
  ]);

function fragment(text) {
  if (Object.hasOwn(messages, text)) return messages[text];
  if (Object.hasOwn(english, text)) return english[text];
  for (const [pattern, value] of patterns) {
    const match = pattern.exec(text);
    if (match)
      return value.replace(/\{(\d+)\}/g, (_, i) => {
        const arg = match[Number(i) + 1];
        if (text.startsWith("存在多个匹配项"))
          return arg.replaceAll(" 或 ", " or ");
        if (
          text.startsWith("已绑定") ||
          text.startsWith("已换成") ||
          text.startsWith("已加载 ")
        )
          return tr(arg);
        return arg;
      });
  }
  return text;
}
const diagnosticSuffixes = [
  ["，已暂停，可点击继续重试", " · Paused. Select Resume to retry."],
  ["，即将重试", " · Retrying soon."],
  ["，请退出试动后重新开始", " · Exit jog mode and try again."],
];
export function message(text) {
  if (locale !== "en" || !text) return text;
  if (Object.hasOwn(messages, text)) return messages[text];
  if (Object.hasOwn(english, text)) return english[text];
  for (const [suffix, translated] of diagnosticSuffixes) {
    if (text.endsWith(suffix))
      return (
        text.slice(0, -suffix.length).split(" · ").map(fragment).join(" · ") +
        translated
      );
  }
  return text.split(" · ").map(fragment).join(" · ");
}
