const THEME_KEY = "rua-theme";
const media =
  typeof matchMedia === "function"
    ? matchMedia("(prefers-color-scheme: dark)")
    : null;

export let themePreference = "light";
try {
  const saved = localStorage.getItem(THEME_KEY);
  if (["light", "dark", "system"].includes(saved)) themePreference = saved;
} catch {}

export function isDarkTheme() {
  if (themePreference === "dark") return true;
  if (themePreference === "system") return !!media?.matches;
  return false;
}

let listeners = [];

export function applyTheme(mode = themePreference) {
  if (["light", "dark", "system"].includes(mode)) {
    themePreference = mode;
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {}
  }
  const dark = isDarkTheme();
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  for (const fn of listeners) fn(dark);
  return dark;
}

export function onThemeChange(fn) {
  listeners.push(fn);
  fn(isDarkTheme());
}

media?.addEventListener?.("change", () => {
  if (themePreference === "system") applyTheme("system");
});
