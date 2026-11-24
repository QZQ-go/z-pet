// 已入库 Windows 安装向导美术资产的结构与品牌锚点校验。
// 像素锚点只卡设计源里的固定色（渐变起点、品牌基线、页眉白底），
// 不逐字节锁定渲染结果——文字与线稿的抗锯齿随渲染机字体环境略有差异属正常。

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  INSTALLER_DIR,
  PARTS,
  checkArtwork,
  normalizeBmpBottomUp,
  parseBmp,
  readPixel,
} from "./build-installer-artwork.mjs";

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

  it("normalizeBmpBottomUp 翻转行序并修正 biSizeImage", () => {
    // 2x2 / 24bpp：行宽 6 字节，对齐到 8；构造 top-down（负高度）样本。
    const width = 2;
    const height = 2;
    const rowSize = 8;
    const dataOffset = 54;
    const buf = Buffer.alloc(dataOffset + rowSize * height);
    buf.write("BM", 0, "latin1");
    buf.writeUInt32LE(buf.length, 2);
    buf.writeUInt32LE(dataOffset, 10);
    buf.writeUInt32LE(40, 14);
    buf.writeInt32LE(width, 18);
    buf.writeInt32LE(-height, 22);
    buf.writeUInt16LE(1, 26);
    buf.writeUInt16LE(24, 28);
    buf.writeUInt32LE(0, 30);
    // top-down 第 0 行（图像顶行）：像素 A=(r10,g20,b30)、B=(r40,g50,b60)
    buf.set([30, 20, 10, 60, 50, 40, 0, 0], dataOffset);
    // top-down 第 1 行（图像底行）：像素 C=(r70,g80,b90)、D=(r100,g110,b120)
    buf.set([90, 80, 70, 120, 110, 100, 0, 0], dataOffset + rowSize);

    const normalized = normalizeBmpBottomUp(buf);
    expect(normalized).not.toBeNull();
    const parsed = parseBmp(normalized);
    expect(parsed.height).toBe(height);
    expect(parsed.imageSize).toBe(rowSize * height);
    // bottom-up 后从顶部读：左上角应是原顶行的 A。
    expect(readPixel(normalized, parsed, 0, 0)).toEqual({ r: 10, g: 20, b: 30 });
    expect(readPixel(normalized, parsed, 1, 0)).toEqual({ r: 40, g: 50, b: 60 });
    expect(readPixel(normalized, parsed, 0, 1)).toEqual({ r: 70, g: 80, b: 90 });
    expect(readPixel(normalized, parsed, 1, 1)).toEqual({ r: 100, g: 110, b: 120 });

    // 已是 bottom-up 的输入不再改动。
    expect(normalizeBmpBottomUp(normalized)).toBeNull();
  });
});
