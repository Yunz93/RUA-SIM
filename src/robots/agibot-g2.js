import {
  g2Groups,
  planStation,
  g2Source,
  jogControls,
  dock,
  approach,
  forwardGroups,
  parked,
  gazePose,
  homeErrors,
  wholeError,
  jointNames,
  tree,
} from "../simulation/g2.js";

export const g2 = {
  switchArm: true,
  bimanual: true,
  headSpeed: (name) => tree.find((j) => j.name === name).velocity,
  preview: planStation,
  station: {
    source: g2Source,
    joints: jointNames,
    jog: jogControls,
    startY: dock + approach,
  },
  postures() {
    const standard = g2Groups();
    return { standard, forward: forwardGroups(standard) };
  },
  initial: parked,
  pose: gazePose,
  jointDegrees(body, name) {
    return (body[7 + jointNames.indexOf(name)] * 180) / Math.PI;
  },
  drive(group, rig, dockSeconds) {
    return { ...group, rig, dockSeconds };
  },
  homeError(reading, group, initial) {
    return homeErrors(reading.whole.body, initial);
  },
  fault(reading) {
    return wholeError(reading?.whole);
  },
  docked(reading) {
    return reading.whole.docking_error_m <= 0.005;
  },
};
