import { objectTerms } from "./object-terms.js";
const ensure = (ok, why) => {
  if (!ok) throw Error(why);
};
const synonyms = {
  方块: ["方块", "立方体", "方形块"],
  圆柱: ["圆柱", "柱体"],
  长方体: ["长方体", "长方块"],
  球体: ["球"],
  圆盘: ["圆盘"],
  托盘: ["托盘", "盘子"],
};
function selection(text, items) {
  const s = objectTerms(text.trim())
    .replaceAll("绿色", "青色")
    .replaceAll("绿", "青")
    .replaceAll("长方块", "长方体");
  const refs = s.match(/#[a-z0-9]+/g)?.map((t) => t.slice(1)) || [];
  ensure(
    refs.every((id) => items.some((o) => o.id === id)),
    "指令引用了场景外的物体",
  );
  const shapes = Object.keys(synonyms).filter(
    (k) => k !== "托盘" && synonyms[k].some((alias) => s.includes(alias)),
  );
  const targetText = s.replace(/灰色?(?=托盘|盘子)/g, "");
  const colors = [..."橙青蓝红黄黑白粉灰棕紫"].filter((c) =>
    targetText.includes(c),
  );
  ensure(
    !/(?:白|粉|蓝|青|红|橙|黄|绿|黑|棕|紫)色?托盘/.test(s),
    "场景中仅支持灰色托盘",
  );
  ensure(shapes.length <= 1 && colors.length <= 1, "请只指定一个抓取目标");
  return function select(role) {
    let pool = items.filter((o) => o.role === role);
    const byId = pool.filter((o) => refs.includes(o.id));
    ensure(byId.length <= 1, "每次只能指定一个目标和一个托盘");
    if (byId.length) pool = byId;
    if (role === "target") {
      ensure(
        byId.length || shapes.length || colors.length,
        "请指定抓取物体的颜色、形状或 #ID",
      );
      pool = pool.filter(
        (o) =>
          (!colors.length || o.name.startsWith(colors[0])) &&
          (!shapes.length || o.name.endsWith(shapes[0])),
      );
    } else
      ensure(
        byId.length || synonyms.托盘.some((k) => s.includes(k)),
        "请指定放置托盘",
      );
    ensure(pool.length, "未找到对应物体，请检查名称或使用 #ID");
    ensure(
      pool.length === 1,
      "存在多个匹配项，请使用 " + pool.map((o) => "#" + o.id).join(" 或 "),
    );
    return pool[0].id;
  };
}

export const offlineTarget = (text, items) => selection(text, items)("target");

export function offline(text, items) {
  ensure(
    /放|移|搬|送|装|put|move|place/i.test(text) &&
      !/不要|别|禁止|不许|并且|然后|分别|依次|除了|保留|不能|再把|\b(?:not|never|don['’]t)\b/i.test(
        text,
      ),
    "离线抓放指令无效，例如“把橙色方块放入托盘”",
  );
  const select = selection(text, items);
  return {
    skill: "pick_place",
    target: select("target"),
    destination: select("destination"),
  };
}

export function actionsFor(stage, feedback) {
  switch (stage) {
    case "dock":
      return ["approach", "stop"];
    case "moved":
      return ["replan", "stop"];
    case "aligned":
      return ["grip", "grip_firm", "stop"];
    case "closed":
      return feedback.contacts === 2
        ? ["carry", "carry_low", "carry_firm", "stop"]
        : ["carry_firm", "stop"];
    case "transfer":
      return ["release", "stop"];
    case "failed":
      return ["retry", "stop"];
    default:
      throw Error("未知闭环阶段");
  }
}
