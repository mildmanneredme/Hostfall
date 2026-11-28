/// <reference lib="webworker" />
import { SimHost } from '../sim/host';
import type { FromWorker, ToWorker } from '../sim/protocol';

// Message loop only (architecture doc section 3): all logic lives in SimHost.
const scope = self as unknown as DedicatedWorkerGlobalScope;
const host = new SimHost(
  (message: FromWorker, transfer: ArrayBuffer[]) => scope.postMessage(message, transfer),
  () => performance.now(),
);
scope.onmessage = (event: MessageEvent<ToWorker>) => host.handle(event.data);
setInterval(() => host.pump(), 8);
