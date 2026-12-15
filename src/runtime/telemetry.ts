interface Point {
  x: number;
  y: number;
  z: number;
}
interface Body extends Point {
  id: string;
  kind: string;
  h: number;
}
interface Reading {
  time: number;
  fault?: string;
  p: Point;
  width: number;
  whole?: unknown;
  q?: number[];
  height: number;
  contacts: number;
  fingerContacts: number;
}
interface Source {
  advance: (until: number, command: Command) => Reading;
}
type Command = (time: number) => { q?: number[] };
interface Options {
  sim: Source;
  command: Command;
  until: number;
  objects: Body[];
  metrics: unknown[];
  tcpHeight?: (sample: Reading) => number;
  feedback: (q: number[]) => unknown;
}
// 20 Hz reporting uses solver ticks, independent of playback and display rate.
export function sampleMotion({
  sim,
  command,
  until,
  objects,
  metrics,
  tcpHeight,
  feedback,
}: Options) {
  for (let k = metrics.length + 1; k <= Math.floor(until * 20 + 1e-6); k++) {
    const sample = sim.advance(k / 20, command);
    if (sample.fault) return sample;
    metrics.push({
      time: sample.time,
      height: tcpHeight ? tcpHeight(sample) : sample.height,
      contacts: tcpHeight ? sample.fingerContacts : sample.contacts,
      width: sample.width * 0.3,
      actual_xyz_m: [sample.p.x * 0.3, -sample.p.z * 0.3, sample.p.y * 0.3],
      object_xyz_m: Object.fromEntries(
        objects
          .filter((o) => o.kind !== "tray")
          .map((o) => [o.id, [o.x * 0.3, -o.z * 0.3, (o.y + o.h / 2) * 0.3]]),
      ),
      whole: sample.whole,
      joint_feedback: sample.whole
        ? sample.q
        : sample.q
          ? feedback(sample.q)
          : undefined,
      joint_setpoint: command(sample.time).q,
    });
  }
  return sim.advance(until, command);
}
