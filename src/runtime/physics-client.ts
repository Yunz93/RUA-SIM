import type { Batch, Samples } from "./physics-batch.ts";
import { nativeServo } from "./servo.ts";

declare const __RUA_WORKER__: string;
let worker: Worker | undefined;
let seq = 0;
let station = 0;
let pending: ((e?: Error, result?: Samples) => void) | undefined;
export const sessionID = () => ++seq;
function disable(err: Error) {
  worker?.terminate();
  worker = undefined;
  station = 0;
  pending?.(err);
  console.warn(
    "Background simulation unavailable. Using the local solver.",
    err,
  );
}
export function startPhysicsWorker(wasm: Uint8Array) {
  if (
    typeof __RUA_WORKER__ === "undefined" ||
    typeof Worker === "undefined" ||
    worker
  )
    return;
  const url = URL.createObjectURL(
    new Blob([__RUA_WORKER__], { type: "text/javascript" }),
  );
  try {
    worker = new Worker(url, { name: "RUA SIM · MuJoCo" });
    worker.onerror = (e) => disable(new Error(e.message));
    worker.onmessageerror = () => disable(new Error("Invalid worker reply"));
    worker.onmessage = ({ data }) => {
      if (data.ready) return;
      if (data.error) disable(new Error(data.error));
      else pending?.(undefined, data.samples);
    };
    worker.postMessage({ wasm });
  } catch (e) {
    disable(e as Error);
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function releasePhysics(id: number) {
  if (station === id) {
    worker?.postMessage({ release: id });
    station = 0;
  }
}
export function available() {
  return !!worker && !pending;
}
export async function runBatch(batch: Batch): Promise<Samples | undefined> {
  const invoke = (
    globalThis as typeof globalThis & {
      __TAURI__?: { core?: { invoke?: Parameters<typeof nativeServo>[1] } };
    }
  ).__TAURI__?.core?.invoke;
  if (batch.program && invoke) {
    batch.controls = await nativeServo(batch.controls, invoke);
    batch.program = false;
  }
  const owner = worker;
  if (!owner || pending) return;
  if (station === batch.id) delete batch.xml;
  station = batch.id;
  return new Promise((resolve) => {
    const timer = setTimeout(
      () => disable(new Error("Physics worker timeout")),
      10000,
    );
    pending = (_error, result) => {
      clearTimeout(timer);
      pending = undefined;
      resolve(result);
    };
    try {
      owner.postMessage(batch, [batch.controls.buffer]);
    } catch (e) {
      disable(e as Error);
    }
  });
}
