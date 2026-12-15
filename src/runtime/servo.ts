import { expandServo } from "./kernel.ts";
type Invoke = (name: string, args: Uint8Array) => Promise<ArrayBuffer>;
type ArmTargets = { q: number[]; width: number }[];
export interface ServoProgram {
  inputs: number;
  mapping: Float64Array;
  sample: (
    time: number,
    angles: number[],
    gap: number,
    width: Float64Array,
    arms?: ArmTargets,
  ) => void;
}
// One IPC round trip per solver batch. Never send a model, key, XML, or a
// planner action across the native controller boundary.
export function servoPacket(program: ServoProgram, count: number) {
  const { inputs, mapping } = program;
  const packet = new Float64Array(2 + mapping.length + inputs * count);
  packet[0] = inputs;
  packet[1] = mapping.length / 3;
  packet.set(mapping, 2);
  return {
    packet,
    row: (i: number) => {
      const start = 2 + mapping.length + i * inputs;
      return packet.subarray(start, start + inputs);
    },
  };
}
export async function nativeServo(packet: Float64Array, invoke: Invoke) {
  const result = await invoke(
    "servo_batch",
    new Uint8Array(packet.buffer, packet.byteOffset, packet.byteLength),
  );
  const commands = new Float64Array(result);
  const expected =
    ((packet.length - 2 - packet[1] * 3) / packet[0]) * packet[1];
  if (commands.length !== expected)
    throw Error("Invalid native servo response");
  return commands;
}
export function directServo(program: ServoProgram) {
  const { packet, row } = servoPacket(program, 1);
  return (time: number, q: number[], gap: number, arms?: ArmTargets) => {
    program.sample(time, q, gap, row(0), arms);
    return expandServo(packet);
  };
}
