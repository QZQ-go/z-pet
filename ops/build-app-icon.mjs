#!/usr/bin/env node
// 由 app-icon-source.svg 合成打包输入图标 src-tauri/icons/app-icon-1024.png。
//
// 源 SVG 只有线稿，打包输入还需要白色 squircle 底板，而底板必须落在 macOS 图标网格里：
// 1024 画布内底板只占 824，四边各留 100，圆角跨度约 0.258 × 824。2026-10 首次应用图标时
// 按满幅画布合成，Dock 里比邻居大出约 24%，所以这里把网格、圆角跨度和线稿比例都写成
// 可校验的参数，`--check` 与 ops/build-app-icon.test.mjs 会盯着它们。
//
// 只负责应用图标。托盘字形是另一套参数（44px 画布、丢掉两条子路径），沿用
// docs/design/app-icon.md 的记录，不在这里重出。
//
// 用法：
//   node ops/build-app-icon.mjs                 # 写入 app-icon-1024.png
//   node ops/build-app-icon.mjs --check         # 只校验已入库的 PNG 是否符合网格
//   node ops/build-app-icon.mjs --out <path>    # 写到别处（对比预览用）

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url));
const ICON_DIR = resolve(HERE, "../src-tauri/icons");
export const SOURCE_SVG = resolve(ICON_DIR, "app-icon-source.svg");
export const APP_ICON_PNG = resolve(ICON_DIR, "app-icon-1024.png");

export const CANVAS = 1024;
// 底板几何：side 取 macOS 图标网格的 824/1024（四边各留 100），圆角用超椭圆角。
// 指数 2.6 与跨度 0.272 × 边长 是对 Apple 系统图标（Notes / Calculator / Music）实取轮廓的
// 最小二乘拟合结果，逐行平均偏差 0.95px；此前的指数 5 在同样跨度下偏角 27.8px。
export const PLATE = {
  side: 824,
  inset: 100,
  cornerReach: 0.272 * 824,
  cornerExponent: 2.6,
};
// 系统图标实测的圆角观感（都按底板边长归一，可跨尺寸比较）：边缘起点 24.4%、
// 对角切口 9.1%、角区缺失面积 6.83%。校验项按这三个口径卡住。
export const CORNER_REFERENCE = {
  edgeReachOfPlate: 0.244,
  diagonalCutOfPlate: 0.091,
  missingCornerArea: 0.0683,
};
export const INK = {
  longEdgeRatio: 0.66,
};
const SUB_SCANLINES = 16;
const SOLID_MIN = 250 / 255;

/* ---------------------------------------------------------------- 源图形解析 */

export function readSource(svgText = readFileSync(SOURCE_SVG, "utf8")) {
  const paths = [...svgText.matchAll(/<path\s+d="([^"]+)"/g)].map((match) => match[1]);
  if (paths.length !== 1) {
    throw new Error(`app-icon-source.svg 应只有一个 <path>，实际 ${paths.length} 个`);
  }
  const fill = svgText.match(/fill="(#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}))"/);
  if (!fill) throw new Error("app-icon-source.svg 里找不到 fill 颜色");
  const expanded = fill[1].length === 4
    ? fill[1].slice(1).split("").map((digit) => digit + digit).join("")
    : fill[1].slice(1);
  const color = [0, 2, 4].map((offset) => parseInt(expanded.slice(offset, offset + 2), 16));
  return { path: paths[0], color };
}

const TOKEN = /([MmLlCcZzHhVv])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;

/** 解析绝对/相对 M、L、H、V、C、Z；其它命令直接报错，避免静默画错图形。 */
export function parsePathData(d) {
  const subpaths = [];
  let current = null;
  let cursor = { x: 0, y: 0 };
  let start = { x: 0, y: 0 };
  let command = null;
  let params = [];

  const flush = () => {
    if (command === null) return;
    const relative = command === command.toLowerCase();
    const arity = { m: 2, l: 2, h: 1, v: 1, c: 6, z: 0 }[command.toLowerCase()];
    if (arity === undefined) throw new Error(`不支持的路径命令 ${command}`);
    if (arity === 0) {
      if (params.length) throw new Error("Z 命令不接受参数");
      if (current) subpaths.push(current);
      current = null;
      cursor = { ...start };
      return;
    }
    if (params.length % arity !== 0) {
      throw new Error(`${command} 命令的参数个数 ${params.length} 不是 ${arity} 的整数倍`);
    }
    for (let i = 0; i < params.length; i += arity) {
      const args = params.slice(i, i + arity);
      const move = { m: "M", l: "L", h: "H", v: "V", c: "C" }[command.toLowerCase()];
      if (move === "M" || move === "L") {
        const x = relative ? cursor.x + args[0] : args[0];
        const y = relative ? cursor.y + args[1] : args[1];
        cursor = { x, y };
        if (move === "M" && current) subpaths.push(current);
        if (move === "M" || !current) {
          current = [cursor];
          start = { ...cursor };
        } else {
          current.push(cursor);
        }
      } else if (move === "H" || move === "V") {
        const value = relative ? (move === "H" ? cursor.x : cursor.y) + args[0] : args[0];
        cursor = move === "H" ? { x: value, y: cursor.y } : { x: cursor.x, y: value };
        if (!current) {
          current = [cursor];
          start = { ...cursor };
        } else {
          current.push(cursor);
        }
      } else {
        const p0 = { ...cursor };
        const p1 = {
          x: relative ? cursor.x + args[0] : args[0],
          y: relative ? cursor.y + args[1] : args[1],
        };
        const p2 = {
          x: relative ? cursor.x + args[2] : args[2],
          y: relative ? cursor.y + args[3] : args[3],
        };
        const p3 = {
          x: relative ? cursor.x + args[4] : args[4],
          y: relative ? cursor.y + args[5] : args[5],
        };
        if (!current) {
          current = [p0];
          start = { ...p0 };
        }
        flattenCubic(p0, p1, p2, p3, current);
        cursor = p3;
      }
    }
    params = [];
  };

  for (const match of d.matchAll(TOKEN)) {
    if (match[1]) {
      flush();
      command = match[1];
      if (command.toLowerCase() === "z") flush();
    } else {
      params.push(Number(match[2]));
    }
  }
  flush();
  if (current) subpaths.push(current);
  return subpaths;
}

function flattenCubic(p0, p1, p2, p3, out, depth = 0) {
  if (depth >= 16 || isFlatEnough(p0, p1, p2, p3)) {
    out.push(p3);
    return;
  }
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const p01 = mid(p0, p1);
  const p12 = mid(p1, p2);
  const p23 = mid(p2, p3);
  const p012 = mid(p01, p12);
  const p123 = mid(p12, p23);
  const p0123 = mid(p012, p123);
  flattenCubic(p0, p01, p012, p0123, out, depth + 1);
  flattenCubic(p0123, p123, p23, p3, out, depth + 1);
}

function isFlatEnough(p0, p1, p2, p3) {
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const d1 = Math.abs((p1.x - p3.x) * dy - (p1.y - p3.y) * dx);
  const d2 = Math.abs((p2.x - p3.x) * dy - (p2.y - p3.y) * dx);
  const chord = dx * dx + dy * dy;
  if (chord < 1e-12) return true;
  return (d1 + d2) ** 2 <= 0.05 * chord;
}

/* ------------------------------------------------------------------ 光栅化 */

/**
 * 偶奇填充的扫描线光栅化，每个像素行再分 SUB_SCANLINES 条子扫描线做抗锯齿。
 * 返回长度 width × height 的覆盖率数组（0–1）。
 */
export function rasterizeEvenOdd(subpaths, width, height, subScanlines = SUB_SCANLINES) {
  const coverage = new Float64Array(width * height);
  const edges = [];
  for (const subpath of subpaths) {
    for (let i = 0; i < subpath.length; i++) {
      const a = subpath[i];
      const b = subpath[(i + 1) % subpath.length];
      if (a.y !== b.y) edges.push([a.x, a.y, b.x, b.y]);
    }
  }
  const step = 1 / subScanlines;
  const crossings = [];
  for (let y = 0; y < height; y++) {
    const rowBase = y * width;
    for (let s = 0; s < subScanlines; s++) {
      const scanY = y + (s + 0.5) * step;
      crossings.length = 0;
      for (const [x0, y0, x1, y1] of edges) {
        if ((y0 <= scanY && scanY < y1) || (y1 <= scanY && scanY < y0)) {
          crossings.push(x0 + ((scanY - y0) * (x1 - x0)) / (y1 - y0));
        }
      }
      if (crossings.length < 2) continue;
      crossings.sort((a, b) => a - b);
      for (let k = 0; k + 1 < crossings.length; k += 2) {
        let xa = Math.max(crossings[k], 0);
        let xb = Math.min(crossings[k + 1], width);
        if (xb <= xa) continue;
        const first = Math.floor(xa);
        const last = Math.ceil(xb) - 1;
        if (first === last) {
          coverage[rowBase + first] += (xb - xa) * step;
          continue;
        }
        coverage[rowBase + first] += (first + 1 - xa) * step;
        for (let x = first + 1; x < last; x++) coverage[rowBase + x] += step;
        if (last < width) coverage[rowBase + last] += (xb - last) * step;
      }
    }
  }
  for (let i = 0; i < coverage.length; i++) {
    if (coverage[i] > 1) coverage[i] = 1;
  }
  return coverage;
}

function transformSubpaths(subpaths, { scale, dx, dy }) {
  return subpaths.map((subpath) =>
    subpath.map((point) => ({ x: point.x * scale + dx, y: point.y * scale + dy })),
  );
}

export function boundsOf(subpaths) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const subpath of subpaths) {
    for (const point of subpath) {
      if (point.x < minX) minX = point.x;
      if (point.x > maxX) maxX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.y > maxY) maxY = point.y;
    }
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/** 把一组子路径等比缩放后居中放进 size × size 的方框，返回目标画布坐标。 */
export function fitIntoBox(subpaths, box, canvas) {
  const bounds = boundsOf(subpaths);
  const scale = box / Math.max(bounds.width, bounds.height);
  return transformSubpaths(subpaths, {
    scale,
    dx: (canvas - bounds.width * scale) / 2 - bounds.minX * scale,
    dy: (canvas - bounds.height * scale) / 2 - bounds.minY * scale,
  });
}

/* -------------------------------------------------------------- 底板与合成 */

/** 白色底板轮廓：直边 + 四个超椭圆角，角的跨度即 PLATE.cornerReach。 */
export function plateOutline({ side, inset, cornerReach, cornerExponent } = PLATE) {
  const x0 = inset;
  const y0 = inset;
  const x1 = inset + side;
  const y1 = inset + side;
  const steps = 64;
  const corner = (cx, cy, sx, sy) => {
    const centerX = cx + sx * cornerReach;
    const centerY = cy + sy * cornerReach;
    const points = [];
    for (let i = 0; i <= steps; i++) {
      const angle = ((i / steps) * Math.PI) / 2;
      const u = Math.cos(angle) ** (2 / cornerExponent);
      const v = Math.sin(angle) ** (2 / cornerExponent);
      points.push({ x: centerX - sx * cornerReach * u, y: centerY - sy * cornerReach * v });
    }
    return points;
  };
  const reversed = (points) => [...points].reverse();
  return [
    ...corner(x0, y0, 1, 1),
    ...reversed(corner(x1, y0, -1, 1)),
    ...corner(x1, y1, -1, -1),
    ...reversed(corner(x0, y1, 1, -1)),
  ];
}

/** 应用图标：白色底板 + 线稿，线稿长边占画布 INK.longEdgeRatio。 */
export function composeAppIcon({ path, color } = readSource()) {
  const subpaths = parsePathData(path);
  const plate = rasterizeEvenOdd([plateOutline()], CANVAS, CANVAS);
  const ink = rasterizeEvenOdd(
    fitIntoBox(subpaths, INK.longEdgeRatio * CANVAS, CANVAS),
    CANVAS,
    CANVAS,
  );
  const rgba = Buffer.alloc(CANVAS * CANVAS * 4);
  const [ir, ig, ib] = color;
  for (let i = 0; i < plate.length; i++) {
    const plateAlpha = plate[i];
    const inkAlpha = ink[i];
    const alpha = inkAlpha + plateAlpha * (1 - inkAlpha);
    const offset = i * 4;
    if (alpha <= 0) continue;
    const plateWeight = plateAlpha * (1 - inkAlpha);
    rgba[offset] = Math.round((ir * inkAlpha + 255 * plateWeight) / alpha);
    rgba[offset + 1] = Math.round((ig * inkAlpha + 255 * plateWeight) / alpha);
    rgba[offset + 2] = Math.round((ib * inkAlpha + 255 * plateWeight) / alpha);
    rgba[offset + 3] = Math.round(alpha * 255);
  }
  return rgba;
}

/* ----------------------------------------------------------------- PNG 编解码 */

export function encodePng(rgba, width, height) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    const target = y * (stride + 1);
    raw[target] = 1; // Sub 过滤器：底板大面积同色，行内差分后压得更小
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? rgba[rowStart + x - 4] : 0;
      raw[target + 1 + x] = (rgba[rowStart + x] - left) & 0xff;
    }
  }
  const chunk = (type, data) => {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(data.length, 0);
    header.write(type, 4, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])), 0);
    return Buffer.concat([header, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

let crcTable = null;
function crc32(buffer) {
  if (!crcTable) {
    crcTable = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c;
    }
  }
  let crc = -1;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

export function decodePng(buffer) {
  const source = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  const idat = [];
  while (offset < source.length) {
    const length = source.readUInt32BE(offset);
    const type = source.toString("ascii", offset + 4, offset + 8);
    const data = source.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[12] !== 0) throw new Error("只支持 8 位非隔行 PNG");
      colorType = data[9];
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") break;
    offset += 12 + length;
  }
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`不支持的 PNG 颜色类型 ${colorType}`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const data = Buffer.alloc(height * stride);
  let read = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[read++];
    const line = raw.subarray(read, read + stride);
    read += stride;
    const current = data.subarray(y * stride, (y + 1) * stride);
    const previous = y > 0 ? data.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? current[x - channels] : 0;
      const b = previous ? previous[x] : 0;
      const c = previous && x >= channels ? previous[x - channels] : 0;
      let value = line[x];
      switch (filter) {
        case 1: value += a; break;
        case 2: value += b; break;
        case 3: value += (a + b) >> 1; break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          break;
        }
        default: break;
      }
      current[x] = value & 0xff;
    }
  }
  return { width, height, channels, data };
}

/* --------------------------------------------------------------------- 度量 */

function alphaAt(image, x, y) {
  const { channels, data, width } = image;
  if (channels === 4) return data[(y * width + x) * 4 + 3];
  if (channels === 2) return data[(y * width + x) * 2 + 1];
  return 255;
}

function boundsWhere(image, predicate) {
  let minX = image.width;
  let minY = image.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (!predicate(image, x, y)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return {
    left: minX,
    top: minY,
    right: image.width - 1 - maxX,
    bottom: image.height - 1 - maxY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

function rgbAt(image, x, y) {
  const { channels, data, width } = image;
  const offset = (y * width + x) * channels;
  if (channels >= 3) return [data[offset], data[offset + 1], data[offset + 2]];
  return [data[offset], data[offset], data[offset]];
}

/**
 * 量出网格相关的事实：底板包围盒、线稿包围盒，以及三个按底板边长归一的圆角口径。
 * 归一后可与系统图标实测值直接比较，见 CORNER_REFERENCE。
 */
export function measureAppIcon(image) {
  const plate = boundsWhere(image, (img, x, y) => alphaAt(img, x, y) >= SOLID_MIN * 255);
  const ink = boundsWhere(image, (img, x, y) => {
    if (alphaAt(img, x, y) < 200) return false;
    const [r, g, b] = rgbAt(img, x, y);
    return (r + g + b) / 3 < 128;
  });
  const plateSide = plate ? Math.max(plate.width, plate.height) : 0;
  let edgeReach = null;
  let diagonalCut = null;
  let missingCornerArea = null;
  if (plate) {
    for (let x = plate.left; x < image.width; x++) {
      if (alphaAt(image, x, plate.top) >= SOLID_MIN * 255) {
        edgeReach = x - plate.left;
        break;
      }
    }
    for (let d = 0; d < plateSide; d++) {
      if (alphaAt(image, plate.left + d, plate.top + d) >= SOLID_MIN * 255) {
        diagonalCut = Math.SQRT2 * d;
        break;
      }
    }
    const box = Math.round(plateSide * 0.4);
    let missing = 0;
    for (let y = 0; y < box; y++) {
      for (let x = 0; x < box; x++) {
        if (alphaAt(image, plate.left + x, plate.top + y) < SOLID_MIN * 255) missing++;
      }
    }
    missingCornerArea = missing / (box * box);
  }
  const normalized = (value) => (plateSide && value !== null ? +(value / plateSide).toFixed(4) : null);
  const center = rgbAt(image, Math.floor(image.width / 2), Math.floor(image.height / 2));
  return {
    plate,
    plateSide,
    edgeReach,
    edgeReachOfPlate: normalized(edgeReach),
    diagonalCut,
    diagonalCutOfPlate: normalized(diagonalCut),
    missingCornerArea: missingCornerArea === null ? null : +missingCornerArea.toFixed(4),
    ink,
    inkLongEdge: ink ? Math.max(ink.width, ink.height) : 0,
    inkLongEdgeOfCanvas: ink ? +(Math.max(ink.width, ink.height) / image.width).toFixed(4) : null,
    centerHex: `#${center.map((v) => v.toString(16).padStart(2, "0")).join("")}`,
    cornerAlpha: alphaAt(image, 0, 0),
  };
}

export function checkAppIconGeometry(measured) {
  const problems = [];
  const expect = (label, actual, target, tolerance) => {
    if (actual === null || Math.abs(actual - target) > tolerance) {
      problems.push(`${label} 为 ${actual}，期望 ${target} ±${tolerance}`);
    }
  };
  if (!measured.plate || !measured.ink) return ["图标缺少底板或线稿"];
  expect("底板边长", measured.plateSide, PLATE.side, 2);
  expect("底板左边距", measured.plate.left, PLATE.inset, 2);
  expect("底板右边距", measured.plate.right, PLATE.inset, 2);
  expect("底板上边距", measured.plate.top, PLATE.inset, 2);
  expect("底板下边距", measured.plate.bottom, PLATE.inset, 2);
  expect("线稿长边", measured.inkLongEdge, INK.longEdgeRatio * CANVAS, 3);
  expect("线稿左右边距之差", Math.abs(measured.ink.left - measured.ink.right), 0, 1);
  expect("线稿上下边距之差", Math.abs(measured.ink.top - measured.ink.bottom), 0, 1);
  // 圆角按系统图标的三个归一口径卡：偏离任一口径说明底板又变得比邻居更圆或更方。
  expect("圆角边缘起点占比", measured.edgeReachOfPlate, CORNER_REFERENCE.edgeReachOfPlate, 0.02);
  expect("圆角对角切口占比", measured.diagonalCutOfPlate, CORNER_REFERENCE.diagonalCutOfPlate, 0.012);
  expect("圆角角区缺失面积", measured.missingCornerArea, CORNER_REFERENCE.missingCornerArea, 0.02);
  if (measured.centerHex !== "#ffffff") {
    problems.push(`画布中心应为白色底板，实际 ${measured.centerHex}`);
  }
  if (measured.cornerAlpha !== 0) {
    problems.push(`画布角应完全透明，实际 alpha=${measured.cornerAlpha}`);
  }
  return problems;
}

/* --------------------------------------------------------------------- CLI */

function report(label, measured) {
  const ink = measured.ink ?? {};
  console.log(`[${label}]`);
  console.log(
    `  底板 ${measured.plateSide}px，边距 ${measured.plate.left}/${measured.plate.top}/${measured.plate.right}/${measured.plate.bottom}`,
  );
  console.log(
    `  圆角：边缘起点 ${measured.edgeReach}px（${(measured.edgeReachOfPlate * 100).toFixed(1)}%）、`
    + `对角切口 ${measured.diagonalCut.toFixed(0)}px（${(measured.diagonalCutOfPlate * 100).toFixed(1)}%）、`
    + `角区缺失 ${(measured.missingCornerArea * 100).toFixed(2)}%`,
  );
  console.log(
    `  系统图标参照：${(CORNER_REFERENCE.edgeReachOfPlate * 100).toFixed(1)}% / `
    + `${(CORNER_REFERENCE.diagonalCutOfPlate * 100).toFixed(1)}% / `
    + `${(CORNER_REFERENCE.missingCornerArea * 100).toFixed(2)}%`,
  );
  console.log(
    `  线稿 ${ink.width}×${ink.height}，长边占画布 ${(measured.inkLongEdgeOfCanvas * 100).toFixed(1)}%`,
  );
  console.log(`  中心 ${measured.centerHex}，角 alpha ${measured.cornerAlpha}`);
}

function main(argv) {
  const checkOnly = argv.includes("--check");
  const outIndex = argv.indexOf("--out");
  const outPath = outIndex >= 0 ? resolve(argv[outIndex + 1]) : APP_ICON_PNG;

  if (checkOnly) {
    const measured = measureAppIcon(decodePng(readFileSync(outPath)));
    report(outPath, measured);
    const problems = checkAppIconGeometry(measured);
    if (problems.length) {
      console.error(`图标网格校验失败：\n  - ${problems.join("\n  - ")}`);
      process.exitCode = 1;
      return;
    }
    console.log("图标网格校验通过。");
    return;
  }

  writeFileSync(outPath, encodePng(composeAppIcon(readSource()), CANVAS, CANVAS));
  report(outPath, measureAppIcon(decodePng(readFileSync(outPath))));
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2));
}
