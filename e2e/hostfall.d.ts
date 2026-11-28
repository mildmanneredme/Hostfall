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
      };
      bufferVersions(): number[];
      drawnCounts(): number[];
    };
    stats(): { calls: number; triangles: number };
  };
  /** Stops the 10 Hz snapshot feed; frames keep drawing. */
  pause(): void;
  /** Pushes exactly one snapshot. */
  step(): void;
}

interface Window {
  hostfall?: HostfallDebug;
}
