"""Prepares a 2x2 turnaround sheet for projection: removes the ground line and spreads the figure's
edge colours into the background, so a model that is a little wider than the drawing never samples grey.
Usage: python3 prep-sheet.py sheet.jpg out.jpg [ground_y_in_panel=486]"""
import sys
import numpy as np
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
ground = int(sys.argv[3]) if len(sys.argv) > 3 else 486
im = np.asarray(Image.open(src).convert('RGB')).astype(np.int16)
H, W, _ = im.shape
ph, pw = H // 2, W // 2
out = im.copy()
for py in range(2):
    for px in range(2):
        p = im[py * ph:(py + 1) * ph, px * pw:(px + 1) * pw].copy()
        bg = np.median(p[:12, :12].reshape(-1, 3), axis=0)
        fg = np.abs(p - bg).max(axis=2) > 16
        fg[ground - 3:, :] = False
        # clean specks: keep pixels with at least 3 foreground neighbours
        n = sum(np.roll(np.roll(fg, dy, 0), dx, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1)) - fg
        fg &= n >= 3
        filled = fg.copy()
        col = p.copy()
        col[~fg] = 0
        for _ in range(45):
            todo = ~filled
            if not todo.any():
                break
            acc = np.zeros_like(col)
            cnt = np.zeros(fg.shape, np.int16)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if dy == 0 and dx == 0:
                        continue
                    f = np.roll(np.roll(filled, dy, 0), dx, 1)
                    c = np.roll(np.roll(col, dy, 0), dx, 1)
                    acc += c * f[..., None]
                    cnt += f
            new = todo & (cnt > 0)
            col[new] = (acc[new] // cnt[new][:, None])
            filled |= new
        col[~filled] = bg.astype(np.int16)
        out[py * ph:(py + 1) * ph, px * pw:(px + 1) * pw] = col
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(dst, quality=92)
