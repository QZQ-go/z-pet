#!/usr/bin/env python3
"""把 ops/readme-motion.mjs 抓到的透明 PNG 帧编码成桌宠动图 WebP。

输入是 `frames/` 目录 + `frames.json`（每帧的 `durationMs` 已由 JS 侧按阶段重采样）。
这里只做像素层面的收尾：合并完全相同的连续帧、按并集裁剪、缩放到目标宽度、编码。

需要带 WebP 支持的 Pillow：`python3 -c "from PIL import features; features.check('webp')"`。
"""

import argparse
import json
import os
import sys

try:
    from PIL import Image, ImageChops, ImageStat
except ImportError:  # pragma: no cover - 环境缺依赖时的明确提示
    sys.exit("缺少 Pillow：请用带 WebP 支持的 Python 运行（例如 z-pet-tool 的 venv）。")


def union_bbox(frames):
    left = top = 10**9
    right = bottom = -1
    for frame in frames:
        bbox = frame.getbbox()
        if not bbox:
            continue
        left, top = min(left, bbox[0]), min(top, bbox[1])
        right, bottom = max(right, bbox[2]), max(bottom, bbox[3])
    if right < 0:
        raise SystemExit("所有帧都是透明的，抓帧失败。")
    return left, top, right, bottom


def merge_identical(frames, durations):
    """姿态保持段每帧像素完全相同，合并成一张长帧，体积和帧数都能省下来。"""
    merged = []
    for frame, duration in zip(frames, durations):
        payload = frame.tobytes()
        if merged and merged[-1]["payload"] == payload:
            merged[-1]["durationMs"] += duration
            continue
        merged.append({"frame": frame, "durationMs": duration, "payload": payload})
    return merged


def frame_distance(left, right):
    """两帧的平均通道差，用来找循环接缝最贴合的一帧。"""
    diff = ImageChops.difference(left, right)
    return sum(ImageStat.Stat(diff).mean) / len(diff.getbands())


def find_loop_start(frames, search_ratio):
    """在开头一段里找与末帧最接近的一帧。

    静息呼吸是按自己的相位跑的，一轮录制的首尾不可能天然对齐；从这里切掉开头，
    再把切掉的时长补到末帧上，循环接缝就不会在呼吸中途硬跳。
    """
    limit = max(1, int(len(frames) * search_ratio))
    best_index, best_distance = 0, None
    for index in range(1, limit):
        distance = frame_distance(frames[index], frames[-1])
        if best_distance is None or distance < best_distance:
            best_index, best_distance = index, distance
    return best_index, best_distance


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--frames", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--width", type=int, default=200)
    parser.add_argument("--quality", type=int, default=66)
    parser.add_argument("--alpha-quality", dest="alpha_quality", type=int, default=60)
    parser.add_argument("--margin", type=int, default=8)
    parser.add_argument("--loop-search-ratio", dest="loop_search_ratio", type=float, default=0.45)
    args = parser.parse_args()

    manifest_path = os.path.join(args.frames, "frames.json")
    with open(manifest_path, encoding="utf-8") as handle:
        plan = json.load(handle)
    entries = plan["frames"]
    if not entries:
        raise SystemExit("frames.json 里没有帧。")

    raw = [Image.open(os.path.join(args.frames, f"{index:04d}.png")).convert("RGBA") for index in range(len(entries))]
    collected = len(raw)
    merged = merge_identical(raw, [int(entry["durationMs"]) for entry in entries])
    frames = [entry["frame"] for entry in merged]
    durations = [entry["durationMs"] for entry in merged]

    seam_before = frame_distance(frames[0], frames[-1])
    loop_start, seam_after = find_loop_start(frames, args.loop_search_ratio)
    if loop_start > 0:
        durations[-1] += sum(durations[:loop_start])
        frames = frames[loop_start:]
        durations = durations[loop_start:]

    left, top, right, bottom = union_bbox(frames)
    left = max(0, left - args.margin)
    top = max(0, top - args.margin)
    right = min(frames[0].width, right + args.margin)
    bottom = min(frames[0].height, bottom + args.margin)

    scale = args.width / (right - left)
    size = (args.width, round((bottom - top) * scale))
    cropped = [frame.crop((left, top, right, bottom)).resize(size, Image.LANCZOS) for frame in frames]

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    cropped[0].save(
        args.out,
        "WEBP",
        save_all=True,
        append_images=cropped[1:],
        duration=durations,
        loop=0,
        quality=args.quality,
        alpha_quality=args.alpha_quality,
        method=6,
    )
    kb = os.path.getsize(args.out) // 1024
    print(
        f"{args.out}: 采样 {collected} 帧 → 输出 {len(cropped)} 帧, {size[0]}x{size[1]}, "
        f"总时长 {sum(durations) / 1000:.2f}s, {kb}K；"
        f"循环接缝 {seam_before:.1f} → {seam_after:.1f}（裁掉开头 {loop_start} 帧）"
    )


if __name__ == "__main__":
    main()
