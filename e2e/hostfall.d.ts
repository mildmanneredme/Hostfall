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
  stage: { units: { stats: { snapshotWrites: number }; bufferVersions(): number[] } };
  /** Stops the 10 Hz snapshot feed; frames keep drawing. */
  pause(): void;
  /** Pushes exactly one snapshot. */
  step(): void;
}

interface Window {
  hostfall?: HostfallDebug;
}
