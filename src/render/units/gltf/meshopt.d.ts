/** The parts of three's meshopt simplifier build that the importer uses (it ships no types). */
declare module 'three/addons/libs/meshopt_simplifier.module.js' {
  export const MeshoptSimplifier: {
    readonly ready: Promise<void>;
    simplifyWithAttributes(
      indices: Uint32Array,
      positions: Float32Array,
      positionStride: number,
      attributes: Float32Array,
      attributeStride: number,
      attributeWeights: readonly number[],
      vertexLock: Uint8Array | null,
      targetIndexCount: number,
      targetError: number,
      flags?: readonly string[],
    ): [Uint32Array, number];
    simplifySloppy(
      indices: Uint32Array,
      positions: Float32Array,
      positionStride: number,
      vertexLock: Uint8Array | null,
      targetIndexCount: number,
      targetError: number,
    ): [Uint32Array, number];
    compactMesh(indices: Uint32Array): [Uint32Array, number];
  };
}
