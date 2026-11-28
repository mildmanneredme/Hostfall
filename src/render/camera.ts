import { OrthographicCamera } from 'three';

/** Pitch above the horizontal in radians (architecture doc section 5: about 55 degrees). */
const PITCH = (55 * Math.PI) / 180;
const SIN_PITCH = Math.sin(PITCH);
const COS_PITCH = Math.cos(PITCH);

/** Ground metres across the screen width at the closest zoom (input doc section 5). */
export const MIN_VIEW_WIDTH = 25;

/** How far the view centre may leave the map edge, in metres, when zoomed in. */
export const OVERSCROLL = 8;

/** Camera distance from the target along the view direction; only needs to clear the terrain. */
const DISTANCE = 600;

/**
 * Named zoom stops as ground metres across the screen width. `Strategic` is not
 * a fixed width: it is the whole map and is resolved by {@link GameCamera.zoomStops}.
 */
export const ZOOM_STOP_NAMES = ['Close', 'Battle', 'Theatre', 'Strategic'] as const;
export type ZoomStopName = (typeof ZOOM_STOP_NAMES)[number];

const STOP_WIDTHS = { Close: MIN_VIEW_WIDTH, Battle: 80, Theatre: 200 } as const;

export interface MapBounds {
  /** Map width along x in metres. The map spans x in [0, width], z in [0, depth]. */
  readonly width: number;
  readonly depth: number;
}

/**
 * Orthographic RTS camera: fixed yaw (looking north, towards -z) and fixed pitch;
 * the only free parameters are the ground point at the screen centre (`x`, `z`)
 * and the zoom, kept as the ground width visible across the screen (`viewWidth`).
 *
 * All setters clamp, so callers can pass raw gesture or keyboard deltas.
 * Pure state plus a three.js camera: no DOM, no renderer.
 */
export class GameCamera {
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 1, 2 * DISTANCE);

  private x = 0;
  private z = 0;
  private viewWidth = MIN_VIEW_WIDTH;
  private aspect = 1;

  constructor(private readonly bounds: MapBounds) {
    this.x = bounds.width / 2;
    this.z = bounds.depth / 2;
    this.viewWidth = this.maxViewWidth();
    this.apply();
  }

  get centreX(): number {
    return this.x;
  }
  get centreZ(): number {
    return this.z;
  }
  /** Ground metres visible across the screen width. */
  get width(): number {
    return this.viewWidth;
  }
  /** Ground metres visible from the top to the bottom of the screen, along z. */
  get groundDepth(): number {
    return this.viewWidth / this.aspect / SIN_PITCH;
  }

  /** The widest zoom: the whole map fits on screen at the current aspect ratio. */
  maxViewWidth(): number {
    return Math.max(this.bounds.width, this.bounds.depth * this.aspect * SIN_PITCH);
  }

  /** Concrete widths of the four named stops at the current aspect ratio. */
  zoomStops(): Record<ZoomStopName, number> {
    const max = this.maxViewWidth();
    return {
      Close: Math.min(STOP_WIDTHS.Close, max),
      Battle: Math.min(STOP_WIDTHS.Battle, max),
      Theatre: Math.min(STOP_WIDTHS.Theatre, max),
      Strategic: max,
    };
  }

  setViewport(pixelWidth: number, pixelHeight: number): void {
    // A camera showing the whole map keeps showing it when the window changes shape.
    const wasWholeMap = this.viewWidth >= this.maxViewWidth() - 1e-6;
    this.aspect = Math.max(1e-3, pixelWidth / Math.max(1, pixelHeight));
    this.viewWidth = wasWholeMap ? this.maxViewWidth() : this.clampWidth(this.viewWidth);
    this.clampCentre();
    this.apply();
  }

  /** Moves the view centre to a ground point, clamped to the map. */
  panTo(x: number, z: number): void {
    this.x = x;
    this.z = z;
    this.clampCentre();
    this.apply();
  }

  /** Moves the view centre by a ground offset in metres. */
  panBy(dx: number, dz: number): void {
    this.panTo(this.x + dx, this.z + dz);
  }

  /**
   * Moves the view by a screen offset in normalised device units (+x right, +y up),
   * as a drag would: the ground follows the pointer.
   */
  panByScreen(ndcDx: number, ndcDy: number): void {
    this.panBy((-ndcDx * this.viewWidth) / 2, (ndcDy * this.groundDepth) / 2);
  }

  /** Sets the zoom as ground width in metres, keeping the view centre. */
  setWidth(width: number): void {
    this.viewWidth = this.clampWidth(width);
    this.clampCentre();
    this.apply();
  }

  /**
   * Multiplies the zoom by `factor` (above 1 zooms out), keeping the ground point
   * under the normalised screen position (`ndcX`, `ndcY`) fixed, as wheel and pinch do.
   */
  zoomAt(factor: number, ndcX = 0, ndcY = 0): void {
    const beforeX = this.x + (ndcX * this.viewWidth) / 2;
    const beforeZ = this.z - (ndcY * this.groundDepth) / 2;
    this.viewWidth = this.clampWidth(this.viewWidth * factor);
    this.x = beforeX - (ndcX * this.viewWidth) / 2;
    this.z = beforeZ + (ndcY * this.groundDepth) / 2;
    this.clampCentre();
    this.apply();
  }

  /** Steps to the next named stop (`direction` +1 zooms out, -1 zooms in). Returns it. */
  stepZoom(direction: 1 | -1): ZoomStopName {
    const stops = this.zoomStops();
    const widths = ZOOM_STOP_NAMES.map((name) => stops[name]);
    const eps = 1e-6;
    let index = -1;
    if (direction > 0) {
      index = widths.findIndex((w) => w > this.viewWidth + eps);
      if (index < 0) index = widths.length - 1;
    } else {
      for (let i = widths.length - 1; i >= 0; i--) {
        if ((widths[i] ?? 0) < this.viewWidth - eps) {
          index = i;
          break;
        }
      }
      if (index < 0) index = 0;
    }
    this.setWidth(widths[index] ?? this.viewWidth);
    return ZOOM_STOP_NAMES[index] ?? 'Close';
  }

  /** Ground point (x, z) under a normalised screen position. Writes into `out`. */
  groundAt(ndcX: number, ndcY: number, out: { x: number; z: number }): void {
    out.x = this.x + (ndcX * this.viewWidth) / 2;
    out.z = this.z - (ndcY * this.groundDepth) / 2;
  }

  /**
   * Normalised screen position (-1..1, y up) of a world point at height `y`. Exact for this
   * camera: yaw is fixed and the projection orthographic, so no matrix is needed. Writes into `out`.
   */
  ndcOf(x: number, y: number, z: number, out: { x: number; y: number }): void {
    const halfW = this.viewWidth / 2;
    out.x = (x - this.x) / halfW;
    out.y = (y * COS_PITCH - (z - this.z) * SIN_PITCH) / (halfW / this.aspect);
  }

  private clampWidth(width: number): number {
    const max = this.maxViewWidth();
    return Math.min(max, Math.max(Math.min(MIN_VIEW_WIDTH, max), width));
  }

  /**
   * Keeps the view over the map. When the view is smaller than the map the centre may
   * go {@link OVERSCROLL} metres past the edge; when it is larger the map is centred.
   */
  private clampCentre(): void {
    this.x = clampAxis(this.x, this.bounds.width, this.viewWidth);
    this.z = clampAxis(this.z, this.bounds.depth, this.groundDepth);
  }

  private apply(): void {
    const halfW = this.viewWidth / 2;
    const halfH = halfW / this.aspect;
    const cam = this.camera;
    cam.left = -halfW;
    cam.right = halfW;
    cam.top = halfH;
    cam.bottom = -halfH;
    // Camera sits south of and above the target looking north and down.
    cam.position.set(this.x, DISTANCE * SIN_PITCH, this.z + DISTANCE * COS_PITCH);
    cam.lookAt(this.x, 0, this.z);
    cam.updateProjectionMatrix();
  }
}

function clampAxis(value: number, mapSize: number, viewSize: number): number {
  const half = viewSize / 2;
  if (half * 2 >= mapSize - 1e-6) return mapSize / 2;
  const min = Math.min(half - OVERSCROLL, mapSize / 2);
  const max = Math.max(mapSize - half + OVERSCROLL, mapSize / 2);
  return Math.min(max, Math.max(min, value));
}
