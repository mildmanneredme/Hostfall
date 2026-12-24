#!/usr/bin/env python3
"""Prints the figure's bounding box in each turnaround panel (front, side, back), (x local to its panel, y absolute in the sheet).
Usage: panel-bbox.py sheet.png [threshold=40] [margin=10] [top_offset=0]
Panels are the four quarters of the sheet. top_offset skips a title band (the trench sheet has one)."""
import json, sys
import numpy as np
from PIL import Image

im = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(np.int16)
thr = int(sys.argv[2]) if len(sys.argv) > 2 else 40
mg = int(sys.argv[3]) if len(sys.argv) > 3 else 10
top = int(sys.argv[4]) if len(sys.argv) > 4 else 0
H, W, _ = im.shape
ph, pw = (H - top) // 2, W // 2
out = {}
for name, (px, py) in {'front': (0, 0), 'side': (1, 0), 'back': (0, 1)}.items():
    p = im[top + py * ph + mg: top + (py + 1) * ph - mg, px * pw + mg: (px + 1) * pw - mg]
    bg = np.median(p[:12, :12].reshape(-1, 3), axis=0)
    fg = np.abs(p - bg).max(axis=2) > thr
    n = sum(np.roll(np.roll(fg, dy, 0), dx, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1)) - fg
    fg &= n >= 4
    ys, xs = np.where(fg)
    oy = top + py * ph + mg
    out[name] = {'l': int(xs.min()) + mg, 'r': int(xs.max()) + mg, 't': int(ys.min()) + oy, 'b': int(ys.max()) + oy}
print(json.dumps(out))
