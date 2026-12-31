import { getCurrentWindow } from "@tauri-apps/api/window";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export type ViewName = "box" | "manager" | "settings";

export interface RouteInfo {
  view: ViewName;
  id: string;
  label: string;
}

export function getRoute(): RouteInfo {
  if (isTauri) {
    const label = getCurrentWindow().label;
    if (label.startsWith("box-")) return { view: "box", id: label.slice(4), label };
    if (label === "settings") return { view: "settings", id: "", label };
    return { view: "manager", id: "", label };
  }
  const p = new URLSearchParams(location.search);
  const view = (p.get("view") as ViewName) || "manager";
  const id = p.get("id") || "";
  const label = view === "box" ? `box-${id}` : view;
  return { view, id, label };
}
