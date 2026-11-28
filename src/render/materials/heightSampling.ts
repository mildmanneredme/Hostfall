/**
 * GLSL shared by every shader that follows the terrain surface. The height texture holds
 * one sample per texel centre; `uMapSize` is the map side in metres and `uSamples` the
 * texture size. Declare the uniforms with {@link heightUniforms} and include this snippet.
 */
export const HEIGHT_GLSL = /* glsl */ `
uniform sampler2D uHeight;
uniform vec2 uSamples;
uniform float uMapSize;

float heightAt(vec2 xz) {
  vec2 t = clamp(xz / uMapSize, 0.0, 1.0) * (uSamples - 1.0) + 0.5;
  return texture2D(uHeight, t / uSamples).r;
}
`;
