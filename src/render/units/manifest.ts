import type { UnitRenderer } from './unitRenderer';
import { UNIT_TYPES } from './unitTypes';

/**
 * The unit model manifest (art doc section 3): which unit types replace their procedural recipe
 * with an imported `.glb`. Keys are unit type names (`compact-rifle`, `skein-crew`, ...); a type
 * that is absent, or whose model fails to load, keeps its recipe, so the manifest can only add art.
 */
export interface UnitModelEntry {
  /** Path of the `.glb`, relative to the manifest. */
  readonly glb: string;
  readonly height?: number;
  readonly yawDegrees?: number;
}

export interface UnitManifest {
  readonly units: Readonly<Record<string, UnitModelEntry>>;
}

export interface UnitModelReport {
  readonly loaded: readonly string[];
  readonly failed: readonly { readonly name: string; readonly error: string }[];
}

export function parseUnitManifest(value: unknown): UnitManifest {
  const units: Record<string, UnitModelEntry> = {};
  const raw = (value as { units?: unknown } | null)?.units;
  if (raw && typeof raw === 'object') {
    for (const [name, entry] of Object.entries(raw as Record<string, unknown>)) {
      const e = entry as Partial<UnitModelEntry> | null;
      if (!e || typeof e.glb !== 'string') continue;
      units[name] = {
        glb: e.glb,
        ...(typeof e.height === 'number' ? { height: e.height } : {}),
        ...(typeof e.yawDegrees === 'number' ? { yawDegrees: e.yawDegrees } : {}),
      };
    }
  }
  return { units };
}

/**
 * Loads the manifest at `manifestUrl` and swaps in every model it lists. The importer (three's
 * glTF loader and the mesh simplifier) is a dynamic `import()`, fetched only when the manifest
 * has at least one entry. A missing manifest is not an error: everything stays procedural.
 */
export async function loadUnitModels(
  units: Pick<UnitRenderer, 'setUnitAssets'>,
  manifestUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<UnitModelReport> {
  const response = await fetchFn(manifestUrl);
  if (!response.ok) return { loaded: [], failed: [] };
  const manifest = parseUnitManifest(await response.json());
  const names = Object.keys(manifest.units);
  if (names.length === 0) return { loaded: [], failed: [] };
  const { importGlbUnit } = await import('./gltf/importGlb');
  const loaded: string[] = [];
  const failed: { name: string; error: string }[] = [];
  for (const name of names) {
    const entry = manifest.units[name]!;
    try {
      const index = UNIT_TYPES.findIndex((t) => t.name === name);
      if (index < 0) throw new Error(`unknown unit type "${name}"`);
      const glbResponse = await fetchFn(
        new URL(entry.glb, new URL(manifestUrl, globalThis.location?.href)).href,
      );
      if (!glbResponse.ok) throw new Error(`${entry.glb}: HTTP ${glbResponse.status}`);
      const set = await importGlbUnit(await glbResponse.arrayBuffer(), {
        ...(entry.height !== undefined ? { height: entry.height } : {}),
        ...(entry.yawDegrees !== undefined ? { yawDegrees: entry.yawDegrees } : {}),
      });
      units.setUnitAssets(index, set);
      loaded.push(name);
    } catch (error) {
      failed.push({ name, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { loaded, failed };
}
