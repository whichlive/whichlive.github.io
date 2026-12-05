"""WhichLive 用に、ちえりのポーズ＋表情を合成して胸から上の画像（WebP）を書き出す。
使い方: python make_chieri.py <chieri2025 のフォルダ> <出力フォルダ>
"""
import json, sys
from pathlib import Path
from PIL import Image

src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
meta = json.loads((src / "parts.json").read_text(encoding="utf-8"))["parts"]

# 出力名: (ポーズ画像, 表情部品)
SET = {
    "wave_niko": ("poses/wave_cut.png", "x_niko"),
    "think": ("poses/think_cut.png", None),
    "point_doya": ("poses/point_cut.png", "x_doya"),
    "hands_surprise": ("poses/hands_cut.png", "expr_surprise"),
    "think_wink": ("poses/think_cut.png", "x_wink"),
    "wave_oowarai": ("poses/wave_cut.png", "x_oowarai"),
}
TOP, BOTTOM = 20, 800   # 胸から上（腰の少し上まで）
X0, X1 = 60, 1000
H = 560                 # 書き出しの高さ

sheet = Image.new("RGBA", (len(SET) * 340, 300), (40, 36, 90, 255))
for i, (name, (pose, expr)) in enumerate(SET.items()):
    im = Image.open(src / pose).convert("RGBA")
    for p in ["base_fix", expr]:
        if not p:
            continue
        m = meta[p]
        part = Image.open(src / "parts" / f"{p}.png").convert("RGBA")
        im.alpha_composite(part, (m["x"], m["y"]))
    bust = im.crop((X0, TOP, X1, BOTTOM))
    bb = bust.getbbox()
    bust = bust.crop((bb[0], 0, bb[2], bust.height))
    w = round(bust.width * H / bust.height)
    bust = bust.resize((w, H), Image.LANCZOS)
    bust.save(out / f"{name}.webp", "WEBP", quality=88, method=6)
    th = bust.resize((round(w * 300 / H), 300))
    sheet.alpha_composite(th, (i * 340, 0))
    print(name, bust.size, (out / f"{name}.webp").stat().st_size)
sheet.save(Path(sys.argv[2]).parent / "bust_sheet.png")
