import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments } from 'three';

/**
 * Order lines (M4-T4): a polyline from each selected squad through its queued destinations,
 * with a small cross at each one, drawn on layer 1 after the post pass like the selection
 * rings. One draw call, a fixed-size buffer, nothing at all while there is nothing to draw.
 */

/** Segments the buffer holds; further ones are dropped. */
export const MAX_ORDER_SEGMENTS = 4096;

/** Line colours by order kind (the input layer's OrderKind ids): move, attack-move, retreat, face. */
const COLOURS: readonly (readonly [number, number, number])[] = [
  [0.45, 0.95, 0.55],
  [1.0, 0.4, 0.35],
  [1.0, 0.85, 0.3],
  [0.7, 0.85, 1.0],
];

/** Height above the ground so lines do not sink into slopes. */
const LIFT_M = 0.35;
/** Half-size of the destination cross in metres. */
const CROSS_M = 1.2;

export interface OrderLines {
  readonly object: LineSegments;
  begin(): void;
  /** A line on the ground from (x0, z0) to (x1, z1). */
  segment(kind: number, x0: number, z0: number, x1: number, z1: number): void;
  /** A cross on the ground at (x, z). */
  marker(kind: number, x: number, z: number): void;
  end(): void;
  /** Segments currently drawn. */
  readonly segments: number;
  dispose(): void;
}

export function createOrderLines(heightAt: (x: number, z: number) => number): OrderLines {
  const positions = new Float32Array(MAX_ORDER_SEGMENTS * 6);
  const colours = new Float32Array(MAX_ORDER_SEGMENTS * 6);
  const geometry = new BufferGeometry();
  const posAttr = new BufferAttribute(positions, 3);
  const colAttr = new BufferAttribute(colours, 3);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('color', colAttr);
  geometry.setDrawRange(0, 0);
  const material = new LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const object = new LineSegments(geometry, material);
  object.frustumCulled = false;
  object.visible = false;
  object.renderOrder = 10;
  object.layers.set(1);
  object.name = 'order-lines';
  let n = 0;

  function push(kind: number, x0: number, z0: number, x1: number, z1: number): void {
    if (n >= MAX_ORDER_SEGMENTS) return;
    const c = COLOURS[kind] ?? COLOURS[0]!;
    const o = n * 6;
    positions[o] = x0;
    positions[o + 1] = heightAt(x0, z0) + LIFT_M;
    positions[o + 2] = z0;
    positions[o + 3] = x1;
    positions[o + 4] = heightAt(x1, z1) + LIFT_M;
    positions[o + 5] = z1;
    for (let v = 0; v < 2; v++) {
      colours[o + v * 3] = c[0];
      colours[o + v * 3 + 1] = c[1];
      colours[o + v * 3 + 2] = c[2];
    }
    n++;
  }

  return {
    object,
    begin() {
      n = 0;
    },
    segment: push,
    marker(kind, x, z) {
      push(kind, x - CROSS_M, z - CROSS_M, x + CROSS_M, z + CROSS_M);
      push(kind, x - CROSS_M, z + CROSS_M, x + CROSS_M, z - CROSS_M);
    },
    end() {
      geometry.setDrawRange(0, n * 2);
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      object.visible = n > 0;
    },
    get segments() {
      return n;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
