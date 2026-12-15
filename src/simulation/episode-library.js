import { jointNames } from "./g2.js";

const archive = "rua.episode-library/1";
const statuses = ["complete", "interrupted", "limit"];
const finite = (values, length) =>
  Array.isArray(values) &&
  values.length === length &&
  values.every(Number.isFinite);

export function readEpisodes(file) {
  const entries = file?.schema === archive ? file.episodes : [file];
  if (!Array.isArray(entries) || !entries.length)
    throw Error("示范文件格式无效");
  for (const episode of entries) {
    const { meta, steps, inputs_100hz: inputs } = episode ?? {};
    const { initial, layout } = meta ?? {};
    const { plant, hands } = initial ?? {};
    const bodySize = 7 + jointNames.length;
    const motion = (input) =>
      [input?.left, input?.right].every(
        (hand) =>
          hand &&
          finite(hand.motion, 3) &&
          hand.motion.every((v) => Math.abs(v) <= 1) &&
          typeof hand.closed === "boolean" &&
          (hand.turn === undefined ||
            (Number.isFinite(hand.turn) && Math.abs(hand.turn) <= 1)),
      );
    if (
      episode?.schema !== "rua.episode/1" ||
      meta?.robot !== "AgiBot-G2" ||
      !statuses.includes(meta.status) ||
      ![20, 50, 100].includes(meta.rate_hz) ||
      !Number.isFinite(meta.friction) ||
      meta.friction < 0 ||
      !Array.isArray(layout) ||
      layout.length > 100 ||
      !layout.every(
        (o) =>
          ["box", "can", "ball", "tray"].includes(o?.kind) &&
          /^[a-z0-9]{1,24}$/i.test(o.id ?? "") &&
          finite([o.x, o.z, o.w, o.h, o.d], 5) &&
          Math.abs(o.x) <= 3 &&
          Math.abs(o.z) <= 2 &&
          [o.w, o.h, o.d].every((v) => v > 0 && v <= 2) &&
          (o.yaw_deg == null || Number.isFinite(o.yaw_deg)) &&
          (o.mass == null || (Number.isFinite(o.mass) && o.mass > 0)),
      ) ||
      new Set(layout.map((o) => o.id)).size !== layout.length ||
      !Number.isInteger(plant?.tick) ||
      plant.tick < 0 ||
      !Number.isFinite(plant.time) ||
      !Array.isArray(hands) ||
      hands.length !== 2 ||
      !hands.every(
        (h) =>
          finite(h?.q, 7) &&
          finite(h.next, 7) &&
          finite(h.xyz, 3) &&
          finite([h.target?.x, h.target?.y, h.target?.z, h.width, h.yaw], 5),
      ) ||
      !Array.isArray(steps) ||
      !steps.length ||
      steps.length > 6000 ||
      !Array.isArray(episode.frames_jpeg)
    )
      throw Error("示范文件格式无效");

    const ids = layout.filter((o) => o.kind !== "tray").map((o) => o.id);
    const speeds = bodySize - 1 + ids.length * 6;
    if (
      !finite(plant.qpos, bodySize + ids.length * 7) ||
      !["qvel", "qacc_warmstart", "qfrc_bias", "qfrc_applied"].every((f) =>
        finite(plant[f], speeds),
      ) ||
      !finite(plant.ctrl, jointNames.length)
    )
      throw Error("示范文件格式无效");
    const end = steps.at(-1)?.t_s;
    const legacy = steps[0]?.obs?.body_qpos === undefined;
    if (
      !(end > 0 && end <= 60) ||
      !steps.every(
        ({ t_s, input, obs, action } = {}, i) =>
          Number.isFinite(t_s) &&
          t_s > (i ? steps[i - 1].t_s : 0) &&
          motion(input) &&
          finite(action?.q_cmd, 14) &&
          finite(action.grip_cmd, 2) &&
          (legacy
            ? obs?.body_qpos === undefined
            : finite(obs?.body_qpos, bodySize)) &&
          finite(obs.q_meas, 14) &&
          finite(obs.tcp_l, 3) &&
          finite(obs.tcp_r, 3) &&
          finite(obs.contacts, 2) &&
          Array.isArray(obs.objects) &&
          obs.objects.length === ids.length &&
          obs.objects.every(
            (o, j) =>
              o?.id === ids[j] && finite(o.xyz_m, 3) && finite(o.quat, 4),
          ),
      ) ||
      (meta.rate_hz !== 100 && !Array.isArray(inputs)) ||
      (inputs &&
        (inputs.length !== Math.round(end * 100) || !inputs.every(motion))) ||
      !episode.frames_jpeg.every(
        (f) =>
          Number.isInteger(f?.frame_index) &&
          f.frame_index >= 0 &&
          f.frame_index < steps.length &&
          typeof f.image === "string" &&
          f.image.startsWith("data:image/jpeg;base64,"),
      )
    )
      throw Error("示范文件格式无效");
  }
  return entries;
}

export function episodeArchive(episodes) {
  return { schema: archive, episodes };
}

export function episodeLibrary() {
  let opened;
  function open() {
    return (opened ??= new Promise((resolve, reject) => {
      const request = indexedDB.open("rua-sim-episodes", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("catalog", { keyPath: "id" });
        request.result.createObjectStore("episodes");
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(Error("示范库被其他窗口占用"));
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          opened = null;
        };
        resolve(db);
      };
    }).catch((error) => {
      opened = null;
      throw error;
    }));
  }
  async function transact(stores, mode, work) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      tx.onabort = () => reject(tx.error);
      try {
        const result = work(...stores.map((name) => tx.objectStore(name)));
        tx.oncomplete = () => resolve(result?.result);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  }
  return {
    list: () =>
      transact(["catalog"], "readonly", (catalog) => catalog.getAll()),
    load: (id) =>
      transact(["episodes"], "readonly", (episodes) => episodes.get(id)),
    async add(episodes) {
      const rows = episodes.map((episode) => ({
        id: crypto.getRandomValues(new Uint32Array(4)).join("-"),
        time: Date.now(),
        label:
          typeof episode.meta.instruction === "string"
            ? episode.meta.instruction.slice(0, 240)
            : "",
        status: episode.meta.status,
        duration: episode.steps.at(-1).t_s,
      }));
      await transact(["catalog", "episodes"], "readwrite", (catalog, data) => {
        rows.forEach((row, i) => {
          catalog.add(row);
          data.add(episodes[i], row.id);
        });
      });
      return rows;
    },
    label: (row) =>
      transact(["catalog"], "readwrite", (catalog) => catalog.put(row)),
  };
}
