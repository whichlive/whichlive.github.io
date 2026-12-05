"""WhichLive 用に、キャラのポーズ＋表情を合成して胸から上の画像（WebP）を書き出す。

使い方:
  python make_bust.py <キャラのスプライトフォルダ> <出力フォルダ> 名前=ポーズ画像:表情 [名前=...]
  例) python make_bust.py S:/_Vector-Avator/sprite/chieri2025 img/chieri wave_niko=poses/wave_cut.png:x_niko think=poses/think_cut.png:-

- ポーズ画像はスプライトフォルダからの相対パス（1024x1536 の透過 PNG）。表情は parts/<表情>.png、「-」なら表情なし。「eye_smile+mouth_smile」のように + で複数重ねられる。
- parts.json の位置に base_fix（あれば）→ 表情の順に重ねる。
- 胸から上（上端〜 y=800）を切り、高さ 560 px にそろえて WebP で保存。確認用の一覧 bust_sheet.png を出力フォルダの親に作る。
"""
import json, sys
from pathlib import Path
from PIL import Image

src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
meta = json.loads((src / "parts.json").read_text(encoding="utf-8"))["parts"]
SET = {}
for a in sys.argv[3:]:
    name, spec = a.split("=", 1)
    pose, expr = spec.rsplit(":", 1)
    SET[name] = (pose, [] if expr == "-" else expr.split("+"))

TOP, BOTTOM = 20, 800
H = 560
sheet = Image.new("RGBA", (len(SET) * 340, 300), (40, 36, 90, 255))
for i, (name, (pose, expr)) in enumerate(SET.items()):
    im = Image.open(src / pose).convert("RGBA")
    for p in ["base_fix", *expr]:
        if p not in meta:
            continue
        m = meta[p]
        part = Image.open(src / "parts" / f"{p}.png").convert("RGBA")
        im.alpha_composite(part, (m["x"], m["y"]))
    bust = im.crop((0, TOP, im.width, BOTTOM))
    bb = bust.getbbox()
    bust = bust.crop((bb[0], 0, bb[2], bust.height))
    w = round(bust.width * H / bust.height)
    bust = bust.resize((w, H), Image.LANCZOS)
    bust.save(out / f"{name}.webp", "WEBP", quality=88, method=6)
    th = bust.resize((round(w * 300 / H), 300))
    sheet.alpha_composite(th, (i * 340, 0))
    print(name, bust.size, (out / f"{name}.webp").stat().st_size)
sheet.save(out.parent / f"bust_sheet_{out.name}.png")
