import { signal } from '@preact/signals';

/** UI-facing state written by app/ and read by components. */
export const fps = signal(0);
