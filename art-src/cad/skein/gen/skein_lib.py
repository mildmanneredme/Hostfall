"""Tiny generator for rigged Skein models: writes Partdown part files, an assembly, and the rig-build config."""
import json, os, re

LEGUP = '''partdown 2
part "Leg upper" {
  material "Wood" (density: 0.0009 g/mm3)
  color "%(color)s"
  made by carve

  param hx: length = 560 "Hip x"
  param hy: length = 500 "Hip y"
  param hz: length = 560 "Hip z"
  param kx: length = 960 "Knee x"
  param ky: length = 540 "Knee y"
  param kz: length = 740 "Knee z"
  param d0: length = 230 "Thickness at hip"
  param d1: length = 190 "Thickness at knee"

  // upper leg ending in a round knee so the joint stays closed when it bends
  upper = sculpt([
    limb([[hx, hy, hz], [kx, ky, kz]], d: [d0, d1], blend: 20),
    ball([kx, ky, kz], d: d1 * 1.1)
  ], blend: 20, detail: %(detail)d)
  frame origin = place(origin: [0, 0, 0], z: [0, 0, 1])
}
'''
LEGLO = '''partdown 2
part "Leg lower" {
  material "Wood" (density: 0.0009 g/mm3)
  color "%(color)s"
  made by carve

  param kx: length = 960 "Knee x"
  param ky: length = 540 "Knee y"
  param kz: length = 740 "Knee z"
  param mx: length = 1060 "Mid x"
  param my: length = 640 "Mid y"
  param mz: length = 380 "Mid z"
  param tx: length = 1140 "Tip x"
  param ty: length = 760 "Tip y"
  param tz: length = 0 "Tip z"
  param d1: length = 190 "Thickness at knee"
  param d2: length = 120 "Thickness at mid"
  param d3: length = 40 "Thickness at tip"

  // lower leg tapering to a point
  lower = sculpt([
    ball([kx, ky, kz], d: d1 * 1.02),
    limb([[kx, ky, kz], [mx, my, mz], [tx, ty, tz + d3 / 2]], d: [d1, d2, d3], blend: 20)
  ], blend: 20, detail: %(detail)d)
  frame origin = place(origin: [0, 0, 0], z: [0, 0, 1])
}
'''
KNEE = '''partdown 2
part "Knee capsule" {
  material "Glow" (density: 0.0010 g/mm3)
  color "%(color)s"
  made by layup

  param kx: length = 960 "Knee x"
  param ky: length = 540 "Knee y"
  param kz: length = 740 "Knee z"
  param d: length = 260 "Diameter"

  // joint capsule that covers the knee seam whatever the bend
  knee = sculpt([ball([kx, ky, kz], d: d)], blend: 10, detail: 14)
  frame origin = place(origin: [0, 0, 0], z: [0, 0, 1])
}
'''

class Model:
    def __init__(self, key, title, rig='creature-v1', up=(0,0,1)):
        self.key, self.title, self.rig = key, title, rig
        self.bones, self.parts, self.uses, self.files = {}, [], [], {}
    def bone(self, name, parent, pivot, motion=None):
        self.bones[name] = {'parent': parent, 'pivot': list(pivot), **({'motion': motion} if motion else {})}
    def part(self, name, bone, color, body, tris=100, rough=0.85, crease=45, error=0.08, material='Wood', density=0.001, texture=None, emissive=None, detail=None, note=''):
        """body = Partdown feature lines for this part (written inside the part block)."""
        txt = f'partdown 2\npart "{self.title} {name}" {{\n  material "{material}" (density: {density} g/mm3)\n  color "{color}"\n  made by carve\n\n{body}\n  frame origin = place(origin: [0, 0, 0], z: [0, 0, 1])\n}}\n'
        self.files[f'{name}.part.txt'] = txt
        self.uses.append(f'  use {name} = part("{name}.part")')
        self.parts.append(dict(file=f'{name}.stl', name=name, bone=bone, color=color, roughness=rough, tris=tris, crease=crease, error=error,
                               **({'texture': texture} if texture else {}), **({'emissive': emissive} if emissive else {})))
    def leg(self, tag, side, hip, knee, mid, tip, d0, d1, d2, d3, bone_parent='body', motion=None, colors=('#85796a', '#6f6558', '#3fa890'), tris=(34, 40, 18), detail=14, kneeball=True, foot=True):
        sg = -1 if side == 'L' else 1
        f = lambda p: (sg * p[0], p[1], p[2])
        H, K, M, T = f(hip), f(knee), f(mid), f(tip)
        up, lo, kn = f'up{side}{tag}', f'lo{side}{tag}', f'kn{side}{tag}'
        sf = self._sfx(tag)
        self.uses.append(f'  use {up} = part("legup{sf}.part", hx: {H[0]}, hy: {H[1]}, hz: {H[2]}, kx: {K[0]}, ky: {K[1]}, kz: {K[2]}, d0: {d0}, d1: {d1})')
        self.uses.append(f'  use {lo} = part("leglo{sf}.part", kx: {K[0]}, ky: {K[1]}, kz: {K[2]}, mx: {M[0]}, my: {M[1]}, mz: {M[2]}, tx: {T[0]}, ty: {T[1]}, tz: {T[2]}, d1: {d1}, d2: {d2}, d3: {d3})')
        self.files[f'legup{self._sfx(tag)}.part.txt'] = LEGUP % dict(color=colors[0], detail=detail)
        self.files[f'leglo{self._sfx(tag)}.part.txt'] = LEGLO % dict(color=colors[1], detail=detail)
        base = {'kind': 'leg', 'side': sg, **(motion or {})}
        self.bone(up, bone_parent, H, {**base, 'seg': 0})
        self.bone(lo, up, K, {**base, 'seg': 1, **({'foot': True} if foot else {})})
        er = 0.08
        self.parts.append(dict(file=f'{up}.stl', name=up, bone=up, color=colors[0], roughness=0.85, tris=tris[0], crease=45, error=er))
        self.parts.append(dict(file=f'{lo}.stl', name=lo, bone=lo, color=colors[1], roughness=0.85, tris=tris[1], crease=45, error=er))
        if kneeball:
            self.files['knee.part.txt'] = KNEE % dict(color=colors[2])
            self.uses.append(f'  use {kn} = part("knee.part", kx: {K[0]}, ky: {K[1]}, kz: {K[2]}, d: {round(d1*1.18)})')
            self.parts.append(dict(file=f'{kn}.stl', name=kn, bone=lo, color=colors[2], roughness=0.5, tris=tris[2], crease=60, error=er))
    @staticmethod
    def _sfx(tag):
        return '' if tag in ('F', 'M', 'R') else '_' + tag

    def write(self, root):
        proj = f'{root}/project'; os.makedirs(proj, exist_ok=True)
        for fn in os.listdir(proj):
            if fn.endswith('.part.txt') or fn == 'main.asm.txt': os.remove(f'{proj}/{fn}')
        for fn, txt in self.files.items(): open(f'{proj}/{fn}', 'w').write(txt)
        first = self.uses[0].split()[1]
        names = [u.split()[1] for u in self.uses]
        asm = ['partdown 2', f'assembly "{self.title}" {{'] + self.uses
        for i, n in enumerate(names[1:], 1): asm.append(f'  joint j{i} = fixed({first}.origin, {n}.origin, same_way: true)')
        asm.append('}')
        open(f'{proj}/main.asm.txt', 'w').write('\n'.join(asm) + '\n')
        if not os.path.exists(f'{proj}/design.json'):
            open(f'{proj}/design.json', 'w').write(json.dumps({"v":1,"createdOnFiles":{"v":1,"at":"2026-12-24T05:00:00Z"},"title":self.title,"units":"metric","couldInjure":False,"risks":[],"suggest":[{"title":"Try it","about":"Walk the creature on soft ground"}]}))
        os.makedirs(f'{root}/stl', exist_ok=True)
        json.dump({'name': self.title, 'rig': self.rig, 'bones': self.bones, 'parts': self.parts}, open(f'{root}/stl/rig.json', 'w'), indent=1)
        # only bodies that exist as assembly uses (leg parts are used once per leg)
        bodies = [n for n in names] 
        open(f'{root}/bodies.txt', 'w').write(' '.join(bodies))
