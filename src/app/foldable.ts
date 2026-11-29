import { planFold, samePlan, type FoldPlan, type Rect } from '../ui/foldLayout';

/**
 * Applies the foldable layout (M9-T4). It reads the viewport segments where the browser has them
 * (`window.viewport.segments`, or the older `visualViewport.segments` / `getWindowSegments()`), sets `data-layout` and the
 * segment rectangles on `#app`, and calls `onChange` when the arrangement changes so the match can
 * pause for the moment of the fold (the initial layout is applied silently). Every read is feature-detected: without the API nothing is
 * set and the size-based layouts in the CSS apply.
 */

interface SegmentSource {
  segments?: readonly DOMRectReadOnly[] | null;
}

function readSegments(): readonly Rect[] | null {
  try {
    // Shipped location first (Chrome 138+), then the earlier proposals.
    const shipped = (window as unknown as { viewport?: SegmentSource }).viewport;
    if (shipped && Array.isArray(shipped.segments)) return shipped.segments;
    const vv = window.visualViewport as (VisualViewport & SegmentSource) | null;
    if (vv && Array.isArray(vv.segments)) return vv.segments;
    const legacy = (window as unknown as { getWindowSegments?: () => readonly Rect[] })
      .getWindowSegments;
    if (typeof legacy === 'function') return legacy.call(window);
  } catch {
    // an unsupported or throwing API means one surface
  }
  return null;
}

const VARS = ['stage', 'overlay'] as const;

export function watchFold(root: HTMLElement, onChange: (plan: FoldPlan) => void): () => void {
  let current = planFold(null);

  function apply(initial = false): void {
    const next = planFold(readSegments());
    if (samePlan(next, current)) return;
    current = next;
    root.dataset['layout'] = next.layout;
    for (const name of VARS) {
      const rect = next[name];
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        const prop = `--fold-${name}-${key}`;
        if (rect) root.style.setProperty(prop, `${rect[key]}px`);
        else root.style.removeProperty(prop);
      }
    }
    if (!initial) onChange(next);
  }

  const queries = [
    '(horizontal-viewport-segments: 2)',
    '(vertical-viewport-segments: 2)',
    '(device-posture: folded)',
  ].flatMap((q) => {
    try {
      return [window.matchMedia(q)];
    } catch {
      return [];
    }
  });
  const onEvent = (): void => apply();
  window.addEventListener('resize', onEvent);
  window.visualViewport?.addEventListener('resize', onEvent);
  for (const q of queries) q.addEventListener?.('change', onEvent);
  apply(true);
  return () => {
    window.removeEventListener('resize', onEvent);
    window.visualViewport?.removeEventListener('resize', onEvent);
    for (const q of queries) q.removeEventListener?.('change', onEvent);
  };
}
