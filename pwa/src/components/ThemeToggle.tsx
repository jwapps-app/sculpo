import { Moon, Sun } from "lucide-react";
import { useDarkMode, toggleTheme } from "../state/theme";

export function ThemeToggle() {
  const dark = useDarkMode();
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button
      type="button"
      className="theme-toggle"
      title={label}
      aria-label={label}
      onClick={toggleTheme}
    >
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}
