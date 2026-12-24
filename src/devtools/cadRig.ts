import { Box3, Euler, type Object3D, Vector3 } from 'three';
import { CLIPS } from '../render/units/placeholder';
import { PoseBuffer } from '../render/units/procedural/skeleton';
import { WARDEN_SKELETON, wardenMotion } from '../render/units/procedural/warden';

/**
 * Plays the game's own humanoid motions (`wardenMotion`: idle, walk, attack, die) on a rigid-part glTF made by
 * `tools/cad-import/rig-split.mjs` (rig spec: `docs/art/rigged-cad-parts.md`). Lab only: the game bakes the same
 * motions into vertex animation textures; here the part nodes are rotated directly so the model can be inspected.
 */
export interface CadRigDriver {
  /** Poses the model for `clip` (0 idle, 1 walk, 2 attack, 3 die) `seconds` after the clip started. */
  update(clip: number, seconds: number): void;
}

export function attachCadRig(model: Object3D): CadRigDriver | null {
  const bones = WARDEN_SKELETON.bones.map((b) => model.getObjectByName(b.name) ?? null);
  if (bones.some((b) => b === null)) return null;
  const rest = bones.map((b) => b!.position.clone());
  const feet = [WARDEN_SKELETON.index('footL'), WARDEN_SKELETON.index('footR')].map(
    (i) => bones[i]!,
  );
  const motion = wardenMotion('carry');
  const pose = new PoseBuffer(WARDEN_SKELETON.count);
  const euler = new Euler(0, 0, 0, 'YZX'); // the skeleton's R = Ry * Rz * Rx
  const box = new Box3();
  const v = new Vector3();
  const baseY = model.position.y;
  // The Warden's motions bob and drop the hips in metres for a 0.95 m hip; scale them to this model's hips.
  const posScale = rest[0]!.y / 0.95;
  return {
    update(clip, seconds) {
      const info = CLIPS[clip] ?? CLIPS[0]!;
      const frames = info.loop ? info.frames : info.frames - 1;
      const raw = (seconds * info.fps) / frames;
      // The one-shot holds its last frame for a while, then restarts so it can be watched again.
      const p = info.loop ? raw % 1 : Math.min(1, raw % 2.5);
      pose.clear();
      motion(clip, p, pose);
      bones.forEach((b, i) => {
        euler.set(pose.rot[i * 3]!, pose.rot[i * 3 + 1]!, pose.rot[i * 3 + 2]!);
        b!.quaternion.setFromEuler(euler);
        b!.position
          .copy(rest[i]!)
          .add(
            v.set(
              pose.pos[i * 3]! * posScale,
              pose.pos[i * 3 + 1]! * posScale,
              pose.pos[i * 3 + 2]! * posScale,
            ),
          );
      });
      model.position.y = baseY;
      model.updateMatrixWorld(true);
      // Idle and walk plant the lowest sole on the floor; the other clips only lift out of it (as the game's bake does).
      if (clip <= 1) {
        box.makeEmpty();
        for (const f of feet) box.expandByObject(f, true);
        model.position.y = baseY - box.min.y;
      } else {
        box.setFromObject(model, true);
        if (box.min.y < 0) model.position.y = baseY - box.min.y;
      }
    },
  };
}
