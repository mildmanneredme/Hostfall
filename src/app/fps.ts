/** Counts frames and reports the average rate and frame time once per `intervalMs`. */
export function createFpsMeter(report: (fps: number, frameMs: number) => void, intervalMs = 500) {
  let frames = 0;
  let windowStart = 0;
  return (now: number): void => {
    if (windowStart === 0) windowStart = now;
    frames++;
    const elapsed = now - windowStart;
    if (elapsed >= intervalMs) {
      report(Math.round((frames * 1000) / elapsed), elapsed / frames);
      frames = 0;
      windowStart = now;
    }
  };
}
