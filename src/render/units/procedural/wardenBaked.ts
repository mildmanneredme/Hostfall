import type { Rig } from '../kit';
import type { WardenBone } from './warden';

/**
 * Revision 10: the revision 9 game mesh with a unique UV atlas, so a normal map, ambient
 * occlusion and albedo baked from the Hyper3D mesh (`tools/warden-bake`) can be sampled across it.
 * Vertices on a UV seam are duplicated (752 become `xref.length`), triangle count
 * and shape are unchanged. The textures themselves are lab assets (`src/devtools/assets`).
 */
/** The UV atlas table from `wardenUnwrap.ts` (generated); registered by the lab so the game entry never carries it. */
export interface WardenUnwrap {
  readonly width: number;
  readonly height: number;
  readonly xref: readonly number[];
  readonly indices: readonly number[];
  readonly uvs: readonly number[];
}

export function unwrapRig(rig: Rig<WardenBone>, table: WardenUnwrap): void {
  const { xref, indices, uvs } = table;
  const copy = (src: number[], stride: number): number[] => {
    const out: number[] = [];
    for (const v of xref) for (let k = 0; k < stride; k++) out.push(src[v * stride + k]!);
    return out;
  };
  const positions = copy(rig.positions, 3);
  const normals = copy(rig.normals, 3);
  const colours = copy(rig.colours, 3);
  const surf = copy(rig.surf, 2);
  const roles = xref.map((v) => rig.roles[v]!);
  const set = <T>(dst: T[], src: readonly T[]): void => {
    dst.length = 0;
    for (const v of src) dst.push(v);
  };
  set(rig.positions, positions);
  set(rig.normals, normals);
  set(rig.colours, colours);
  set(rig.surf, surf);
  set(rig.roles, roles);
  set(rig.indices, indices);
  // u, v, then a non-negative layer so the vertex counts as mapped.
  const mapped: number[] = [];
  for (let i = 0; i < xref.length; i++) mapped.push(uvs[i * 2]!, uvs[i * 2 + 1]!, 0);
  set(rig.uvs, mapped);
}
