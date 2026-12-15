import { objectTerms } from "./object-terms.js";
// Offline demo only. Cloud instructions never pass through this parser.
export function wantsExchange(text) {
  return (
    /交换|互换|对调|调换|互相换|换一下.{0,18}位置|\b(?:swap|exchange|switch places)\b/i.test(
      text,
    ) &&
    !/(?:不要|禁止|别|不)(?:交换|互换|对调|调换|换)|\b(?:not|never)\b/i.test(
      text,
    )
  );
}
export function localPair(instruction, items) {
  const choices = items.filter((o) => o.role === "target");
  const ids =
    instruction.match(/#[a-z0-9]+/gi)?.map((s) => s.slice(1).toLowerCase()) ??
    [];
  const terms = objectTerms(instruction);
  const named = choices.filter(
    (o) => terms.includes(o.name) || terms.includes(o.name.slice(0, 2)),
  );
  const pair = ids.length
    ? ids
    : named.length
      ? named.map((o) => o.id)
      : choices.map((o) => o.id);
  if (
    pair.length !== 2 ||
    new Set(pair).size !== 2 ||
    !pair.every((id) => choices.some((o) => o.id === id))
  )
    throw Error("请用两个物体编号指定交换对象，例如「交换 #a 和 #c 的位置」");
  return { action: "pair", ids: pair };
}
