// 已入库 Windows 安装向导美术资产的结构与设计锚点校验，以及纯 Node 编码管线的单元守卫。
// 像素锚点只卡设计源里的固定色（侧栏渐变起止、页眉白底），
// 不逐字节锁定渲染结果——文字与线稿的抗锯齿随渲染机字体环境略有差异属正常。

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  INSTALLER_DIR,
  PARTS,
  checkArtwork,
  decodePng,
  encodeBmp24,
  encodePart,
  parseBmp,
  readPixel,
  resizeAreaAverage,
} from "./build-installer-artwork.mjs";

/** 把 RGBA 像素编成 8 位 PNG；第 n 行用第 n 种行过滤器，五种全走一遍。 */
function encodePng(width, height, rgba) {
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const stride = width * 4;
  const filtered = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    filtered[y * (stride + 1)] = y % 5;
    for (let i = 0; i < stride; i += 1) {
      const at = y * stride + i;
      const left = i >= 4 ? rgba[at - 4] : 0;
      const up = y > 0 ? rgba[at - stride] : 0;
      const upperLeft = i >= 4 && y > 0 ? rgba[at - stride - 4] : 0;
      const estimate = left + up - upperLeft;
      const dl = Math.abs(estimate - left);
      const du = Math.abs(estimate - up);
      const dul = Math.abs(estimate - upperLeft);
      const predictors = [
        0,
        left,
        up,
        (left + up) >> 1,
        dl <= du && dl <= dul ? left : du <= dul ? up : upperLeft,
      ];
      filtered[y * (stride + 1) + 1 + i] = (rgba[at] - predictors[y % 5]) & 0xff;
    }
  }
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(filtered)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("windows installer artwork", () => {
  for (const part of PARTS) {
    it(`${part.file} 符合 NSIS 约定尺寸与经典 BMP 格式`, () => {
      const buf = readFileSync(join(INSTALLER_DIR, part.file));
      expect(() => checkArtwork(buf, part)).not.toThrow();
      const parsed = parseBmp(buf);
      expect(parsed.height).toBe(part.height); // 正值 = bottom-up
      expect(parsed.bpp).toBe(24);
    });
  }

  it("decodePng 还原五种行过滤器，并把半透明像素按白底合成", () => {
    const width = 2;
    const height = 5;
    const rgba = Buffer.from(Array.from({ length: width * height * 4 }, (_, i) => (i * 97 + 11) % 256));
    rgba.set([0, 0, 0, 128], 0); // 左上角：半透明黑，合成后应为 127 灰
    const decoded = decodePng(encodePng(width, height, rgba));
    expect([decoded.width, decoded.height]).toEqual([width, height]);
    expect([...decoded.data.subarray(0, 3)]).toEqual([127, 127, 127]);
    for (let i = 4; i < rgba.length; i += 4) {
      const alpha = rgba[i + 3];
      const expected = [0, 1, 2].map((c) => Math.round((rgba[i + c] * alpha + 255 * (255 - alpha)) / 255));
      const o = (i / 4) * 3;
      expect([...decoded.data.subarray(o, o + 3)]).toEqual(expected);
    }
    expect(() => decodePng(Buffer.from("not a png"))).toThrow(/PNG/);
  });

  it("resizeAreaAverage 按覆盖面积加权，拒绝放大", () => {
    // 2x2 → 1x1：四等分均值。
    const quad = { width: 2, height: 2, data: Buffer.from([0, 0, 0, 100, 0, 0, 0, 200, 0, 0, 0, 40]) };
    expect([...resizeAreaAverage(quad, 1, 1).data]).toEqual([25, 50, 10]);
    // 3x2 → 2x1：左侧目标像素覆盖 1.5 个源像素宽，权重 1 : 0.5。
    const strip = {
      width: 3,
      height: 2,
      data: Buffer.from([60, 0, 0, 0, 0, 0, 0, 0, 0, 60, 0, 0, 0, 0, 0, 0, 0, 0]),
    };
    expect([...resizeAreaAverage(strip, 2, 1).data]).toEqual([40, 0, 0, 0, 0, 0]);
    expect(() => resizeAreaAverage(quad, 4, 4)).toThrow(/小于目标/);
  });

  it("encodeBmp24 写出 bottom-up 24bpp 与行对齐填充", () => {
    // 3x2：每行 9 字节，对齐到 12；左上角红、右下角蓝。
    const bmp = encodeBmp24({
      width: 3,
      height: 2,
      data: Buffer.from([255, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0, 0, 255]),
    });
    const parsed = parseBmp(bmp);
    expect([parsed.width, parsed.height, parsed.rowSize, parsed.imageSize]).toEqual([3, 2, 12, 24]);
    expect(bmp.length).toBe(54 + 24);
    expect([bmp.readUInt16LE(26), bmp.readUInt16LE(28), bmp.readUInt32LE(30)]).toEqual([1, 24, 0]);
    expect(readPixel(bmp, parsed, 0, 0)).toEqual({ r: 255, g: 0, b: 0 });
    expect(readPixel(bmp, parsed, 2, 1)).toEqual({ r: 0, g: 0, b: 255 });
    // 文件里最先存放的是图像最底行（BGR），行尾填充为 0。
    expect([...bmp.subarray(54, 66)]).toEqual([9, 8, 7, 12, 11, 10, 255, 0, 0, 0, 0, 0]);
  });

  it("encodePart 把 2x 截图缩成目标尺寸的经典 BMP", () => {
    // 6x4 RGBA 截图：四个 3x2 象限纯色，缩到 3x2 后应一一对应。
    const quadrants = [
      [200, 0, 0],
      [0, 200, 0],
      [0, 0, 200],
      [240, 240, 0],
    ];
    const rgba = Buffer.alloc(6 * 4 * 4);
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 6; x += 1) {
        rgba.set([...quadrants[(y < 2 ? 0 : 2) + (x < 3 ? 0 : 1)], 255], (y * 6 + x) * 4);
      }
    }
    const part = { part: "sample", width: 3, height: 2 };
    const bmp = encodePart(part, encodePng(6, 4, rgba));
    const parsed = parseBmp(bmp);
    expect([parsed.width, parsed.height]).toEqual([3, 2]);
    expect(readPixel(bmp, parsed, 0, 0)).toEqual({ r: 200, g: 0, b: 0 });
    expect(readPixel(bmp, parsed, 2, 0)).toEqual({ r: 0, g: 200, b: 0 });
    expect(readPixel(bmp, parsed, 0, 1)).toEqual({ r: 0, g: 0, b: 200 });
    expect(readPixel(bmp, parsed, 2, 1)).toEqual({ r: 240, g: 240, b: 0 });
  });
});
