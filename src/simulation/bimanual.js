// Each plan owns its own IK seed and knot times. Sampling beyond the end
// holds the final command while the other hand completes its path.
export function combinePlans(groups, arm, primary, secondary, previous) {
  const other = 1 - arm,
    g = groups[other];
  const hold = previous?.[other] ?? {
    p: g.home,
    q: g.initial,
    width: g.opening / 0.3,
  };
  const binding = [...primary.binding];
  for (const ref of secondary?.binding ?? [])
    if (!binding.some((b) => b.id === ref.id && b.action === ref.action))
      binding.push(ref);
  return {
    ...primary,
    arm,
    binding,
    otherTrace: secondary?.trace,
    segmentsByArm: {
      [primary.group.id]: primary.segments,
      [g.id]: secondary?.segments,
    },
    until: Math.max(primary.until, secondary?.until ?? 0),
    timings: secondary
      ? [primary, secondary].flatMap((p) =>
          p.timings.map((t) => ({ ...t, arm: p.group.id })),
        )
      : primary.timings,
    command(t) {
      const a = primary.command(t),
        b = secondary ? secondary.command(t) : hold;
      return { ...a, arms: arm ? [b, a] : [a, b] };
    },
  };
}

export function* repair(intent, detail) {
  if (detail.endpoint) return;
  const both = intent.action === "move_dual";
  const side = detail.arm;
  const path = both ? intent[side] : intent;
  if (!path?.points) return;
  const i = detail.point_index;
  if (detail.failed_tcp_xyz_m) {
    // Keep the same endpoints and preflight each lower arc before execution.
    const arc = path.points[i]?.arc_m;
    if (!(arc > 0) || detail.path_fraction === 1) return;
    for (const arc_m of [arc / 2, 0]) {
      const points = path.points.map((p, j) => (j === i ? { ...p, arc_m } : p));
      yield both
        ? { ...intent, [side]: { ...path, points } }
        : { ...intent, points };
    }
    return;
  }
  if (!detail.collision) return;
  // Use a vertical detour for fixtures. If both hands converge in the
  // shared workspace, the second attempt shifts one arm in time instead.
  const armPair =
    both &&
    [detail.part_a, detail.part_b].every((name) =>
      /^(left_arm|right_arm|arm_|gripper_)/.test(name),
    );
  for (const height of armPair ? [0.06] : [0.06, 0.14]) {
    const points = path.points.map((p, j) =>
      j === i ? { ...p, arc_m: Math.max(0, p.arc_m ?? 0) + height } : p,
    );
    if (!points[i]) return;
    yield both
      ? { ...intent, [side]: { ...path, points } }
      : { ...intent, points };
  }
  if (armPair && path.points.length < 12) {
    const points = path.points.slice();
    points.splice(i, 0, {
      duration_s: Math.min(2, Math.max(0.4, (points[i].duration_s ?? 2) / 2)),
    });
    yield { ...intent, [side]: { ...path, points } };
  }
}
