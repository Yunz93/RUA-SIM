// Normalize only for local selection. Keep IDs, original instructions,
// model requests and the exported scene independent of the UI language.
const words = {
  orange: "橙色",
  blue: "蓝色",
  teal: "青色",
  cyan: "青色",
  green: "青色",
  red: "红色",
  gray: "灰色",
  grey: "灰色",
  yellow: "黄色",
  black: "黑色",
  white: "白色",
  pink: "粉色",
  brown: "棕色",
  purple: "紫色",
  tray: "托盘",
  block: "方块",
  cube: "方块",
  cylinder: "圆柱",
  cuboid: "长方体",
  disk: "圆盘",
  disc: "圆盘",
  ball: "球体",
  sphere: "球体",
};
export function objectTerms(text) {
  return text
    .toLowerCase()
    .replace(/#[a-z0-9]+|\b[a-z]+\b/g, (word) =>
      Object.hasOwn(words, word) ? words[word] : word,
    )
    .replace(/色\s+托盘/g, "色托盘");
}
