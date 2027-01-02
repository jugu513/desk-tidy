export interface SnapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SnapResult {
  dx: number;
  dy: number;
  guideX: number | null;
  guideY: number | null;
}

/**
 * 计算盒子与参照物（屏幕、其他盒子）的吸附偏移。
 * 盒子的任意一条边靠近参照物的任意一条边（阈值内）就吸附，取最近的那条。
 * threshold 与 rect 同单位；返回需要的位移和吸附到的参考线位置（屏幕坐标）。
 */
export function computeSnap(rect: SnapRect, targets: SnapRect[], threshold: number): SnapResult {
  let dx = 0;
  let dy = 0;
  let guideX: number | null = null;
  let guideY: number | null = null;
  let bestX = threshold + 1;
  let bestY = threshold + 1;
  const rx = [rect.x, rect.x + rect.w];
  const ry = [rect.y, rect.y + rect.h];
  for (const t of targets) {
    const tx = [t.x, t.x + t.w];
    const ty = [t.y, t.y + t.h];
    for (const re of rx) {
      for (const te of tx) {
        const d = te - re;
        const ad = Math.abs(d);
        if (ad <= threshold && ad < bestX) {
          bestX = ad;
          dx = d;
          guideX = te;
        }
      }
    }
    for (const re of ry) {
      for (const te of ty) {
        const d = te - re;
        const ad = Math.abs(d);
        if (ad <= threshold && ad < bestY) {
          bestY = ad;
          dy = d;
          guideY = te;
        }
      }
    }
  }
  return { dx, dy, guideX, guideY };
}
