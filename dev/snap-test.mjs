// 吸附计算纯函数测试：node --experimental-strip-types dev/snap-test.mjs
import { computeSnap } from "../src/snap.ts";

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL  " + msg);
  console.log("  ok  " + msg);
}

const screen = { x: 0, y: 0, w: 1920, h: 1080 };
const other = { x: 400, y: 300, w: 300, h: 200 };

// 左边距屏幕 5px，阈值 8 → 左边吸到 0
let r = computeSnap({ x: 5, y: 200, w: 280, h: 300 }, [screen], 8);
assert(r.dx === -5 && r.guideX === 0, "左边距屏幕 5px 吸到 0");
assert(r.dy === 0 && r.guideY === null, "垂直方向不动");

// 右边距屏幕右缘 6px → 盒子右边缘对齐屏幕右缘
r = computeSnap({ x: 1920 - 280 - 6, y: 200, w: 280, h: 300 }, [screen], 8);
assert(r.dx === 6 && r.guideX === 1920, "右边贴屏幕右缘");

// 超出阈值不吸
r = computeSnap({ x: 20, y: 200, w: 280, h: 300 }, [screen], 8);
assert(r.dx === 0 && r.guideX === null, "超过 8px 不吸附");

// 与另一个盒子的左边对齐（当前左边 396，差 4）
r = computeSnap({ x: 396, y: 200, w: 280, h: 300 }, [other], 8);
assert(r.dx === 4 && r.guideX === 400, "与另一个盒子左边对齐");

// 上边贴另一个盒子下边（other 底边 500，盒子上边 505 → 差 -5）
r = computeSnap({ x: 700, y: 505, w: 280, h: 300 }, [other], 8);
assert(r.dy === -5 && r.guideY === 500, "上边贴另一个盒子底边");

// 下边贴屏幕下边（高 300，y = 1080-300-3 → 下边差 3）
r = computeSnap({ x: 800, y: 1080 - 300 - 3, w: 280, h: 300 }, [screen], 8);
assert(r.dy === 3 && r.guideY === 1080, "下边贴屏幕下缘");

// 多个参照同时吸附
r = computeSnap({ x: 3, y: 1080 - 300 + 4, w: 280, h: 300 }, [screen, other], 8);
assert(r.dx === -3 && r.dy === -4, "水平与垂直同时吸附");

// 取更近的一条
r = computeSnap({ x: 2, y: 0, w: 280, h: 300 }, [{ x: 0, y: 0, w: 2000, h: 100 }, screen], 8);
assert(r.dx === -2, "多目标时取最近的吸附");

console.log("snap 计算全部通过");
