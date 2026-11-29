// Re-poses the Hyper3D Warden (A-pose, +z forward) onto the procedural Warden's rest pose
// (arms and legs hanging, -z forward), part by part, so the bake can project between them.
// node align-hi.mjs <hyper3d.glb> <aligned.json>
import { writeFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';

const [, , inp, out] = process.argv;
const doc = await new NodeIO().read(inp);
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const skin = doc.getRoot().listSkins()[0];
const joints = skin.listJoints();
const name = joints.map((j) => j.getName());
// The export faces +z; the game faces -z. Rotate half a turn about y first.
const flip = ([x, y, z]) => [-x, y, -z];
const jp = new Map(joints.map((j) => [j.getName(), flip(j.getWorldTranslation())]));
const J = (n) => jp.get(n);
const mean = (ns) => {
  const a = ns.map(J);
  return [0, 1, 2].map((k) => a.reduce((s, p) => s + p[k], 0) / a.length);
};

const P = prim.getAttribute('POSITION').getArray();
const IDX = prim.getIndices().getArray();
const J0 = prim.getAttribute('JOINTS_0').getArray();
const W0 = prim.getAttribute('WEIGHTS_0').getArray();
const J1 = prim.getAttribute('JOINTS_1').getArray();
const W1 = prim.getAttribute('WEIGHTS_1').getArray();
const n = P.length / 3;

// Dominant bone per vertex (sum of weights per joint over the 8 influences).
const bone = new Uint8Array(n);
for (let v = 0; v < n; v++) {
  const acc = new Map();
  for (let k = 0; k < 4; k++) {
    acc.set(J0[v * 4 + k], (acc.get(J0[v * 4 + k]) ?? 0) + W0[v * 4 + k]);
    acc.set(J1[v * 4 + k], (acc.get(J1[v * 4 + k]) ?? 0) + W1[v * 4 + k]);
  }
  let best = 0;
  let bw = -1;
  for (const [j, w] of acc)
    if (w > bw) {
      bw = w;
      best = j;
    }
  bone[v] = best;
}

// Hi bone -> part. Sides use the game's convention after the flip: L is -x.
const PART_OF = {};
for (const bn of name) {
  let p;
  const side = bn.startsWith('Left') ? 'L' : bn.startsWith('Right') ? 'R' : '';
  if (/Hand/.test(bn)) p = 'fArm' + side;
  else if (/ForeArm/.test(bn)) p = 'fArm' + side;
  else if (/Arm$/.test(bn)) p = 'uArm' + side;
  else if (/Shoulder/.test(bn)) p = 'torso';
  else if (/UpLeg/.test(bn)) p = 'thigh' + side;
  else if (/Foot|Toe/.test(bn)) p = 'foot' + side;
  else if (/Leg$/.test(bn)) p = 'shin' + side;
  else if (/Head|Neck/.test(bn)) p = 'head';
  else p = 'torso';
  PART_OF[bn] = p;
}

const partOfVertex = new Array(n);
for (let v = 0; v < n; v++) partOfVertex[v] = PART_OF[name[bone[v]]];

const SHIELD_Z = Number(process.env.SHIELD_Z ?? 0.115);
// Shield: torso vertices behind the back. After the flip +z is back.
for (let v = 0; v < n; v++) {
  const [x, y, z] = flip([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
  if (partOfVertex[v] === 'torso' && z > SHIELD_Z && y > 0.62 && y < 1.68 && Math.abs(x) < 0.36)
    partOfVertex[v] = 'shield';
}

// Game skeleton pivots (see WARDEN_SKELETON and the rig recipes). Segments: [from, to] in the game's
// rest pose, for the limb parts.
const SEG = {
  uArmL: [
    [-0.27, 1.46, 0],
    [-0.3, 1.14, 0],
  ],
  uArmR: [
    [0.27, 1.46, 0],
    [0.3, 1.14, 0],
  ],
  fArmL: [
    [-0.3, 1.14, 0],
    [-0.3, 0.77, -0.02],
  ],
  fArmR: [
    [0.3, 1.14, 0],
    [0.3, 0.77, -0.02],
  ],
  thighL: [
    [-0.11, 0.93, 0],
    [-0.11, 0.5, 0],
  ],
  thighR: [
    [0.11, 0.93, 0],
    [0.11, 0.5, 0],
  ],
  shinL: [
    [-0.11, 0.5, 0],
    [-0.11, 0.09, 0],
  ],
  shinR: [
    [0.11, 0.5, 0],
    [0.11, 0.09, 0],
  ],
  footL: [
    [-0.11, 0.09, 0],
    [-0.11, 0.03, -0.238],
  ],
  footR: [
    [0.11, 0.09, 0],
    [0.11, 0.03, -0.238],
  ],
};
// The matching hi-res segment. The half turn about y sends the export's Left (+x) to the game's L (-x).
const HI = (a, b) => [a, b];
const HISEG = {
  uArmL: HI('LeftArm', 'LeftForeArm'),
  uArmR: HI('RightArm', 'RightForeArm'),
  fArmL: HI('LeftForeArm', [
    'LeftHandIndex3',
    'LeftHandMiddle3',
    'LeftHandRing3',
    'LeftHandPinky3',
  ]),
  fArmR: HI('RightForeArm', [
    'RightHandIndex3',
    'RightHandMiddle3',
    'RightHandRing3',
    'RightHandPinky3',
  ]),
  thighL: HI('LeftUpLeg', 'LeftLeg'),
  thighR: HI('RightUpLeg', 'RightLeg'),
  shinL: HI('LeftLeg', 'LeftFoot'),
  shinR: HI('RightLeg', 'RightFoot'),
  footL: HI('LeftFoot', 'LeftToeBase'),
  footR: HI('RightFoot', 'RightToeBase'),
};
const pt = (s) => (Array.isArray(s) ? mean(s) : J(s));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Rotation taking unit vector a to unit vector b (Rodrigues), as a 3x3 row-major array. */
function rotTo(a, b) {
  const v = cross(a, b);
  const c = dot(a, b);
  if (c < -0.999999) return [-1, 0, 0, 0, -1, 0, 0, 0, 1];
  const k = 1 / (1 + c);
  return [
    v[0] * v[0] * k + c,
    v[0] * v[1] * k - v[2],
    v[0] * v[2] * k + v[1],
    v[1] * v[0] * k + v[2],
    v[1] * v[1] * k + c,
    v[1] * v[2] * k - v[0],
    v[2] * v[0] * k - v[1],
    v[2] * v[1] * k + v[0],
    v[2] * v[2] * k + c,
  ];
}
const mul = (m, p) => [
  m[0] * p[0] + m[1] * p[1] + m[2] * p[2],
  m[3] * p[0] + m[4] * p[1] + m[5] * p[2],
  m[6] * p[0] + m[7] * p[1] + m[8] * p[2],
];

const xf = {}; // part -> point transform
for (const p of Object.keys(SEG)) {
  const [lf, lt] = SEG[p];
  const hf = pt(HISEG[p][0]);
  const ht = pt(HISEG[p][1]);
  const hv = sub(ht, hf);
  const lv = sub(lt, lf);
  // Boots take the shin's scale: the export's toe-base joint sits mid-foot, so its own length would
  // stretch the boot.
  const sh = p.startsWith('foot') ? 'shin' + p.slice(4) : p;
  const s = len(sub(SEG[sh][1], SEG[sh][0])) / len(sub(pt(HISEG[sh][1]), pt(HISEG[sh][0])));
  const R = rotTo(
    hv.map((c) => c / len(hv)),
    lv.map((c) => c / len(lv)),
  );
  xf[p] = (q) => {
    const d = mul(R, sub(q, hf));
    return [lf[0] + d[0] * s, lf[1] + d[1] * s, lf[2] + d[2] * s];
  };
}

// Torso, head and shield: axis-aligned fit of the part's bounding box to the game part's.
// Low-poly targets (measured from the procedural recipe, see low bounds in the bake report).
const FIT = JSON.parse(process.env.FIT ?? 'null');
const bbox = (pred) => {
  const mn = [1e9, 1e9, 1e9];
  const mx = [-1e9, -1e9, -1e9];
  for (let v = 0; v < n; v++) {
    if (!pred(v)) continue;
    const q = flip([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
    for (let k = 0; k < 3; k++) {
      mn[k] = Math.min(mn[k], q[k]);
      mx[k] = Math.max(mx[k], q[k]);
    }
  }
  return [mn, mx];
};
const fit = (srcBox, dstBox) => (q) =>
  q.map(
    (c, k) =>
      dstBox[0][k] +
      ((c - srcBox[0][k]) / (srcBox[1][k] - srcBox[0][k])) * (dstBox[1][k] - dstBox[0][k]),
  );
for (const p of ['torso', 'head', 'shield']) {
  const src = bbox((v) => partOfVertex[v] === p);
  const dst = FIT?.[p] ?? src;
  xf[p] = fit(src, dst);
  console.log(p, 'src', JSON.stringify(src.map((a) => a.map((c) => +c.toFixed(3)))));
}

const outPos = new Float32Array(n * 3);
const partIndex = { torso: 0, head: 1, shield: 2 };
const partNames = Object.keys(xf);
const partId = new Uint8Array(n);
for (let v = 0; v < n; v++) {
  const p = partOfVertex[v];
  const q = xf[p](flip([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]));
  outPos.set(q, v * 3);
  partId[v] = partNames.indexOf(p);
}
void partIndex;
writeFileSync(
  out,
  JSON.stringify({
    parts: partNames,
    positions: Array.from(outPos),
    indices: Array.from(IDX),
    partId: Array.from(partId),
  }),
);
const cnt = {};
for (let v = 0; v < n; v++) cnt[partOfVertex[v]] = (cnt[partOfVertex[v]] ?? 0) + 1;
console.log(cnt);
