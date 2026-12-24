const KEY = "graft:theme";

export const isDark = () => document.documentElement.classList.contains("dark");

const paint = (dark: boolean) => document.documentElement.classList.toggle("dark", dark);

/** 고른 적이 없으면 기기 설정을 따른다. */
export function initTheme() {
  const system = matchMedia("(prefers-color-scheme: dark)");
  const apply = () => paint(localStorage.getItem(KEY) ? localStorage.getItem(KEY) === "dark" : system.matches);
  apply();
  system.addEventListener("change", apply);
}

export function toggleTheme() {
  const dark = paint(!isDark());
  localStorage.setItem(KEY, dark ? "dark" : "light");
}
