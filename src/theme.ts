export interface BoxColorDef {
  key: string;
  name: string;
  light: { paper: string; rgb: string; ink: string; muted: string; line: string; accent: string };
  dark: { paper: string; rgb: string; ink: string; muted: string; line: string; accent: string };
}

export const BOX_COLORS: BoxColorDef[] = [
  {
    key: "yellow",
    name: "暖黄",
    light: { paper: "#fff3b0", rgb: "255, 243, 176", ink: "#3d3520", muted: "#8a7a4a", line: "rgba(61,53,32,0.12)", accent: "#c79a1a" },
    dark: { paper: "#4a4226", rgb: "74, 66, 38", ink: "#f6ecc8", muted: "#b7a878", line: "rgba(246,236,200,0.14)", accent: "#e6c35c" },
  },
  {
    key: "pink",
    name: "樱粉",
    light: { paper: "#ffd9e2", rgb: "255, 217, 226", ink: "#43222c", muted: "#96616f", line: "rgba(67,34,44,0.12)", accent: "#d96a8a" },
    dark: { paper: "#4d2c36", rgb: "77, 44, 54", ink: "#fbe0e8", muted: "#c49aa6", line: "rgba(251,224,232,0.14)", accent: "#ee93ac" },
  },
  {
    key: "blue",
    name: "雾蓝",
    light: { paper: "#d6ebff", rgb: "214, 235, 255", ink: "#1e3348", muted: "#5f7c99", line: "rgba(30,51,72,0.12)", accent: "#3f86c9" },
    dark: { paper: "#24384b", rgb: "36, 56, 75", ink: "#dcecfb", muted: "#90abc4", line: "rgba(220,236,251,0.14)", accent: "#6fb0ea" },
  },
  {
    key: "green",
    name: "薄荷",
    light: { paper: "#d7f5d9", rgb: "215, 245, 217", ink: "#203a26", muted: "#5f8a68", line: "rgba(32,58,38,0.12)", accent: "#3f9a55" },
    dark: { paper: "#263f2c", rgb: "38, 63, 44", ink: "#dcf5e0", muted: "#93b79b", line: "rgba(220,245,224,0.14)", accent: "#72c487" },
  },
  {
    key: "purple",
    name: "淡紫",
    light: { paper: "#e8dcff", rgb: "232, 220, 255", ink: "#33254d", muted: "#7a6a99", line: "rgba(51,37,77,0.12)", accent: "#8a63d2" },
    dark: { paper: "#362a4d", rgb: "54, 42, 77", ink: "#ebe2fb", muted: "#a99bc4", line: "rgba(235,226,251,0.14)", accent: "#ab8bea" },
  },
  {
    key: "orange",
    name: "橘橙",
    light: { paper: "#ffe0c2", rgb: "255, 224, 194", ink: "#472c14", muted: "#9a7450", line: "rgba(71,44,20,0.12)", accent: "#d9822b" },
    dark: { paper: "#4a3423", rgb: "74, 52, 35", ink: "#fbe6d2", muted: "#c1a184", line: "rgba(251,230,210,0.14)", accent: "#e8a05c" },
  },
  {
    key: "gray",
    name: "灰白",
    light: { paper: "#f1f1ee", rgb: "241, 241, 238", ink: "#2f3235", muted: "#7b8087", line: "rgba(47,50,53,0.12)", accent: "#6b7280" },
    dark: { paper: "#35383c", rgb: "53, 56, 60", ink: "#eceef0", muted: "#a5abb3", line: "rgba(236,238,240,0.14)", accent: "#9aa3ad" },
  },
];

export function colorDef(key: string): BoxColorDef {
  return BOX_COLORS.find((c) => c.key === key) || BOX_COLORS[0];
}

export function resolvedTheme(theme: string): "light" | "dark" {
  if (theme === "light" || theme === "dark") return theme;
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

let currentAppTheme = "system";
let systemThemeBound = false;

export function applyAppTheme(theme: string): void {
  currentAppTheme = theme;
  document.documentElement.dataset.theme = resolvedTheme(theme);
  if (!systemThemeBound && window.matchMedia) {
    systemThemeBound = true;
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if (currentAppTheme === "system") document.documentElement.dataset.theme = resolvedTheme("system");
    });
  }
}

export function applyBoxTheme(root: HTMLElement, colorKey: string, opacity: number, appTheme: string): void {
  const def = colorDef(colorKey);
  const mode = resolvedTheme(appTheme);
  const c = mode === "dark" ? def.dark : def.light;
  root.style.setProperty("--paper", c.paper);
  root.style.setProperty("--paper-rgb", c.rgb);
  root.style.setProperty("--ink", c.ink);
  root.style.setProperty("--muted", c.muted);
  root.style.setProperty("--line", c.line);
  root.style.setProperty("--accent", c.accent);
  root.style.setProperty("--alpha", String(opacity));
}
