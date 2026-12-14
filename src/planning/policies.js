// Optional System 1 boundary. Gateways translate these JSON envelopes to native
// preprocessing, units and transports. No WebSocket is opened by the workbench.
export const policyTypes = {
  pi05: { label: "π₀.₅ / OpenPI", cameras: ["scene", "wrist"], groups: 1 },
  lingbot: {
    label: "LingBot-VLA",
    cameras: ["scene", "left_wrist", "right_wrist"],
    groups: 2,
  },
};
function expect(ok, why) {
  if (!ok) throw Error(why);
}
export function policyAdapter(kind, transport) {
  const spec = Object.hasOwn(policyTypes, kind) && policyTypes[kind];
  expect(spec && typeof transport === "function", "未知策略或缺少传输层");
  let generation = 0,
    sequence = 0;
  function send(op, data = {}) {
    return transport({ version: "el.policy/1", kind, op, ...data });
  }
  return {
    describe: () => send("describe"),
    reset() {
      generation++;
      return send("reset");
    },
    cancel() {
      generation++;
      return send("cancel");
    },
    async infer({ run_id, groups, frames, instruction }, ttl_ms = 1000) {
      const id = ++sequence,
        epoch = generation,
        start = performance.now();
      expect(
        typeof run_id === "string" &&
          run_id &&
          typeof instruction === "string" &&
          instruction,
        "缺少任务",
      );
      expect(
        Array.isArray(groups) && groups.length === spec.groups,
        "执行组数量不匹配",
      );
      expect(
        Number.isFinite(ttl_ms) && ttl_ms > 0 && ttl_ms <= 30000,
        "动作时效无效",
      );
      for (const camera of spec.cameras)
        expect(
          typeof frames?.[camera] === "string" && frames[camera],
          "缺少相机 " + camera,
        );
      const order = [],
        state = [],
        limits = [];
      for (const g of groups) {
        expect(
          g.joints?.length > 0 && (kind !== "lingbot" || g.joints.length === 7),
          "关节维度不匹配",
        );
        for (const j of g.joints) {
          expect(
            g.id &&
              j.name &&
              ["m", "rad"].includes(j.unit) &&
              [j.value, j.min, j.max].every(Number.isFinite) &&
              j.min <= j.value &&
              j.value <= j.max,
            "无效关节配置",
          );
          order.push(g.id + "/" + j.name);
          state.push(j.value);
          limits.push([j.min, j.max]);
        }
      }
      expect(new Set(order).size === order.length, "关节映射重复");
      const observation =
        kind === "pi05"
          ? {
              prompt: instruction,
              state,
              image: frames.scene,
              wrist_image: frames.wrist,
            }
          : {
              instruction,
              proprio: state,
              images: [frames.scene, frames.left_wrist, frames.right_wrist],
            };
      const reply = await send("infer", {
        run_id,
        id,
        order,
        observation,
        ttl_ms,
      });
      expect(
        generation === epoch &&
          sequence === id &&
          performance.now() - start <= ttl_ms,
        "动作已失效",
      );
      expect(
        reply?.run_id === run_id &&
          reply.id === id &&
          reply.kind === kind &&
          reply.version === "el.policy/1" &&
          reply.mode === "absolute_si" &&
          JSON.stringify(reply.order) === JSON.stringify(order),
        "策略响应与当前执行组不匹配",
      );
      const rows = kind === "pi05" ? reply.actions : reply.action_chunk;
      expect(
        Array.isArray(rows) && rows.length > 0 && rows.length <= 64,
        "动作序列长度无效",
      );
      return rows.map((row) => {
        expect(
          Array.isArray(row) &&
            row.length === order.length &&
            row.every(
              (x, i) =>
                Number.isFinite(x) && x >= limits[i][0] && x <= limits[i][1],
            ),
          "动作越界或维度不匹配",
        );
        return Object.fromEntries(order.map((name, i) => [name, row[i]]));
      });
    },
  };
}
