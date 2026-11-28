import {
  AnimationClip,
  Bone,
  BoxGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  QuaternionKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Uint16BufferAttribute,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import { CLIP_COUNT, MATERIAL_CLOTH, MATERIAL_GLOW, MATERIAL_METAL } from '../vat';
import {
  assignRoles,
  buildUnitSetFromScene,
  classifyMaterial,
  DEFAULT_GLB_BUDGET,
  findClips,
} from './importGlb';

/** A detailed static humanoid, 2 m tall, facing +z in the file (so the import must turn it). */
function humanoid(): Group {
  const g = new Group();
  const team = new MeshStandardMaterial({ name: 'team_coat', color: 0xcccccc });
  const metal = new MeshStandardMaterial({ name: 'brass_trim', color: 0xc9a45c });
  const glow = new MeshStandardMaterial({ name: 'lantern', color: 0x331100, emissive: 0xff8833 });
  const cloth = new MeshStandardMaterial({ name: 'boots', color: 0x553322 });
  const add = (mesh: Mesh, x: number, y: number, z: number): void => {
    mesh.position.set(x, y, z);
    g.add(mesh);
  };
  add(new Mesh(new CapsuleGeometry(0.1, 0.6, 8, 16), cloth), -0.12, 0.45, 0);
  add(new Mesh(new CapsuleGeometry(0.1, 0.6, 8, 16), cloth), 0.12, 0.45, 0);
  add(new Mesh(new BoxGeometry(0.5, 0.7, 0.3, 6, 6, 6), team), 0, 1.35, 0);
  add(new Mesh(new SphereGeometry(0.14, 20, 14), cloth), 0, 1.86, 0);
  add(new Mesh(new CapsuleGeometry(0.06, 0.55, 6, 12), team), -0.36, 1.3, 0);
  add(new Mesh(new CapsuleGeometry(0.06, 0.55, 6, 12), team), 0.36, 1.3, 0);
  add(new Mesh(new CylinderGeometry(0.02, 0.02, 1.2, 12), metal), 0.4, 1.0, 0.4);
  add(new Mesh(new SphereGeometry(0.06, 12, 8), glow), 0, 1.0, -0.2);
  return g;
}

describe('classifyMaterial', () => {
  it('maps names to the four material classes and the team mask', () => {
    expect(classifyMaterial('team_coat')).toMatchObject({ mask: 1, material: MATERIAL_CLOTH });
    expect(classifyMaterial('Brass_Trim')).toMatchObject({ mask: 0, material: MATERIAL_METAL });
    expect(classifyMaterial('furnace_vent')).toMatchObject({ material: MATERIAL_GLOW });
    expect(classifyMaterial('plain', true)).toMatchObject({ material: MATERIAL_GLOW });
    expect(classifyMaterial('team_armour')).toMatchObject({ mask: 1, material: MATERIAL_METAL });
    expect(classifyMaterial('wet_shell').material).toBe(2);
    expect(classifyMaterial('boots')).toMatchObject({ mask: 0, material: MATERIAL_CLOTH });
  });
});

describe('static glTF import', () => {
  it('meets the triangle budgets at L0, L1 and the shadow proxy', async () => {
    const set = await buildUnitSetFromScene(humanoid(), [], { yawDegrees: 180 });
    expect(set.report.sourceTriangles).toBeGreaterThan(1500);
    expect(set.l0.indices.length / 3).toBeLessThanOrEqual(DEFAULT_GLB_BUDGET.l0);
    expect(set.l1.indices.length / 3).toBeLessThanOrEqual(DEFAULT_GLB_BUDGET.l1);
    expect(set.proxy.indices.length / 3).toBeLessThanOrEqual(DEFAULT_GLB_BUDGET.proxy);
    expect(set.l0.indices.length).toBeGreaterThan(0);
    expect(set.report.clips).toBe('procedural');
  });

  it('stands at the wanted height, feet on y = 0, centred', async () => {
    const set = await buildUnitSetFromScene(humanoid(), [], { height: 1.8, yawDegrees: 180 });
    let minY = Infinity;
    let maxY = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < set.l0.positions.length; i += 3) {
      minX = Math.min(minX, set.l0.positions[i]!);
      maxX = Math.max(maxX, set.l0.positions[i]!);
      minY = Math.min(minY, set.l0.positions[i + 1]!);
      maxY = Math.max(maxY, set.l0.positions[i + 1]!);
    }
    expect(minY).toBeCloseTo(0, 3);
    expect(maxY).toBeCloseTo(1.8, 1);
    expect((minX + maxX) / 2).toBeCloseTo(0, 1);
  });

  it('turns a +z facing model to -z (the spear reaches forward)', async () => {
    const set = await buildUnitSetFromScene(humanoid(), [], { yawDegrees: 180 });
    // The model faces +z in the file (spear in front, at +z); after the 180 degree turn it
    // sits at -z, ahead of the soldier.
    let spearZ = 0;
    let n = 0;
    for (let v = 0; v < set.l0.vertexCount; v++) {
      const x = set.l0.positions[v * 3]!;
      if (Math.abs(x) > 0.3) {
        spearZ += set.l0.positions[v * 3 + 2]!;
        n++;
      }
    }
    expect(n).toBeGreaterThan(0);
    expect(spearZ / n).toBeLessThan(0);
  });

  it('carries the team mask and material class by material name', async () => {
    const set = await buildUnitSetFromScene(humanoid(), [], { yawDegrees: 180 });
    expect(set.report.materials['team_coat']).toBe('cloth + team mask');
    expect(set.report.materials['brass_trim']).toBe('metal');
    expect(set.report.materials['lantern']).toBe('glow');
    const mask = new Set<number>();
    const material = new Set<number>();
    for (let v = 0; v < set.l0.vertexCount; v++) {
      mask.add(set.l0.surf[v * 2]!);
      material.add(set.l0.surf[v * 2 + 1]!);
    }
    expect(mask.has(1)).toBe(true);
    expect(mask.has(0)).toBe(true);
    expect(material.has(MATERIAL_GLOW)).toBe(true);
    expect(material.has(MATERIAL_METAL)).toBe(true);
    // Authored colours are sRGB in [0, 1].
    for (const c of set.l0.colours) {
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(1.0001);
    }
  });

  it('bakes procedural clips on body regions: finite, within 16 frames, and the legs swing', async () => {
    const set = await buildUnitSetFromScene(humanoid(), [], { yawDegrees: 180 });
    for (const asset of [set.l0, set.l1, set.proxy]) {
      expect(asset.clips.length).toBe(CLIP_COUNT);
      for (const clip of asset.clips) expect(clip.frames).toBeLessThanOrEqual(16);
      for (const v of asset.frames) expect(Number.isFinite(v)).toBe(true);
      for (const v of asset.frameNormals) expect(Number.isFinite(v)).toBe(true);
      expect(asset.frames.length).toBe(asset.frameCount * asset.vertexCount * 3);
    }
    const walk = set.l0.clips[1]!;
    const a = (walk.start + 4) * set.l0.vertexCount * 3;
    const b = (walk.start + 12) * set.l0.vertexCount * 3;
    let moved = 0;
    for (let i = 0; i < set.l0.vertexCount * 3; i++) {
      moved += Math.abs(set.l0.frames[a + i]! - set.l0.frames[b + i]!);
    }
    expect(moved).toBeGreaterThan(0.5);
  });

  it('keeps unit normals and in-range indices', async () => {
    const set = await buildUnitSetFromScene(humanoid(), [], { yawDegrees: 180 });
    for (let v = 0; v < set.l1.vertexCount; v++) {
      const len = Math.hypot(
        set.l1.normals[v * 3]!,
        set.l1.normals[v * 3 + 1]!,
        set.l1.normals[v * 3 + 2]!,
      );
      expect(len).toBeCloseTo(1, 3);
    }
    for (const i of set.l1.indices) expect(i).toBeLessThan(set.l1.vertexCount);
  });

  it('finds roles by region', () => {
    const points: [number, number, number][] = [
      [-0.1, 0.4, 0], // left leg
      [0.1, 0.4, 0], // right leg
      [0, 1.0, 0], // torso
      [0, 1.7, 0], // head
      [-0.5, 1.1, 0], // left arm
      [0.5, 1.1, 0], // right arm
    ];
    const positions = new Float32Array(points.flat());
    expect(assignRoles(positions, 1.8)).toEqual(['legL', 'legR', 'torso', 'head', 'armL', 'armR']);
  });
});

/** A 2 m tube of 6 segments on two bones; clips bend the upper bone. */
function skinnedTube(options: { nested?: boolean; attachment?: boolean } = {}): {
  scene: Group;
  animations: AnimationClip[];
} {
  const geo = new CylinderGeometry(0.2, 0.2, 2, 12, 6, false);
  geo.translate(0, 1, 0);
  const count = geo.getAttribute('position').count;
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  for (let i = 0; i < count; i++) {
    const y = geo.getAttribute('position').getY(i);
    const w = Math.min(1, Math.max(0, (y - 0.8) / 0.8));
    skinIndex.push(0, 1, 0, 0);
    skinWeight.push(1 - w, w, 0, 0);
  }
  geo.setAttribute('skinIndex', new Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new Float32BufferAttribute(skinWeight, 4));
  const root = new Bone();
  const upper = new Bone();
  upper.position.y = 1;
  root.add(upper);
  const mesh = new SkinnedMesh(geo, new MeshStandardMaterial({ name: 'team_cloth' }));
  const scene = new Group();
  if (options.nested) {
    // The mesh sits inside a group while its armature is a sibling of that group.
    const meshGroup = new Group();
    meshGroup.add(mesh);
    scene.add(meshGroup);
    scene.add(root);
    scene.updateMatrixWorld(true);
    mesh.bind(new Skeleton([root, upper]));
  } else {
    mesh.add(root);
    mesh.bind(new Skeleton([root, upper]));
    scene.add(mesh);
  }
  if (options.attachment) {
    // A rigid prop (a weapon or helmet) on the upper bone, standing above the tube.
    const prop = new Mesh(
      new BoxGeometry(0.3, 0.3, 0.3),
      new MeshStandardMaterial({ name: 'metal' }),
    );
    prop.position.y = 1;
    upper.add(prop);
  }
  const bend = (angle: number): QuaternionKeyframeTrack =>
    new QuaternionKeyframeTrack(
      `${upper.uuid}.quaternion`,
      [0, 1],
      [
        ...new Quaternion().toArray(),
        ...new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle).toArray(),
      ],
    );
  // The track is bound by bone name, so name the bone.
  upper.name = 'upper';
  const track = (angle: number): QuaternionKeyframeTrack => {
    const t = bend(angle);
    t.name = 'upper.quaternion';
    return t;
  };
  const animations = [
    new AnimationClip('idle', 1, [track(0)]),
    new AnimationClip('walk', 1, [track(0.6)]),
    new AnimationClip('attack', 1, [track(1.2)]),
    new AnimationClip('die', 1, [track(1.5)]),
  ];
  return { scene, animations };
}

describe('authored clips from a skeleton', () => {
  it('finds the four clips by name, case-insensitively', () => {
    const { animations } = skinnedTube();
    animations[0]!.name = 'Idle';
    expect(findClips(animations)?.length).toBe(4);
    expect(findClips(animations.slice(1))).toBeNull();
  });

  it('bakes the posed skin: idle is the rest pose and walk moves the top of the tube', async () => {
    const { scene, animations } = skinnedTube();
    const set = await buildUnitSetFromScene(scene, animations, { height: 2 });
    expect(set.report.clips).toBe('authored');
    const n = set.l0.vertexCount;
    // The topmost vertex.
    let top = 0;
    for (let v = 0; v < n; v++) {
      if (set.l0.positions[v * 3 + 1]! > set.l0.positions[top * 3 + 1]!) top = v;
    }
    const at = (frame: number, c: number): number => set.l0.frames[(frame * n + top) * 3 + c]!;
    const idle = set.l0.clips[0]!;
    const walk = set.l0.clips[1]!;
    // Idle frame 0 equals the rest pose.
    for (let c = 0; c < 3; c++) {
      expect(at(idle.start, c)).toBeCloseTo(set.l0.positions[top * 3 + c]!, 3);
    }
    // Walk's last frame has bent the top away from rest (z or y moved).
    const last = walk.start + walk.frames - 1;
    const d = Math.hypot(
      at(last, 0) - set.l0.positions[top * 3]!,
      at(last, 1) - set.l0.positions[top * 3 + 1]!,
      at(last, 2) - set.l0.positions[top * 3 + 2]!,
    );
    expect(d).toBeGreaterThan(0.1);
    for (const v of set.l1.frames) expect(Number.isFinite(v)).toBe(true);
  });

  /** How far the topmost vertex of L0 moves between the rest pose and the last walk frame. */
  async function topTravel(options: { nested?: boolean; attachment?: boolean }): Promise<number> {
    const { scene, animations } = skinnedTube(options);
    const set = await buildUnitSetFromScene(scene, animations, { height: 2 });
    expect(set.report.clips).toBe('authored');
    const n = set.l0.vertexCount;
    let top = 0;
    for (let v = 0; v < n; v++) {
      if (set.l0.positions[v * 3 + 1]! > set.l0.positions[top * 3 + 1]!) top = v;
    }
    const walk = set.l0.clips[1]!;
    const last = walk.start + walk.frames - 1;
    return Math.hypot(
      set.l0.frames[(last * n + top) * 3]! - set.l0.positions[top * 3]!,
      set.l0.frames[(last * n + top) * 3 + 1]! - set.l0.positions[top * 3 + 1]!,
      set.l0.frames[(last * n + top) * 3 + 2]! - set.l0.positions[top * 3 + 2]!,
    );
  }

  it('animates a skinned mesh whose armature is a sibling of its group', async () => {
    expect(await topTravel({ nested: true })).toBeGreaterThan(0.1);
  });

  it('moves a rigid prop attached to an animated bone with the bone', async () => {
    expect(await topTravel({ attachment: true })).toBeGreaterThan(0.2);
  });
});
