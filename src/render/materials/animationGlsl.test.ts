import { describe, expect, it } from 'vitest';
import { ANIM_GLSL, clipFrameCpu } from './animationGlsl';

const walk = { frames: 16, fps: 12, loop: true };
const die = { frames: 12, fps: 12, loop: false };

describe('clipFrameCpu with a frame step (L1 half update rate)', () => {
  it('keeps the clip duration: L1 completes a loop in the same time as L0', () => {
    // 16 frames at 12 fps is 1.333 s whichever step is used.
    expect(clipFrameCpu(walk, 1.3, 0, 1)).toBe(15);
    expect(clipFrameCpu(walk, 1.3, 0, 2)).toBe(14);
    expect(clipFrameCpu(walk, 1.34, 0, 1)).toBe(0);
    expect(clipFrameCpu(walk, 1.34, 0, 2)).toBe(0);
  });

  it('picks the same frame as L0 to within the step, so switching LOD does not jump phase', () => {
    for (let t = 0; t < 4; t += 0.013) {
      for (const seed of [0, 37, 200]) {
        const full = clipFrameCpu(walk, t, seed, 1);
        const half = clipFrameCpu(walk, t, seed, 2);
        expect(full - half).toBeGreaterThanOrEqual(0);
        expect(full - half).toBeLessThan(2);
        expect(half % 2).toBe(0);
      }
    }
  });

  it('a one-shot clip still ends on its true last frame at either step', () => {
    expect(clipFrameCpu(die, 10, 0, 1)).toBe(11);
    expect(clipFrameCpu(die, 10, 0, 2)).toBe(11);
    expect(clipFrameCpu(die, 0.5, 0, 2)).toBe(6);
  });

  it('is the rule the shader implements (the GLSL declares and applies the step)', () => {
    expect(ANIM_GLSL).toContain('uniform float uFrameStep');
    expect(ANIM_GLSL).toContain('floor(frame / uFrameStep) * uFrameStep');
  });
});
