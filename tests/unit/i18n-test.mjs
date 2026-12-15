import assert from "node:assert/strict";
import english from "../../src/ui/i18n/ui.js";
import messages from "../../src/ui/i18n/messages.js";
import { locale, tr, message, setLocale } from "../../src/ui/i18n/index.js";

const slots = (text) => (text.match(/\{\d+\}/g) ?? []).sort();
for (const [source, target] of [
  ...Object.entries(english),
  ...Object.entries(messages),
]) {
  assert.deepEqual(slots(source), slots(target), source);
  assert.ok(target.trim(), source);
}

// A blocked preference store must not prevent switching in the current tab.
assert.equal(locale, "zh-CN");
assert.equal(setLocale("unsupported"), false);
assert.equal(setLocale("en"), true);
assert.equal(setLocale("en"), false);
assert.equal(tr("第 {0} 轮 · {1}", 2, "$&"), "Round 2 · $&");
assert.equal(
  message("UNREACHABLE · 6.18 秒处路径不可达"),
  "UNREACHABLE · Path unreachable at 6.18 s",
);
assert.equal(
  message("park_arm 包含未知字段，仅允许 action, arm，已暂停，可点击继续重试"),
  "Unknown field for park_arm. Allowed fields are action, arm. · Paused. Select Resume to retry.",
);
assert.equal(
  message("存在多个匹配项，请使用 #a 或 #b"),
  "Multiple matches. Choose #a or #b.",
);
assert.equal(message("连杆名称重复：左臂"), "Duplicate link name “左臂”");
assert.equal(message("我的自定义文本"), "我的自定义文本");
setLocale("zh-CN");
assert.equal(message("第 3 轮 · 速度超限"), "第 3 轮 · 速度超限");
assert.equal(tr("第 {0} 轮 · {1}", 2, "完成"), "第 2 轮 · 完成");
console.log(
  "PASS translation placeholders, diagnostic messages, language fallback and switching without storage",
);
