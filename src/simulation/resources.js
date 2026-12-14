// Resource contracts belong to the profile, not to a particular arm solver.
export const contracts = {
  Manipulator: ["tcp_path", "joint_path"],
  Gripper: ["set_width"],
  DexterousHand: ["joint_path", "hand_pose"],
  MobileBase: ["drive", "dock"],
  LeggedBase: ["stance", "walk"],
  Sensor: ["read"],
};
export function resourceMap(groups) {
  const mobile = groups.some((g) => g.whole);
  const list = [
    { id: "state", kind: "Sensor", actions: ["read"], source: "simulator" },
  ];
  if (mobile)
    list.push(
      { id: "chassis", kind: "MobileBase", actions: ["drive", "dock"] },
      { id: "torso", kind: "Manipulator", actions: ["joint_path"] },
      { id: "head", kind: "Manipulator", actions: ["joint_path"] },
      {
        id: "head_view",
        kind: "Sensor",
        actions: ["read"],
        source: "virtual_camera",
      },
    );
  for (const g of groups) {
    list.push(
      {
        id: g.id,
        kind: "Manipulator",
        actions: g.active ? ["tcp_path", "joint_path"] : ["tcp_path"],
        joints: g.names,
      },
      {
        id: g.id + "_tool",
        kind: "Gripper",
        actions: ["set_width"],
        opening_m: g.opening,
      },
    );
  }
  return list;
}
export function bindResources(list, requests) {
  const ids = new Set();
  for (const r of list) {
    if (
      !r.id ||
      ids.has(r.id) ||
      !Object.hasOwn(contracts, r.kind) ||
      !r.actions.every((a) => contracts[r.kind].includes(a))
    )
      throw Error("INVALID_PROFILE · " + r.id);
    ids.add(r.id);
  }
  return requests.map(([id, action]) => {
    const r = list.find((r) => r.id === id);
    if (!r?.actions.includes(action))
      throw Error("CAPABILITY_MISSING · " + id + "." + action);
    if (r.busy) throw Error("RESOURCE_BUSY · " + id);
    return { id, action };
  });
}
export function pickBinding(groups, g) {
  return bindResources(resourceMap(groups), [
    ["state", "read"],
    ...(g.whole
      ? [
          ["chassis", "dock"],
          ["torso", "joint_path"],
          ["head", "joint_path"],
        ]
      : []),
    [g.id, "tcp_path"],
    [g.id + "_tool", "set_width"],
  ]);
}
