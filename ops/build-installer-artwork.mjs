#!/usr/bin/env node
// 渲染 Windows NSIS 安装向导的美术资产（sidebar.bmp / header.bmp）。
//
// 设计源是 src-tauri/windows/installer/artwork.html（设计约束见文件头注释）。渲染管线：
// Chromium 无头截图（2x 设备像素，保证文字与线稿的 downsampling 抗锯齿）→ 纯 Node 解码 PNG、
// 面积平均缩放到 NSIS 约定尺寸、编码 24bpp bottom-up BMP（biSizeImage 含行对齐填充）。
// 不依赖平台图像工具，macOS 与 Windows 走同一条路径。
//
// BMP 是入库产物，构建 Windows 安装包不需要重跑本脚本；只有改设计时才需要重出。
// 渲染只依赖一个 Chromium，自动探测 Playwright 缓存或系统 Chrome / Edge，
// ZPET_ARTWORK_CHROME 可指定可执行文件覆盖。字标取设计源字体栈里渲染机装有的第一款字体，
// 含文字的画板（页眉）字形会随渲染机变化：入库 header.bmp 出自 macOS，换机重出前先对比预览。
//
// 用法：
//   node ops/build-installer-artwork.mjs                 # 重出 src-tauri/windows/installer/*.bmp
//   node ops/build-installer-artwork.mjs --part sidebar  # 只重出指定画板
//   node ops/build-installer-artwork.mjs --check         # 只校验已入库 BMP 的结构与设计锚点
//   node ops/build-installer-artwork.mjs --out <dir>     # 渲染到别处（对比预览用，保留中间 PNG）

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";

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
const PNG_SIGNATURE = "89504e470d0a1a0a";
// PNG 颜色类型 → 每像素通道数（不含调色板，Chromium 截图不会产出）。
const PNG_CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 };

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

/** 把 RGB 像素（左上角原点、每像素 3 字节）编码为经典 24bpp bottom-up BMP。 */
export function encodeBmp24(image) {
  const { width, height, data } = image;
  const dataOffset = 54;
  const rowSize = Math.ceil((width * 24) / 32) * 4;
  const imageSize = rowSize * height;
  const buf = Buffer.alloc(dataOffset + imageSize);
  buf.write("BM", 0, "latin1");
  buf.writeUInt32LE(buf.length, 2);
  buf.writeUInt32LE(dataOffset, 10);
  buf.writeUInt32LE(40, 14); // BITMAPINFOHEADER
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22); // 正值 = bottom-up
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(imageSize, 34);
  for (let y = 0; y < height; y += 1) {
    const src = (height - 1 - y) * width * 3;
    const row = dataOffset + y * rowSize;
    for (let x = 0; x < width * 3; x += 3) {
      buf[row + x] = data[src + x + 2];
      buf[row + x + 1] = data[src + x + 1];
      buf[row + x + 2] = data[src + x];
    }
  }
  return buf;
}

/* ------------------------------------------------------------- PNG → RGB */

/**
 * 解码 8 位非隔行 PNG 为不透明 RGB（左上角原点、每像素 3 字节）；
 * 带透明通道的像素按白底合成，与 Chromium 截图的页面底色一致。
 */
export function decodePng(buf) {
  if (buf.subarray(0, 8).toString("hex") !== PNG_SIGNATURE) throw new Error("不是 PNG 文件（签名不符）");
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat = [];
  for (let offset = 8; offset + 12 <= buf.length; ) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString("latin1", offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      if (data[8] !== 8 || data[12] !== 0) {
        throw new Error(`只接受 8 位非隔行 PNG，实际 ${data[8]} 位 / interlace ${data[12]}`);
      }
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      channels = PNG_CHANNELS[data[9]];
      if (!channels) throw new Error(`不支持的 PNG 颜色类型 ${data[9]}`);
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + length;
  }
  if (!width || !height) throw new Error("PNG 缺少 IHDR");

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length !== (stride + 1) * height) {
    throw new Error(`PNG 像素数据长度 ${raw.length} 与 ${width}x${height}x${channels} 不符`);
  }
  // 逐行反滤波；Sub / Average / Paeth 依赖同一行已还原的左邻像素，所以直接写回 samples。
  const samples = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const row = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? samples[row + x - channels] : 0;
      const up = y > 0 ? samples[row - stride + x] : 0;
      const upperLeft = x >= channels && y > 0 ? samples[row - stride + x - channels] : 0;
      let value = raw[y * (stride + 1) + 1 + x];
      if (filter === 1) {
        value += left;
      } else if (filter === 2) {
        value += up;
      } else if (filter === 3) {
        value += (left + up) >> 1;
      } else if (filter === 4) {
        const estimate = left + up - upperLeft;
        const dl = Math.abs(estimate - left);
        const du = Math.abs(estimate - up);
        const dul = Math.abs(estimate - upperLeft);
        value += dl <= du && dl <= dul ? left : du <= dul ? up : upperLeft;
      } else if (filter !== 0) {
        throw new Error(`不支持的 PNG 行过滤器 ${filter}`);
      }
      samples[row + x] = value & 0xff;
    }
  }

  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0, o = 0; i < samples.length; i += channels, o += 3) {
    const alpha = channels === 4 ? samples[i + 3] : channels === 2 ? samples[i + 1] : 255;
    for (let c = 0; c < 3; c += 1) {
      const channel = channels >= 3 ? samples[i + c] : samples[i];
      rgb[o + c] = alpha === 255 ? channel : Math.round((channel * alpha + 255 * (255 - alpha)) / 255);
    }
  }
  return { width, height, data: rgb };
}

/**
 * 面积平均缩小到 dstWidth x dstHeight：每个目标像素取覆盖到的源像素按面积加权，
 * 2x 截图缩到 1x 时即 2x2 盒式滤波。目标大于源图时报错——说明截图的设备像素比低于预期。
 */
export function resizeAreaAverage(image, dstWidth, dstHeight) {
  const { width: srcWidth, height: srcHeight, data } = image;
  if (dstWidth > srcWidth || dstHeight > srcHeight) {
    throw new Error(`截图 ${srcWidth}x${srcHeight} 小于目标 ${dstWidth}x${dstHeight}，无法面积平均缩小`);
  }
  const out = Buffer.alloc(dstWidth * dstHeight * 3);
  for (let y = 0; y < dstHeight; y += 1) {
    const top = (y * srcHeight) / dstHeight;
    const bottom = ((y + 1) * srcHeight) / dstHeight;
    for (let x = 0; x < dstWidth; x += 1) {
      const left = (x * srcWidth) / dstWidth;
      const right = ((x + 1) * srcWidth) / dstWidth;
      let r = 0;
      let g = 0;
      let b = 0;
      let weight = 0;
      for (let sy = Math.floor(top); sy < bottom; sy += 1) {
        const rowWeight = Math.min(bottom, sy + 1) - Math.max(top, sy);
        for (let sx = Math.floor(left); sx < right; sx += 1) {
          const w = rowWeight * (Math.min(right, sx + 1) - Math.max(left, sx));
          const i = (sy * srcWidth + sx) * 3;
          r += data[i] * w;
          g += data[i + 1] * w;
          b += data[i + 2] * w;
          weight += w;
        }
      }
      const o = (y * dstWidth + x) * 3;
      out[o] = Math.round(r / weight);
      out[o + 1] = Math.round(g / weight);
      out[o + 2] = Math.round(b / weight);
    }
  }
  return { width: dstWidth, height: dstHeight, data: out };
}

/* ------------------------------------------------------------ Chromium 渲染 */

/** 依次尝试：环境变量覆盖 → Playwright 缓存（取构建号最高者）→ 系统 Chrome / Edge。 */
export function findChrome(envOverride = process.env.ZPET_ARTWORK_CHROME, home = homedir()) {
  if (envOverride) {
    if (!existsSync(envOverride)) throw new Error(`ZPET_ARTWORK_CHROME 不存在：${envOverride}`);
    return envOverride;
  }
  const onWindows = process.platform === "win32";
  const localAppData = process.env.LOCALAPPDATA || join(home, "AppData", "Local");
  const cache = onWindows ? join(localAppData, "ms-playwright") : join(home, "Library/Caches/ms-playwright");
  const cacheLayouts = onWindows
    ? [["chrome-win64", "chrome.exe"], ["chrome-win", "chrome.exe"]]
    : [
        ["chrome-mac-arm64", "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"],
        ["chrome-mac", "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"],
      ];
  const candidates = [];
  if (existsSync(cache)) {
    for (const dir of readdirSync(cache)) {
      const match = dir.match(/^chromium-(\d+)$/);
      if (!match) continue;
      for (const [folder, bin] of cacheLayouts) {
        candidates.push({ build: Number(match[1]), bin: join(cache, dir, folder, bin) });
      }
    }
  }
  const usable = candidates
    .filter((candidate) => existsSync(candidate.bin))
    .sort((a, b) => b.build - a.build);
  if (usable.length > 0) return usable[0].bin;

  let system;
  if (onWindows) {
    const programFiles = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"]].filter(Boolean);
    system = [
      join(localAppData, "Google/Chrome/Application/chrome.exe"),
      ...programFiles.flatMap((root) => [
        join(root, "Google/Chrome/Application/chrome.exe"),
        join(root, "Microsoft/Edge/Application/msedge.exe"),
      ]),
    ];
  } else {
    system = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
  }
  const found = system.find((bin) => existsSync(bin));
  if (found) return found;
  throw new Error("找不到 Chromium；请安装 Chrome / Playwright 浏览器，或用 ZPET_ARTWORK_CHROME 指定");
}

/** 无头渲染一个画板并返回 2x PNG 的路径；独立 profile 避免接管正在运行的同名浏览器。 */
function renderPart(chrome, part, workDir) {
  const png2x = join(workDir, `${part.part}-2x.png`);
  const url = `${pathToFileURL(ARTWORK_HTML).href}?part=${part.part}`;
  execFileSync(chrome, [
    "--headless",
    "--disable-gpu",
    "--hide-scrollbars",
    `--user-data-dir=${join(workDir, "chrome-profile")}`,
    `--force-device-scale-factor=${RENDER_SCALE}`,
    `--window-size=${part.width},${part.height}`,
    "--virtual-time-budget=3000",
    `--screenshot=${png2x}`,
    url,
  ], { stdio: ["ignore", "pipe", "inherit"] });
  return png2x;
}

/** 2x 截图解码 → 面积平均缩放 → BMP 编码，得到直接可入库的字节。 */
export function encodePart(part, png) {
  const shot = decodePng(png);
  return encodeBmp24(resizeAreaAverage(shot, part.width, part.height));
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

/** 结构与设计锚点校验；像素锚点给少量容差，不逐字节锁定渲染结果。 */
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
    expectPixel(buf, parsed, 2, 2, { r: 0xfc, g: 0xfd, b: 0xfd }, 4); // 渐变起点
    expectPixel(buf, parsed, 2, 312, { r: 0xed, g: 0xf3, b: 0xf1 }, 6); // 渐变终点（侧栏底部不再有基线）
  } else {
    expectPixel(buf, parsed, 2, 2, { r: 0xff, g: 0xff, b: 0xff }, 2);
    expectPixel(buf, parsed, 147, 54, { r: 0xff, g: 0xff, b: 0xff }, 2);
  }
}

/* ------------------------------------------------------------------ 入口 */

function parseArgs(argv) {
  const args = { check: false, out: null, part: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--check") args.check = true;
    else if (argv[i] === "--out" || argv[i] === "--part") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) throw new Error(`${argv[i]} 缺少参数值`);
      if (argv[i] === "--out") args.out = value;
      else args.part = value;
      i += 1;
    } else {
      throw new Error(`未知参数：${argv[i]}`);
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const parts = args.part ? PARTS.filter((item) => item.part === args.part) : PARTS;
  if (parts.length === 0) {
    throw new Error(`未知画板：${args.part}（可选 ${PARTS.map((item) => item.part).join("、")}）`);
  }

  if (args.check) {
    for (const part of PARTS) {
      checkArtwork(readFileSync(join(INSTALLER_DIR, part.file)), part);
      console.log(`ok ${part.file}`);
    }
    return;
  }

  if (process.platform !== "darwin" && process.platform !== "win32") {
    throw new Error(`渲染只支持 macOS 与 Windows，当前 ${process.platform}`);
  }
  if (process.platform !== "darwin" && !args.out && parts.some((item) => item.part === "header")) {
    console.warn("注意：页眉字标字形随渲染机字体变化，入库 header.bmp 出自 macOS；只改侧栏请加 --part sidebar，或先用 --out 对比预览");
  }

  const outDir = args.out ? resolve(args.out) : INSTALLER_DIR;
  mkdirSync(outDir, { recursive: true });
  const chrome = findChrome();
  const workDir = mkdtempSync(join(tmpdir(), "zpet-installer-artwork-"));
  try {
    for (const part of parts) {
      const png2x = renderPart(chrome, part, workDir);
      const bmp = join(outDir, part.file);
      writeFileSync(bmp, encodePart(part, readFileSync(png2x)));
      console.log(`ok ${part.file} -> ${bmp}`);
      if (args.out) {
        // 预览模式下保留 2x 原图，便于检查抗锯齿前的设计细节。
        copyFileSync(png2x, join(outDir, `${part.part}-2x.png`));
      }
    }
  } finally {
    // Chrome 的子进程可能晚于主进程退出，Windows 上给文件锁一点释放时间。
    rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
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
