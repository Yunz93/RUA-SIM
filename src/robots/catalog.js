// Analytic rigs use viewport units (0.3 m) for geometry. Tool limits are SI.
const overhead = { kind: "fixed", position: [0, 3.25, 1.42], aim: [0, 0, 0] };
const singleArm = {
  controller: "analytic",
  camera: overhead,
  opening: 0.138,
  L: 1.5,
  R: 1.32,
  count: 6,
  arms: [{ id: "arm", base: [-0.99, -0.18], home: [0.41, 1.05, 0.39] }],
};
export const robots = {
  6: {
    ...singleArm,
    code: "EL-6",
    name: "六轴单臂",
    description: "固定基座 · 平行夹爪",
  },
  7: {
    ...singleArm,
    code: "EL-7",
    name: "七轴单臂",
    description: "冗余臂姿态 · 平行夹爪",
    L: 1.52,
    R: 1.36,
    count: 7,
    twist: 0.23,
    arms: [{ ...singleArm.arms[0], id: "manipulator" }],
  },
  2: {
    ...singleArm,
    code: "EL-Duo",
    name: "双臂机器人",
    description: "双执行组 · 自动选臂，单臂执行",
    L: 1.36,
    R: 1.23,
    arms: [
      { id: "left_arm", base: [-1.32, -0.7], home: [-0.65, 0.8, -0.2] },
      { id: "right_arm", base: [1.36, -0.92], home: [0.65, 0.8, -0.2] },
    ],
  },
  custom: {
    code: "URDF",
    name: "导入机械臂",
    description: "URDF · 关节位置伺服",
    controller: "serial",
    camera: overhead,
  },
  g2: {
    code: "AgiBot",
    name: "智元 G2",
    controller: "g2",
    station: 3,
    camera: {
      kind: "head",
      position: [0.128, 0, 0.05],
      aim: [1, 0, -0.62],
      limits: { pan: [-44, 44], tilt: [0, 29] },
      joints: { pan: "idx11_head_joint1", tilt: "idx13_head_joint3" },
    },
    poseReadouts: {
      躯干屈伸: "idx02_body_joint2",
      头部俯仰: "idx13_head_joint3",
      左臂肘关节: "idx24_arm_l_joint4",
      右臂肘关节: "idx64_arm_r_joint4",
    },
    resources: [
      { id: "chassis", kind: "MobileBase", actions: ["dock"] },
      { id: "torso", kind: "Manipulator", actions: ["joint_path"] },
      { id: "head", kind: "Manipulator", actions: ["joint_path"] },
      {
        id: "head_view",
        kind: "Sensor",
        actions: ["read"],
        source: "virtual_camera",
      },
    ],
    requires: [
      ["chassis", "dock"],
      ["torso", "joint_path"],
      ["head", "joint_path"],
    ],
  },
};
export const isStation = (type) => robots[type]?.station !== undefined;
export const bases = (type) => robots[type].arms.map((a) => a.base);
