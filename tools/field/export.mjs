import {
  g2Groups,
  wholeDynamics,
  bodyProgram,
  jointNames,
  tree,
  g2Source,
  wheelRadius,
} from "../../src/simulation/g2.js";
import { writeFileSync } from "node:fs";
const groups = g2Groups(),
  driver = wholeDynamics(groups[0], 1);
const parked = bodyProgram(...groups).command(
  1,
  groups[0].initial,
  0.094 / 0.3,
);
writeFileSync(
  new URL("g2.json", import.meta.url),
  JSON.stringify({
    assets: driver.assets,
    source: g2Source,
    wheelRadius,
    bodies: driver.bodies,
    actuators: driver.actuators,
    neutral: driver.neutralPose,
    parked,
    names: jointNames,
    speed: jointNames.map((n) => tree.find((j) => j.name === n).velocity),
    arms: groups.map((g) => ({ side: g.side, joints: g.names, home: g.home })),
  }),
);
