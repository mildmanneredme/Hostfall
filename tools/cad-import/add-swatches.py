#!/usr/bin/env python3
"""Append a strip of 128 px material swatches below a reference sheet.
Usage: add-swatches.py sheet.jpg out.jpg config.json
Config: {"swatches": {"name": [x, y, w, h], ...}}  (rectangles in sheet pixels, in cell order).
project-sheet.mjs reads the same config and points faces that no panel sees at these cells."""
import json, sys
from PIL import Image, ImageChops

sheet, out, cfgp = sys.argv[1:4]
cfg = json.load(open(cfgp))
im = Image.open(sheet).convert('RGB')
W, H = im.size
CELL = 128
cells = list(cfg['swatches'].items())
assert len(cells) * CELL <= W, 'too many swatches'
strip = Image.new('RGB', (W, CELL), (128, 128, 128))
flat = set(cfg.get('flat', []))
for i, (name, (x, y, w, h)) in enumerate(cells):
    c = im.crop((x, y, x + w, y + h)).resize((CELL, CELL), Image.LANCZOS)
    mean = Image.new('RGB', (CELL, CELL), tuple(int(v) for v in c.resize((1, 1), Image.BOX).getpixel((0, 0))))
    # keep 40% of the detail (config "detail" per swatch overrides): swatches stand in for large surfaces, where bright mortar lines would read as white
    strip.paste(Image.blend(mean, c, 0.0 if name in flat else cfg.get('detail', {}).get(name, 0.4)), (i * CELL, 0))
res = Image.new('RGB', (W, H + CELL))
res.paste(im, (0, 0))
res.paste(strip, (0, H))
res.save(out, quality=92)
print('swatches', len(cells), out)
