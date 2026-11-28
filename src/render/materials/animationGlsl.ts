import { Vector4 } from 'three';

/**
 * GLSL shared by the soldier shaders that play baked clips. `aAnim.x` is the clip id and
 * `aAnim.y` the time the clip started; `seed` desynchronises looping soldiers.
 */
export const ANIM_GLSL = /* glsl */ `
uniform float uTime;
uniform vec4 uClips[4]; // per clip: first frame, frame count, fps, loop

vec4 clipOf(float clipId) {
  return uClips[int(clamp(clipId + 0.5, 0.0, 3.0))];
}

// Frame index within the clip: loops wrap, one-shots hold their last frame.
float clipFrame(vec4 clip, float startTime, float seed) {
  float elapsed = max(uTime - startTime, 0.0) * clip.z;
  return clip.w > 0.5
      ? mod(floor(elapsed + seed * clip.y / 256.0), clip.y)
      : min(floor(elapsed), clip.y - 1.0);
}
`;

/** Converts a clip table (four floats per clip) into the vec4 array the shaders expect. */
export function clipUniform(table: Float32Array, fpsScale = 1): Vector4[] {
  const out: Vector4[] = [];
  for (let i = 0; i < table.length; i += 4) {
    out.push(new Vector4(table[i], table[i + 1], (table[i + 2] ?? 0) * fpsScale, table[i + 3]));
  }
  return out;
}
