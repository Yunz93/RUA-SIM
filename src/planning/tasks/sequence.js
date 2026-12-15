import { offline, offlineTarget } from "./offline.js";

const number = "(\\d+(?:\\.\\d+)?|一|二|两|三|四|五|六|七|八|九|十)";
const lift = new RegExp(
  `(?:抬高|举高|抬升|举起|\\blift\\b).*?${number}\\s*(厘米|公分|毫米|cm\\b|mm\\b)`,
  "i",
);
const dwell = new RegExp(
  `(?:悬停|保持|\\bhold(?:\\s+for)?\\b)\\s*${number}\\s*(?:秒|seconds?\\b|s\\b)`,
  "i",
);
const separator =
  /(?:然后|接着|随后)(?!\s*(?:放回|回到原位))|再(?=把)|\bthen\b(?!\s*(?:put it back|return it))/i;
const value = (s) =>
  Number(s) || "一二三四五六七八九十".indexOf(s.replace("两", "二")) + 1;
const hover = /悬停|\bhold\b/i;

export function isOfflineSequence(text) {
  return separator.test(text) || hover.test(text);
}

export function offlineSequence(text, items) {
  const clauses = text
    .split(separator)
    .map((s) => s.replace(/^[\s，,；;]+|[\s，,；;。]+$/g, ""));
  if (
    !clauses.every(Boolean) ||
    clauses.length > 4 ||
    /不要|禁止|不许|不能|除了|\b(?:not|never|don['’]t)\b/i.test(text)
  )
    throw Error("离线序列需要 1～4 个明确步骤");
  return clauses.map((clause, index) => {
    try {
      if (!hover.test(clause)) return offline(clause, items);
      const rise = clause.match(lift),
        time = clause.match(dwell);
      // Only a bounded vertical lift and return is accepted in the offline grammar.
      if (
        !rise ||
        !time ||
        !/放回原位|回到原位|put it back|return it/i.test(clause)
      )
        throw Error("悬停指令需指定抬升高度、秒数并放回原位");
      const height_m =
        value(rise[1]) / (/毫米|^mm$/i.test(rise[2]) ? 1000 : 100);
      const duration_s = value(time[1]);
      if (!(
        height_m >= 0.02 &&
        height_m <= 0.15 &&
        duration_s >= 0.5 &&
        duration_s <= 10
      ))
        throw Error("悬停范围为抬升 2～15 厘米、保持 0.5～10 秒");
      return {
        skill: "hover",
        target: offlineTarget(clause, items),
        height_m,
        duration_s,
      };
    } catch (error) {
      throw Error(`离线步骤 ${index + 1} · ${error.message}`);
    }
  });
}
