export interface BoxColorDef {
  key: string;
  name: string;
  light: { paper: string; rgb: string; ink: string; muted: string; line: string; accent: string };
  dark: { paper: string; rgb: string; ink: string; muted: string; line: string; accent: string };
}

export const BOX_COLORS: BoxColorDef[] = [
  {
    key: "yellow",
    name: "青柠",
    light: { paper: "#e6f4cf", rgb: "230, 244, 207", ink: "#26351a", muted: "#5c7346", line: "rgba(38,53,26,0.12)", accent: "#5f9126" },
    dark: { paper: "#26351c", rgb: "38, 53, 28", ink: "#e4f3d3", muted: "#a3b890", line: "rgba(228,243,211,0.14)", accent: "#9ccb6a" },
  },
  {
    key: "pink",
    name: "樱粉",
    light: { paper: "#fbe0e9", rgb: "251, 224, 233", ink: "#43202f", muted: "#8c5c6c", line: "rgba(67,32,47,0.12)", accent: "#c85a84" },
    dark: { paper: "#422632", rgb: "66, 38, 50", ink: "#fbe0e8", muted: "#c59aa9", line: "rgba(251,224,232,0.14)", accent: "#ee93b3" },
  },
  {
    key: "blue",
    name: "雾蓝",
    light: { paper: "#dbe8fa", rgb: "219, 232, 250", ink: "#1b3149", muted: "#587292", line: "rgba(27,49,73,0.12)", accent: "#3b7bc4" },
    dark: { paper: "#1f3349", rgb: "31, 51, 73", ink: "#dcebfb", muted: "#8fa9c4", line: "rgba(220,235,251,0.14)", accent: "#6fb0ea" },
  },
  {
    key: "green",
    name: "薄荷",
    light: { paper: "#d7f2e3", rgb: "215, 242, 227", ink: "#1b382b", muted: "#557d6b", line: "rgba(27,56,43,0.12)", accent: "#2f9a72" },
    dark: { paper: "#1e3a30", rgb: "30, 58, 48", ink: "#d9f2e6", muted: "#8fb8a7", line: "rgba(217,242,230,0.14)", accent: "#6fc9a4" },
  },
  {
    key: "purple",
    name: "丁香",
    light: { paper: "#e8e1fb", rgb: "232, 225, 251", ink: "#2e254d", muted: "#706590", line: "rgba(46,37,77,0.12)", accent: "#7c62d6" },
    dark: { paper: "#2c2748", rgb: "44, 39, 72", ink: "#e9e2fb", muted: "#a79dc6", line: "rgba(233,226,251,0.14)", accent: "#ab93ee" },
  },
  {
    key: "orange",
    name: "湖青",
    light: { paper: "#d5eef1", rgb: "213, 238, 241", ink: "#14373c", muted: "#50767b", line: "rgba(20,55,60,0.12)", accent: "#2c8d98" },
    dark: { paper: "#1c3a3f", rgb: "28, 58, 63", ink: "#daf2f4", muted: "#8fb8bd", line: "rgba(218,242,244,0.14)", accent: "#5fbac5" },
  },
  {
    key: "gray",
    name: "石墨",
    light: { paper: "#e8ecf0", rgb: "232, 236, 240", ink: "#232a32", muted: "#667380", line: "rgba(35,42,50,0.12)", accent: "#5c6875" },
    dark: { paper: "#2a323b", rgb: "42, 50, 59", ink: "#e6ebf1", muted: "#9aa7b5", line: "rgba(230,235,241,0.14)", accent: "#8e9cab" },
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
