import { create } from "zustand";

const key = "editor-theme";
function initialTheme() {
  try {
    return localStorage.getItem(key) === "dark";
  } catch {
    return false;
  }
}

export const useDarkMode = create<boolean>(() => initialTheme());
function applyTheme(dark: boolean) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
applyTheme(useDarkMode.getState());
useDarkMode.subscribe(applyTheme);

export function toggleTheme() {
  const dark = !useDarkMode.getState();
  useDarkMode.setState(dark);
  try {
    localStorage.setItem(key, dark ? "dark" : "light");
  } catch {
    /* The theme still works for this page. */
  }
}
