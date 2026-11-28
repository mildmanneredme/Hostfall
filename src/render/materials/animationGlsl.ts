import { Vector4 } from 'three';

/**
 * GLSL shared by the soldier shaders that play baked clips. `aAnim.x` is the clip id and
 * `aAnim.y` the time the clip started; `seed` desynchronises looping soldiers.
 */
export const ANIM_GLSL = /* glsl */ `
uniform float uTime;
uniform vec4 uClips[4]; // per clip: first frame, frame count, fps, loop
uniform float uFrameStep; // 1 plays every frame; 2 updates every other frame (L1), same duration

vec4 clipOf(float clipId) {
  return uClips[int(clamp(clipId + 0.5, 0.0, 3.0))];
}

// Frame index within the clip: loops wrap, one-shots hold their last frame. A frame step
// above 1 quantises the index, so the clip keeps its duration and just updates less often.
float clipFrame(vec4 clip, float startTime, float seed) {
  float elapsed = max(uTime - startTime, 0.0) * clip.z;
  float frame = clip.w > 0.5
      ? mod(floor(elapsed + seed * clip.y / 256.0), clip.y)
      : min(floor(elapsed), clip.y - 1.0);
  float stepped = floor(frame / uFrameStep) * uFrameStep;
  return (clip.w > 0.5 || frame < clip.y - 1.0) ? stepped : frame;
}
`;

/** Converts a clip table (four floats per clip) into the vec4 array the shaders expect. */
export function clipUniform(table: Float32Array): Vector4[] {
  const out: Vector4[] = [];
  for (let i = 0; i < table.length; i += 4) {
    out.push(new Vector4(table[i], table[i + 1], table[i + 2], table[i + 3]));
  }
  return out;
}

/**
 * TypeScript twin of `clipFrame` in {@link ANIM_GLSL}, kept in step by hand so the frame
 * selection rules can be tested without a GPU.
 */
export function clipFrameCpu(
  clip: { frames: number; fps: number; loop: boolean },
  elapsedSeconds: number,
  seed: number,
  frameStep: number,
): number {
  const elapsed = Math.max(elapsedSeconds, 0) * clip.fps;
  const frame = clip.loop
    ? Math.floor(elapsed + (seed * clip.frames) / 256) % clip.frames
    : Math.min(Math.floor(elapsed), clip.frames - 1);
  const stepped = Math.floor(frame / frameStep) * frameStep;
  return clip.loop || frame < clip.frames - 1 ? stepped : frame;
}
