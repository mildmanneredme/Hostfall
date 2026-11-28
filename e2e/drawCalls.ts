import type { Page } from '@playwright/test';

/**
 * Visible draw calls that are not terrain, cloud sea or soldiers: the scenery kinds in view
 * (decor, up to 3 plus grass) and the grounding meshes (blob shadows, standards) and the particle mesh. Subtracting
 * them from the frame's total leaves the terrain and unit calls, which tests assert exactly.
 */
export function extraCalls(page: Page): Promise<number> {
  return page.evaluate(() => {
    const stage = window.hostfall!.stage;
    let n = 0;
    for (const child of stage.decor.group.children) if (child.visible) n++;
    for (const child of stage.fx.particles.group.children) if (child.visible) n++;
    for (const name of ['blob-shadows', 'standards']) {
      if (stage.units.group.getObjectByName(name)?.visible) n++;
    }
    return n;
  });
}
