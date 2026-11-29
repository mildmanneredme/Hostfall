/**
 * Reduced motion (M9-T6). One shared uniform object that every ambient animation reads: banner
 * cloth waving, ember flicker and mote drift, the turning selection dashes, and the production
 * glow's pulse. 1 holds them still (steady, no flashing); 0 is the normal look. The game has no
 * camera shake and no full-screen flashes, so nothing else needs switching off. Gait animation and
 * combat effects are not "ambient": they carry gameplay information and stay.
 */
export const CALM_UNIFORM: { value: number } = { value: 0 };

export function setCalmMotion(on: boolean): void {
  CALM_UNIFORM.value = on ? 1 : 0;
}
