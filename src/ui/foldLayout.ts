/**
 * Foldable layouts (M9-T4, input doc section 4). Pure: given the viewport segments the browser
 * reports (or none), say how the battlefield and the controls divide the screen. A browser without
 * the Viewport Segments API reports none, and the size-based layouts in the CSS apply unchanged.
 */

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** `single`: one surface. `spanned`: two segments side by side (a vertical hinge). `tabletop`: stacked. */
export type FoldLayout = 'single' | 'spanned' | 'tabletop';

export interface FoldPlan {
  readonly layout: FoldLayout;
  /** Where the battlefield goes. */
  readonly stage: Rect | null;
  /** Where every control goes; nothing interactive is placed under the hinge. */
  readonly overlay: Rect | null;
}

const SINGLE: FoldPlan = { layout: 'single', stage: null, overlay: null };

function valid(r: Rect | undefined): r is Rect {
  return (
    r !== undefined &&
    Number.isFinite(r.x) &&
    Number.isFinite(r.y) &&
    Number.isFinite(r.width) &&
    Number.isFinite(r.height) &&
    r.width > 0 &&
    r.height > 0
  );
}

/**
 * Two segments side by side: the battlefield takes the first (left), the controls the second.
 * Stacked: the battlefield takes the top, the controls the bottom. Anything else, one surface.
 */
export function planFold(segments: readonly Rect[] | null | undefined): FoldPlan {
  if (!segments || segments.length !== 2) return SINGLE;
  const [a, b] = segments;
  if (!valid(a) || !valid(b)) return SINGLE;
  const EPS = 0.5;
  if (b.x >= a.x + a.width - EPS && Math.abs(a.y - b.y) < EPS) {
    return { layout: 'spanned', stage: a, overlay: b };
  }
  if (b.y >= a.y + a.height - EPS && Math.abs(a.x - b.x) < EPS) {
    return { layout: 'tabletop', stage: a, overlay: b };
  }
  return SINGLE;
}

export function samePlan(a: FoldPlan, b: FoldPlan): boolean {
  const eq = (p: Rect | null, q: Rect | null): boolean =>
    p === q ||
    (p !== null &&
      q !== null &&
      p.x === q.x &&
      p.y === q.y &&
      p.width === q.width &&
      p.height === q.height);
  return a.layout === b.layout && eq(a.stage, b.stage) && eq(a.overlay, b.overlay);
}
