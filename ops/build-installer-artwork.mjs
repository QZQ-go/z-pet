#!/usr/bin/env node
// 渲染 Windows NSIS 安装向导的美术资产（sidebar.bmp / header.bmp）。
//
// 设计源是 src-tauri/windows/installer/artwork.html（设计约束见文件头注释）。渲染管线：
// Chromium 无头截图（2x 设备像素，保证文字与线稿的 downsampling 抗锯齿）→ sips 缩放到
// NSIS 约定尺寸并编码 BMP → 规范化 bottom-up 行序与 biSizeImage（sips 会写成 top-down
// 负高度，且 biSizeImage 不含行对齐填充；Windows 侧加载虽然宽容，入库产物仍按经典格式）。
//
// BMP 是入库产物，构建 Windows 安装包不需要重跑本脚本；只有改设计时才需要在本机重出。
// 渲染依赖 macOS 的 sips 与一个 Chromium（Playwright 缓存或系统 Chrome），可用环境变量
// ZPET_ARTWORK_CHROME 指定可执行文件路径覆盖自动探测。
//
// 用法：
//   node ops/build-installer-artwork.mjs              # 重出 src-tauri/windows/installer/*.bmp
//   node ops/build-installer-artwork.mjs --check      # 只校验已入库 BMP 的结构与品牌锚点
//   node ops/build-installer-artwork.mjs --out <dir>  # 渲染到别处（对比预览用，保留中间 PNG）

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..");
export const INSTALLER_DIR = join(REPO_ROOT, "src-tauri/windows/installer");
export const ARTWORK_HTML = join(INSTALLER_DIR, "artwork.html");

// NSIS MUI2 约定尺寸；文件名与 src-tauri/tauri.windows.conf.json 的 nsis 配置对应。
export const PARTS = [
  { part: "sidebar", file: "sidebar.bmp", width: 164, height: 314 },
  { part: "header", file: "header.bmp", width: 150, height: 57 },
];

const RENDER_SCALE = 2;

/* ---------------------------------------------------------------- BMP 工具 */

/** 解析未压缩 24bpp BMP；返回的几何量带符号 height（负值 = top-down 行序）。 */
export function parseBmp(buf) {
  if (buf.toString("latin1", 0, 2) !== "BM") throw new Error("不是 BMP 文件（缺 BM 头）");
  const dataOffset = buf.readUInt32LE(10);
  const headerSize = buf.readUInt32LE(14);
  if (headerSize !== 40) throw new Error(`不支持的 DIB 头大小 ${headerSize}（期望 BITMAPINFOHEADER 40）`);
  const width = buf.readInt32LE(18);
  const height = buf.readInt32LE(22);
  const bpp = buf.readUInt16LE(28);
  const compression = buf.readUInt32LE(30);
  if (bpp !== 24 || compression !== 0) {
    throw new Error(`只接受未压缩 24bpp BMP，实际 ${bpp}bpp / 压缩 ${compression}`);
  }
  const rowSize = Math.ceil((width * bpp) / 32) * 4;
  return { dataOffset, width, height, bpp, compression, imageSize: buf.readUInt32LE(34), rowSize };
}

/** 读取像素，x / y 以图像左上角为原点；返回 { r, g, b }。 */
export function readPixel(buf, parsed, x, y) {
  const absHeight = Math.abs(parsed.height);
  if (x < 0 || x >= parsed.width || y < 0 || y >= absHeight) {
    throw new Error(`像素坐标越界 (${x}, ${y})`);
  }
  const row = parsed.height > 0 ? absHeight - 1 - y : y;
  const offset = parsed.dataOffset + row * parsed.rowSize + x * 3;
  return { b: buf[offset], g: buf[offset + 1], r: buf[offset + 2] };
}

/**
 * 把 top-down（负高度）BMP 翻转为经典 bottom-up 行序，并把 biSizeImage 修正为
 * 含行对齐填充的字节数。已是 bottom-up 时返回 null 表示无需改动。
 */
export function normalizeBmpBottomUp(buf) {
  const parsed = parseBmp(buf);
  if (parsed.height > 0) return null;
  const absHeight = -parsed.height;
  const { rowSize, dataOffset } = parsed;
  if (buf.length < dataOffset + rowSize * absHeight) {
    throw new Error(`像素区不足 ${rowSize * absHeight} 字节，文件可能被截断`);
  }
  const pixels = buf.subarray(dataOffset, dataOffset + rowSize * absHeight);
  const flipped = Buffer.allocUnsafe(pixels.length);
  for (let y = 0; y < absHeight; y += 1) {
    pixels.copy(flipped, (absHeight - 1 - y) * rowSize, y * rowSize, (y + 1) * rowSize);
  }
  const out = Buffer.concat([buf.subarray(0, dataOffset), flipped]);
  out.writeInt32LE(absHeight, 22);
  out.writeUInt32LE(rowSize * absHeight, 34);
  return out;
}

/* ------------------------------------------------------------ Chromium 渲染 */

/** 依次尝试：环境变量覆盖 → Playwright 缓存（取构建号最高者）→ 系统 Chrome。 */
export function findChrome(envOverride = process.env.ZPET_ARTWORK_CHROME, home = homedir()) {
  if (envOverride) {
    if (!existsSync(envOverride)) throw new Error(`ZPET_ARTWORK_CHROME 不存在：${envOverride}`);
    return envOverride;
  }
  const cache = join(home, "Library/Caches/ms-playwright");
  const candidates = [];
  if (existsSync(cache)) {
    for (const dir of readdirSync(cache)) {
      const match = dir.match(/^chromium-(\d+)$/);
      if (!match) continue;
      for (const sub of ["chrome-mac-arm64", "chrome-mac"]) {
        candidates.push({
          build: Number(match[1]),
          bin: join(cache, dir, sub, "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"),
        });
      }
    }
  }
  const usable = candidates
    .filter((candidate) => existsSync(candidate.bin))
    .sort((a, b) => b.build - a.build);
  if (usable.length > 0) return usable[0].bin;
  const systemChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (existsSync(systemChrome)) return systemChrome;
  throw new Error("找不到 Chromium；请安装 Chrome / Playwright 浏览器，或用 ZPET_ARTWORK_CHROME 指定");
}

/** 无头渲染一个画板并返回 2x PNG 的路径。 */
function renderPart(chrome, part, workDir) {
  const png2x = join(workDir, `${part.part}-2x.png`);
  const url = `${pathToFileURL(ARTWORK_HTML).href}?part=${part.part}`;
  execFileSync(chrome, [
    "--headless",
    "--disable-gpu",
    "--hide-scrollbars",
    `--force-device-scale-factor=${RENDER_SCALE}`,
    `--window-size=${part.width},${part.height}`,
    "--virtual-time-budget=3000",
    `--screenshot=${png2x}`,
    url,
  ], { stdio: ["ignore", "pipe", "inherit"] });
  return png2x;
}

/** sips 缩放并编码 BMP，随后规范化行序；中间 PNG 留在临时目录，只把 BMP 落到输出目录。 */
function encodeBmp(part, png2x, workDir, outDir) {
  const png1x = join(workDir, `${part.part}.png`);
  const bmp = join(outDir, part.file);
  execFileSync("sips", ["-z", String(part.height), String(part.width), png2x, "--out", png1x], { stdio: "pipe" });
  execFileSync("sips", ["-s", "format", "bmp", png1x, "--out", bmp], { stdio: "pipe" });
  const normalized = normalizeBmpBottomUp(readFileSync(bmp));
  if (normalized) writeFileSync(bmp, normalized);
  return bmp;
}

/* ------------------------------------------------------------------ 校验 */

function expectPixel(buf, parsed, x, y, expected, tolerance) {
  const actual = readPixel(buf, parsed, x, y);
  for (const channel of ["r", "g", "b"]) {
    const delta = Math.abs(actual[channel] - expected[channel]);
    if (delta > tolerance) {
      throw new Error(`像素 (${x}, ${y}) 期望 ${JSON.stringify(expected)}±${tolerance}，实际 ${JSON.stringify(actual)}`);
    }
  }
}

/** 结构与品牌锚点校验；像素锚点给少量容差，不逐字节锁定渲染结果。 */
export function checkArtwork(buf, part) {
  const parsed = parseBmp(buf);
  if (parsed.width !== part.width || parsed.height !== part.height) {
    throw new Error(`尺寸应为 ${part.width}x${part.height}（bottom-up），实际 ${parsed.width}x${parsed.height}`);
  }
  const expectedLength = parsed.dataOffset + parsed.rowSize * part.height;
  if (buf.length !== expectedLength) {
    throw new Error(`文件长度应为 ${expectedLength} 字节，实际 ${buf.length}`);
  }
  if (part.part === "sidebar") {
    expectPixel(buf, parsed, 2, 2, { r: 0xfc, g: 0xfd, b: 0xfd }, 4); // 顶部渐变起点
    expectPixel(buf, parsed, 82, 312, { r: 0x17, g: 0x7d, b: 0x73 }, 6); // 品牌基线（避开顶缘抗锯齿行）
  } else {
    expectPixel(buf, parsed, 2, 2, { r: 0xff, g: 0xff, b: 0xff }, 2);
    expectPixel(buf, parsed, 147, 54, { r: 0xff, g: 0xff, b: 0xff }, 2);
  }
}

/* ------------------------------------------------------------------ 入口 */

function parseArgs(argv) {
  const args = { check: false, out: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--check") args.check = true;
    else if (argv[i] === "--out") {
      args.out = argv[i + 1];
      i += 1;
    } else {
      throw new Error(`未知参数：${argv[i]}`);
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (process.platform !== "darwin" && !args.check) {
    throw new Error("渲染依赖 macOS 的 sips；Windows 构建直接使用已入库的 BMP，不需要重跑");
  }

  if (args.check) {
    for (const part of PARTS) {
      checkArtwork(readFileSync(join(INSTALLER_DIR, part.file)), part);
      console.log(`ok ${part.file}`);
    }
    return;
  }

  const outDir = args.out ? resolve(args.out) : INSTALLER_DIR;
  mkdirSync(outDir, { recursive: true });
  const chrome = findChrome();
  const workDir = mkdtempSync(join(tmpdir(), "zpet-installer-artwork-"));
  try {
    for (const part of PARTS) {
      const png2x = renderPart(chrome, part, workDir);
      const bmp = encodeBmp(part, png2x, workDir, outDir);
      console.log(`ok ${part.file} -> ${bmp}`);
      if (args.out) {
        // 预览模式下保留 2x 原图，便于检查抗锯齿前的设计细节。
        execFileSync("cp", [png2x, join(outDir, `${part.part}-2x.png`)]);
      }
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`build-installer-artwork: ${error.message}`);
    process.exit(1);
  }
}
