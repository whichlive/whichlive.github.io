"""Codex の image_gen で画像を1枚作る。python codex_image.py <依頼文.txt> <出力.png> <サイズ例 1536x1024>
事前に PowerShell で PATH に (Get-AppxPackage OpenAI.Codex).InstallLocation + "\app\resources" を足す。
出力先は C: など普通のドライブにする（R: の RAM ディスクを作業場所にすると codex が「ファンクションが間違っています」で失敗する）。"""
import os, shutil, subprocess, sys, time
from pathlib import Path
prompt, out, size = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
home = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex"))
msg = "\n".join([
 "Use the imagegen skill with the built-in image_gen tool (do not use the CLI fallback, do not draw the image with code).",
 f"Make exactly 1 image_gen call, size {size}, with the PROMPT below passed verbatim (it is written in Japanese). If the tool supports a transparent background and the PROMPT asks for it, use it.",
 f"After it finishes, copy the generated PNG from $CODEX_HOME/generated_images/ to {out} and reply with that path only.",
 "PROMPT:", prompt.read_text(encoding="utf-8")])
t0 = time.time()
r = subprocess.run(["codex", "exec", "--skip-git-repo-check", "--sandbox", "workspace-write", "-C", str(out.parent), "-o", str(out.with_suffix(".log.txt")), "-"], input=msg, text=True, capture_output=True, encoding="utf-8")
if not out.exists():
    c = [p for p in home.glob("generated_images/**/*.png") if p.stat().st_mtime >= t0]
    if c: shutil.copy(max(c, key=lambda p: p.stat().st_mtime), out)
print(out.name, "ok" if out.exists() else "FAIL", round(time.time() - t0), "s rc", r.returncode, r.stderr[-300:] if not out.exists() else "")
