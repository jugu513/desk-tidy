import { currentMonitor as tauriCurrentMonitor, getCurrentWindow } from "@tauri-apps/api/window";
import { PhysicalPosition } from "@tauri-apps/api/dpi";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./env";
import type { WindowState } from "./types";

export type ResizeDir = "East" | "North" | "NorthEast" | "NorthWest" | "South" | "SouthEast" | "SouthWest" | "West";

export async function windowReady(label: string): Promise<void> {
  if (isTauri) await invoke("window_ready", { label });
}

export async function startDragging(): Promise<void> {
  if (!isTauri) return;
  try {
    await getCurrentWindow().startDragging();
  } catch (e) {
    console.warn("drag failed", e);
  }
}

export async function startResize(dir: ResizeDir): Promise<void> {
  if (!isTauri) return;
  try {
    await getCurrentWindow().startResizeDragging(dir);
  } catch (e) {
    console.warn("resize failed", e);
  }
}

export async function onCloseRequested(handler: () => void | Promise<void>): Promise<void> {
  if (!isTauri) return;
  await getCurrentWindow().onCloseRequested(async (event) => {
    event.preventDefault();
    await handler();
  });
}

export async function onMoved(cb: () => void): Promise<void> {
  if (!isTauri) return;
  await getCurrentWindow().onMoved(() => cb());
}

export async function onResized(cb: () => void): Promise<void> {
  if (!isTauri) return;
  await getCurrentWindow().onResized(() => cb());
}

export interface WinRect {
  x: number;
  y: number;
  w: number;
  h: number;
  monitor: string;
  scale: number;
}

export async function currentRect(): Promise<WinRect | null> {
  if (!isTauri) return null;
  try {
    const win = getCurrentWindow();
    const pos = await win.outerPosition();
    const size = await win.innerSize();
    const mon = await tauriCurrentMonitor();
    return {
      x: pos.x,
      y: pos.y,
      w: size.width,
      h: size.height,
      monitor: mon?.name || "",
      scale: mon?.scaleFactor || 1,
    };
  } catch {
    return null;
  }
}

export async function currentMonitorRect(): Promise<{ x: number; y: number; w: number; h: number } | null> {
  if (!isTauri) return null;
  try {
    const mon = await tauriCurrentMonitor();
    if (!mon) return null;
    return { x: mon.position.x, y: mon.position.y, w: mon.size.width, h: mon.size.height };
  } catch {
    return null;
  }
}

export async function setPhysicalPos(x: number, y: number): Promise<void> {
  if (!isTauri) return;
  try {
    await getCurrentWindow().setPosition(new PhysicalPosition(Math.round(x), Math.round(y)));
  } catch (e) {
    console.warn("set pos failed", e);
  }
}

export function toWindowState(r: WinRect): WindowState {
  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    w: Math.round(r.w),
    h: Math.round(r.h),
    monitor: r.monitor,
    scale: r.scale,
  };
}

export interface DragDropHandlers {
  onEnter?: (paths: string[]) => void;
  onLeave?: () => void;
  onDrop: (paths: string[]) => void;
}

/// Windows 上的文件拖放：用 Tauri 的 drag-drop 事件拿真实路径
export async function onDragDropFiles(handlers: DragDropHandlers): Promise<void> {
  if (!isTauri) return;
  try {
    await getCurrentWebview().onDragDropEvent((event) => {
      const p = event.payload;
      if (p.type === "enter") handlers.onEnter?.(p.paths);
      else if (p.type === "leave") handlers.onLeave?.();
      else if (p.type === "drop") handlers.onDrop(p.paths);
    });
  } catch (e) {
    console.warn("drag-drop listener failed", e);
  }
}
