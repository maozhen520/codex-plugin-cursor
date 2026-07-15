#!/usr/bin/env python3
"""Render terminal-style PNG screenshots from real E2E command logs."""

from __future__ import annotations

import textwrap
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
LOGS = ROOT / "e2e-logs"
OUT = ROOT / "e2e-screenshots" / "2026-07-15"

SHOTS = [
    ("01-cursor-setup.png", "01-setup.txt", "$cursor-setup", "Cursor Setup"),
    ("02-cursor-review.png", "02-review.txt", "$cursor-review --wait --scope working-tree", "Cursor Review"),
    (
        "03-cursor-adversarial-review.png",
        "03-adversarial-review.txt",
        "$cursor-adversarial-review --wait --scope working-tree",
        "Cursor Adversarial Review",
    ),
    ("04-cursor-task.png", "04-task.txt", "$cursor-task --write", "Cursor Task"),
    ("05-cursor-transfer.png", "05-transfer.txt", "$cursor-transfer --source <rollout.jsonl>", "Cursor Transfer"),
    ("06-cursor-status.png", "06-status.txt", "$cursor-status", "Cursor Status"),
    ("07-cursor-result.png", "07-result.txt", "$cursor-result", "Cursor Result"),
    ("08-cursor-cancel.png", "08-cancel.txt", "$cursor-cancel", "Cursor Cancel"),
]

BG = (18, 18, 20)
PANEL = (28, 28, 32)
BORDER = (58, 58, 66)
TITLE = (240, 240, 245)
MUTED = (150, 150, 160)
GREEN = (80, 200, 120)
CYAN = (100, 200, 230)
WHITE = (230, 230, 235)
PROMPT = (180, 180, 190)


def load_font(size: int, bold: bool = False) -> ImageFont.ImageFont:
    candidates = [
        "/System/Library/Fonts/Menlo.ttc",
        "/System/Library/Fonts/Supplemental/Menlo.ttc",
        "/Library/Fonts/SF-Mono-Regular.otf",
        "/System/Library/Fonts/Monaco.ttf",
    ]
    for path in candidates:
        try:
            return ImageFont.truetype(path, size=size, index=0)
        except Exception:
            continue
    return ImageFont.load_default()


def wrap_lines(text: str, width: int = 108) -> list[str]:
    lines: list[str] = []
    for raw in text.splitlines() or [""]:
        if not raw:
            lines.append("")
            continue
        wrapped = textwrap.wrap(
            raw,
            width=width,
            replace_whitespace=False,
            drop_whitespace=False,
            break_long_words=True,
            break_on_hyphens=False,
        )
        lines.extend(wrapped or [""])
    return lines[:80]


def render(path: Path, log_name: str, command: str, title: str) -> None:
    log_path = LOGS / log_name
    body = log_path.read_text(encoding="utf-8", errors="replace") if log_path.exists() else "(missing log)"
    # Drop noisy progress prefixes for the main transcript panel when present.
    cleaned = []
    for line in body.splitlines():
        if line.startswith("[cursor] ") and "Final output" not in line:
            continue
        cleaned.append(line)
    body = "\n".join(cleaned).strip() or body.strip()

    font = load_font(15)
    font_sm = load_font(13)
    font_title = load_font(18)

    content_lines = wrap_lines(body)
    line_h = 22
    pad_x = 28
    pad_y = 24
    header_h = 96
    width = 1280
    height = header_h + pad_y * 2 + max(18, len(content_lines)) * line_h + 40
    height = max(height, 420)
    height = min(height, 1800)

    img = Image.new("RGB", (width, height), BG)
    draw = ImageDraw.Draw(img)

    # Window chrome
    draw.rounded_rectangle((16, 16, width - 16, height - 16), radius=18, fill=PANEL, outline=BORDER, width=2)
    for i, color in enumerate([(255, 95, 86), (255, 189, 46), (39, 201, 63)]):
        x = 40 + i * 22
        draw.ellipse((x, 36, x + 12, 48), fill=color)

    draw.text((120, 32), "Codex → Cursor Companion  ·  E2E", font=font_title, fill=TITLE)
    draw.text((120, 58), title, font=font_sm, fill=MUTED)

    y = header_h
    draw.text((pad_x + 8, y), f"codex {command}", font=font, fill=PROMPT)
    y += line_h + 8
    draw.line((pad_x, y, width - pad_x, y), fill=BORDER, width=1)
    y += 12

    for line in content_lines:
        if y > height - 36:
            draw.text((pad_x + 8, y), "…", font=font, fill=MUTED)
            break
        color = WHITE
        stripped = line.lstrip()
        if stripped.startswith("#") or stripped.startswith("Status: ready"):
            color = CYAN
        elif stripped.startswith("Verdict:") or stripped.startswith("Cursor chat ID:") or "E2E_" in stripped:
            color = GREEN
        elif stripped.startswith("- ") and ":" in stripped[:40]:
            color = WHITE
        draw.text((pad_x + 8, y), line, font=font, fill=color)
        y += line_h

    OUT.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG")
    print(f"wrote {path}")


def main() -> None:
    for filename, log_name, command, title in SHOTS:
        render(OUT / filename, log_name, command, title)


if __name__ == "__main__":
    main()
