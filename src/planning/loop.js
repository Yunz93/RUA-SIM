export { ControlLoop, maxRounds } from "./control-loop.ts";
export const labels = {
  goal: "解析指令",
  move_head: "转头观察",
  move_dual: "双臂同步",
  move_tcp: "移动末端",
  set_gripper: "调整夹爪",
  wait: "保持姿态",
  move_base: "移动底盘",
  set_posture: "调整姿态",
  park_arm: "收回手臂",
  pair: "定位交换物体",
  transfer: "交换搬运",
  observe: "重新观察",
  finish: "确认完成",
  ask_user: "等待调整",
  approach: "接近目标",
  replan: "重新定位",
  grip: "标准抓取",
  grip_firm: "加强夹持",
  carry: "抬升搬运",
  carry_low: "降低搬运弧高",
  carry_firm: "收紧后搬运",
  release: "释放并返回",
  retry: "从当前位置重试",
  stop: "终止",
};

export { actionsFor } from "./tasks/offline.js";

export function liveObservation(objects, neutral = false) {
  return objects.map((o) => ({
    id: o.id,
    name: o.name,
    ...(neutral
      ? {
          kind: o.kind,
          ...(o.rotation
            ? {
                quat: [
                  o.rotation[0],
                  -o.rotation[2],
                  o.rotation[1],
                  o.rotation[3],
                ],
              }
            : { yaw_deg: o.yaw_deg ?? 0 }),
          support_z_m: o.support_z_m,
          wall_thickness_m: o.wall_thickness_m,
          mass_kg: o.kind === "tray" ? undefined : (o.mass ?? 0.12),
        }
      : { role: o.kind === "tray" ? "destination" : "target" }),
    xyz_m: [o.x * 0.3, -o.z * 0.3, (o.y + o.h / 2) * 0.3].map(
      (n) => +n.toFixed(5),
    ),
    size_m: [o.w, o.d, o.h].map((n) => +(n * 0.3).toFixed(5)),
  }));
}
