#!/usr/bin/env python3
"""
为桌面客户端离线本地页（offline.html / settings.html）按文案精确子集化
自托管鸿蒙黑体 HarmonyOS Sans SC（Regular 400 / Medium 500 / Bold 700）。

来源：主仓 public/fonts/harmonyos-sans-sc/*.woff2（与 src/app/(frontend)/harmonyos-sans.css 同源）
产物：desktop/src/renderer/fonts/HarmonyOS_Sans_SC_{Regular,Medium,Bold}.woff2（总增量 < 500 KB）
许可：HarmonyOS Sans Fonts License Agreement (Copyright 2021-2025 Huawei Device Co., Ltd.)
"""

from __future__ import annotations

import io
import os
import re
import tempfile
from pathlib import Path

from fontTools.merge import Merger
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

DESKTOP_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = DESKTOP_DIR.parent
SOURCE_CSS = REPO_ROOT / 'src' / 'app' / '(frontend)' / 'harmonyos-sans.css'
SOURCE_FONT_DIR = REPO_ROOT / 'public' / 'fonts' / 'harmonyos-sans-sc'
OUT_DIR = DESKTOP_DIR / 'src' / 'renderer' / 'fonts'
MAX_TOTAL_BYTES = 500 * 1024

EXTRA_COMMON_CHARS = (
    '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
    '·…—©®™→←↑↓×÷±°℃%￥¥€$£：；，。？！、（）【】《》「」『』“”‘’'
    "+-*/=_~@#&|^\\|<>[]{}.,:;?!'\" "
)


def collect_target_unicodes() -> list[int]:
    chars: set[str] = {chr(cp) for cp in range(0x20, 0x7F)}
    chars.update(EXTRA_COMMON_CHARS)
    src_dir = DESKTOP_DIR / 'src'
    for root, _, files in os.walk(src_dir):
        for name in files:
            if name.endswith(('.html', '.js', '.css')):
                text = (Path(root) / name).read_text(encoding='utf-8')
                chars.update(ch for ch in text if ord(ch) >= 0x20)
    return sorted(ord(ch) for ch in chars)


def parse_font_blocks() -> list[tuple[str, str, list[tuple[int, int]]]]:
    css = SOURCE_CSS.read_text(encoding='utf-8')
    blocks: list[tuple[str, str, list[tuple[int, int]]]] = []
    for match in re.finditer(r'@font-face\s*\{([^}]+)\}', css):
        body = match.group(1)
        fn_match = re.search(r"url\('/fonts/harmonyos-sans-sc/([^']+)'\)", body)
        wt_match = re.search(r'font-weight:\s*(\d+)', body)
        rs_match = re.search(r'unicode-range:\s*([^;]+)', body, re.S)
        if not (fn_match and wt_match and rs_match):
            continue
        ranges: list[tuple[int, int]] = []
        for token in rs_match.group(1).split(','):
            rm = re.match(r'U\+([0-9a-fA-F]+)(?:-([0-9a-fA-F]+))?', token.strip())
            if rm:
                start = int(rm.group(1), 16)
                end = int(rm.group(2), 16) if rm.group(2) else start
                ranges.append((start, end))
        blocks.append((wt_match.group(1), fn_match.group(1), ranges))
    return blocks


def build_weight(
    weight: str,
    label: str,
    unicodes: list[int],
    blocks: list[tuple[str, str, list[tuple[int, int]]]],
) -> int:
    needed: list[tuple[str, list[int]]] = []
    covered: set[int] = set()
    for b_weight, filename, ranges in blocks:
        if b_weight != weight:
            continue
        hits = [u for u in unicodes if any(a <= u <= b for a, b in ranges)]
        if hits:
            needed.append((filename, hits))
            covered.update(hits)

    missing_in_slices = [chr(u) for u in unicodes if u not in covered]
    if missing_in_slices:
        raise RuntimeError(f'{label}: missing {len(missing_in_slices)} codepoints in source slices: {"".join(missing_in_slices[:20])}')

    with tempfile.TemporaryDirectory(prefix=f'harmonyos-{label.lower()}-') as tmp_dir:
        part_paths: list[str] = []
        for idx, (filename, hits) in enumerate(needed):
            font = TTFont(SOURCE_FONT_DIR / filename)
            options = Options()
            options.layout_features = ['*']
            options.glyph_names = False
            options.symbol_cmap = True
            options.legacy_cmap = False
            options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 16, 17]
            subsetter = Subsetter(options)
            subsetter.populate(unicodes=hits)
            subsetter.subset(font)
            font.flavor = None
            part_path = os.path.join(tmp_dir, f'part-{idx}.ttf')
            font.save(part_path)
            font.close()
            part_paths.append(part_path)

        merger = Merger()
        merged = merger.merge(part_paths)
        merged.flavor = 'woff2'
        buf = io.BytesIO()
        merged.save(buf)
        merged.close()

    data = buf.getvalue()
    # 校验产物 cmap 100% 覆盖目标字符集
    verify_font = TTFont(io.BytesIO(data))
    cmap = verify_font.getBestCmap() or {}
    verify_font.close()
    actual_missing = [chr(u) for u in unicodes if u not in cmap]
    if actual_missing:
        raise RuntimeError(f'{label}: output font missing {len(actual_missing)} glyphs: {"".join(actual_missing[:20])}')

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / f'HarmonyOS_Sans_SC_{label}.woff2'
    out_path.write_bytes(data)
    print(f'Wrote {out_path.relative_to(REPO_ROOT)}: {len(data) / 1024:.1f} KB ({len(cmap)} glyphs)')
    return len(data)


def main() -> None:
    unicodes = collect_target_unicodes()
    blocks = parse_font_blocks()
    print(f'Target unique codepoints across desktop/src: {len(unicodes)}')
    total = 0
    for weight, label in [('400', 'Regular'), ('500', 'Medium'), ('700', 'Bold')]:
        total += build_weight(weight, label, unicodes, blocks)
    print(f'Total desktop offline font payload: {total / 1024:.1f} KB (budget < {MAX_TOTAL_BYTES / 1024:.0f} KB)')
    if total >= MAX_TOTAL_BYTES:
        raise SystemExit(f'Total font size {total} exceeds budget {MAX_TOTAL_BYTES}')


if __name__ == '__main__':
    main()
