// Compatibility entry for local demos and field tooling. Autonomous sessions
// open the unscored plant directly.
import { createPlant } from "./plant.js";
import { placementMonitor } from "./scoring.js";
export { loadPhysics, stationXML } from "./plant.js";
export { dt } from "./servo.js";
export { ends, carry, trajectory } from "./offline-motion.js";
export function dynamics(
  mj,
  objects,
  bases,
  friction,
  target,
  home,
  destination,
  group = null,
  continuous = false,
) {
  const monitor = placementMonitor(target, destination, continuous);
  const plant = createPlant(mj, {
    objects,
    bases,
    friction,
    home,
    group,
    monitor,
  });
  let retry = false;
  return {
    ...plant,
    advance(until, command) {
      const reading = plant.advance(
        until,
        retry && !group?.rig
          ? (time) => ({ ...command(time), driveTime: Math.max(1, time) })
          : command,
      );
      return { ...reading, ...monitor.read() };
    },
    selectTransfer(next, object, goal) {
      if (!plant.body(object)) throw Error("交换物体不在工位");
      plant.selectArm(next);
      monitor.select(object, goal);
    },
    settled: (obj, goal) => monitor.settled(plant.body(obj), goal),
    watchPlacement: monitor.watch,
    retry() {
      retry = true;
      plant.resetClock();
      monitor.reset();
    },
    moveTarget(item) {
      monitor.disturb();
      plant.moveTarget(item);
    },
  };
}
