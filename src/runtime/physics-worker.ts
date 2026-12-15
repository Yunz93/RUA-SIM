import loadMujoco, { type MjModel, type MjData } from "@mujoco/mujoco";
import { integrate, type Batch } from "./physics-batch.ts";

let engine: ReturnType<typeof loadMujoco>;
let station: { model: MjModel; data: MjData; id: number } | undefined;
function closeStation() {
  station?.data.delete();
  station?.model.delete();
  station = undefined;
}
self.onmessage = async (
  event: MessageEvent<{ wasm: Uint8Array } | Batch | { release: number }>,
) => {
  const b = event.data;
  try {
    if ("wasm" in b) {
      engine = loadMujoco({
        wasmBinary: b.wasm,
        locateFile: (name: string) => name,
      });
      await engine;
      self.postMessage({ ready: true });
      return;
    }
    if ("release" in b) {
      if (station?.id === b.release) closeStation();
      return;
    }
    const mj = await engine;
    if (b.xml) {
      closeStation();
      const model = mj.MjModel.from_xml_string(b.xml);
      try {
        station = { id: b.id, model, data: new mj.MjData(model) };
      } catch (err) {
        model.delete();
        throw err;
      }
    }
    if (!station || station.id !== b.id) throw Error("Unknown physics session");
    const samples = integrate(mj, station.model, station.data, b);
    self.postMessage(
      { samples },
      {
        transfer: [
          samples.poses.buffer,
          samples.velocities.buffer,
          samples.jaws.buffer,
        ],
      },
    );
  } catch (err) {
    self.postMessage({ error: String(err) });
  }
};
