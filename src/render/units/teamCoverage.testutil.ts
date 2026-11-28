import type { UnitAsset } from './vat';

const PITCH = (55 * Math.PI) / 180;

/**
 * Software rasteriser for the game camera (orthographic, 55 degree pitch): the share of the
 * silhouette's pixels whose nearest surface carries the team mask, for one heading.
 */
export function teamCoverage(asset: UnitAsset, heading: number): { mask: number; area: number } {
  const N = 96;
  const metres = 3; // view window, metres across
  const depth = new Float32Array(N * N).fill(-Infinity);
  const mask = new Float32Array(N * N);
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const cp = Math.cos(PITCH);
  const sp = Math.sin(PITCH);
  // Screen x = world x, screen y = height along the view's up axis, depth towards the camera.
  const proj = (v: number): [number, number, number, number] => {
    const lx = asset.positions[v * 3]!;
    const ly = asset.positions[v * 3 + 1]!;
    const lz = asset.positions[v * 3 + 2]!;
    const x = c * lx - s * lz;
    const z = s * lx + c * lz;
    const sy = ly * cp - z * sp;
    const d = ly * sp + z * cp;
    return [(x / metres + 0.5) * N, ((sy + 0.6) / metres) * N, d, asset.surf[v * 2]!];
  };
  for (let t = 0; t < asset.indices.length; t += 3) {
    const a = proj(asset.indices[t]!);
    const b = proj(asset.indices[t + 1]!);
    const cc = proj(asset.indices[t + 2]!);
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], cc[0])));
    const maxX = Math.min(N - 1, Math.ceil(Math.max(a[0], b[0], cc[0])));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], cc[1])));
    const maxY = Math.min(N - 1, Math.ceil(Math.max(a[1], b[1], cc[1])));
    const area = (b[0] - a[0]) * (cc[1] - a[1]) - (cc[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(area) < 1e-9) continue;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((b[0] - px) * (cc[1] - py) - (cc[0] - px) * (b[1] - py)) / area;
        const w1 = ((cc[0] - px) * (a[1] - py) - (a[0] - px) * (cc[1] - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const d = w0 * a[2] + w1 * b[2] + w2 * cc[2];
        if (d > depth[y * N + x]!) {
          depth[y * N + x] = d;
          mask[y * N + x] = w0 * a[3] + w1 * b[3] + w2 * cc[3];
        }
      }
    }
  }
  let covered = 0;
  let team = 0;
  for (let i = 0; i < N * N; i++) {
    if (depth[i] === -Infinity) continue;
    covered++;
    team += mask[i]!;
  }
  return { mask: team, area: covered };
}
