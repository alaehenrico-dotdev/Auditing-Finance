import { useState } from "react";
import { Icon } from "./Icon";
import { currentTheme, setTheme, type Theme } from "./lib/theme";

/** Sun / moon button: switches between light and dark and remembers the choice on this device. */
export function ThemeToggle() {
  const [theme, setLocal] = useState<Theme>(currentTheme);
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <button
      className="ghost theme-toggle"
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      onClick={() => { setTheme(next); setLocal(next); }}
    >
      <span key={theme} className="ico-swap"><Icon name={theme === "dark" ? "sun" : "moon"} size={16} /></span>
    </button>
  );
}
