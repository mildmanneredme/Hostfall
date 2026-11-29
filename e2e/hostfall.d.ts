/** The `?debug` handle that app/main.ts exposes for tests. */
interface HostfallDebug {
  camera: {
    centreX: number;
    centreZ: number;
    width: number;
    maxViewWidth(): number;
    panTo(x: number, z: number): void;
    setWidth(width: number): void;
  };
  stage: {
    units: {
      stats: {
        snapshotWrites: number;
        soldiers: number;
        drawn: number;
        squads: number;
        culledSquads: number;
        lod: number;
        blobs: number;
        standards: number;
      };
      group: { getObjectByName(name: string): { visible: boolean } | undefined };
      bufferVersions(): number[];
      drawnCounts(): number[];
    };
    decor: { group: { children: { visible: boolean }[] } };
    fx: { particles: { group: { children: { visible: boolean }[] } } };
    stats(): { calls: number; triangles: number };
    postPasses(): number;
    loadModels(
      url: string,
    ): Promise<{ loaded: string[]; failed: { name: string; error: string }[] }>;
    postMismatchedFrames(): number;
    postReady(): Promise<void>;
  };
  /** Stops applying worker snapshots (the sim keeps running); frames keep drawing. */
  pause(): void;
  /** Applies exactly the next worker snapshot; resolves once it is applied. */
  step(): Promise<void>;
  input: {
    intents: { type: string; [key: string]: unknown }[];
    mapper: { modes: Record<string, boolean> };
    camera: {
      setEdgeScroll(enabled: boolean): void;
      readonly coasting: boolean;
      update(now: number): void;
    };
    groups: { size(n: number): number };
    settings(): { edgeScroll: boolean; haptics: boolean };
    bindings: { chords(action: string): string[] };
    emit(intent: { type: string; [key: string]: unknown }): void;
    hold(): void;
    orders: {
      segments(): number;
      tracked(id: number): { kind: number; x: number; z: number }[];
    };
    selection: {
      ids(): number[];
      squads(): { id: number; owner: number; type: number; count: number; x: number; z: number }[];
      rings(): number;
      /** Canvas-relative px of a ground point. */
      toScreen(x: number, z: number): { x: number; y: number };
    };
  };
  accessibility(): { palette: string; calm: boolean; team: number[][]; zoom: string };
  bridge: {
    setPaused(paused: boolean): void;
    setSpeed(speed: number): void;
    latest(): {
      tick: number;
      soldiers: number;
      squads: number;
      paused: boolean;
      speed: number;
    } | null;
  };
}

interface Window {
  hostfall?: HostfallDebug;
}
