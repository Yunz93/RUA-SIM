import {
  plannerEndpoint,
  validateConfig,
  providers,
  remoteModes,
} from "./providers/index.js";

const storageKey = "rua.planner.v1";

const native = typeof window !== "undefined" ? window.__TAURI__?.core : null;
export const desktopKeys = !!native;
// Hosted pages can share an origin and browser profile, but never credentials.
// Keep provider URLs private too, so another tab cannot preselect a key recipient.
export const pageOnly =
  !desktopKeys &&
  typeof location !== "undefined" &&
  ["http:", "https:"].includes(location.protocol) &&
  !["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
export const canRememberKeys = () =>
  !pageOnly &&
  (desktopKeys ||
    (typeof crypto !== "undefined" &&
      !!crypto.subtle &&
      typeof indexedDB !== "undefined"));
export const defaults = {
  mode: "local",
  perception: "vision",
  visionEffort: "adaptive",
  url: "",
  model: "",
  key: "",
};

// Web keys are opt-in. Same-origin scripts can use this non-exportable key.
async function browserKey(mode, endpoint, value) {
  if (
    typeof crypto === "undefined" ||
    !crypto.subtle ||
    typeof indexedDB === "undefined"
  ) {
    if (value === undefined) return "";
    if (!value) return;
    throw Error("当前环境不支持加密保存密钥，请仅本次使用");
  }
  const bytes = new TextEncoder();
  let record;
  if (value) {
    const key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: bytes.encode(endpoint) },
      key,
      bytes.encode(value),
    );
    record = { key, iv, data };
  }
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open(storageKey, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("keys");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
  try {
    const saved = await new Promise((resolve, reject) => {
      const tx = db.transaction(
        "keys",
        value === undefined ? "readonly" : "readwrite",
      );
      const store = tx.objectStore("keys");
      const req =
        value === undefined
          ? store.get(mode)
          : record
            ? store.put(record, mode)
            : store.delete(mode);
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
    if (value !== undefined || !saved) return "";
    return new TextDecoder().decode(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: saved.iv,
          additionalData: bytes.encode(endpoint),
        },
        saved.key,
        saved.data,
      ),
    );
  } finally {
    db.close();
  }
}

async function credential(config, value) {
  const mode = config.mode;
  const endpoint = plannerEndpoint(config);
  if (!native) return browserKey(mode, endpoint, value);
  if (value !== undefined)
    return native.invoke("write_planner_key", {
      mode,
      value: value ? JSON.stringify([endpoint, value]) : "",
    });
  const raw = await native.invoke("read_planner_key", { mode });
  if (!raw) return "";
  const [url, key] = JSON.parse(raw);
  return url === endpoint && typeof key === "string" ? key : "";
}

// Only explicit public fields may enter localStorage.
function metadata(c, remember) {
  const { mode, url, model } = c;
  const perception = ["truth", "assisted"].includes(c.perception)
    ? c.perception
    : "vision";
  const visionEffort = ["low", "fast"].includes(c.visionEffort)
    ? c.visionEffort
    : "adaptive";
  return {
    mode,
    url,
    model,
    remember,
    perception,
    visionEffort,
  };
}
let profiles = {};
export function profile(mode) {
  return {
    ...defaults,
    mode,
    url: providers[mode]?.defaultURL ?? "",
    ...profiles[mode],
  };
}
function persist(mode, next) {
  const saved = {};
  for (const m of remoteModes)
    if (next[m]) saved[m] = metadata(next[m], next[m].remember);
  localStorage.setItem(storageKey, JSON.stringify({ mode, profiles: saved }));
  profiles = next;
}
export async function restoreConnections() {
  if (pageOnly) return profile("local");
  let stored = null;
  try {
    stored = JSON.parse(localStorage.getItem(storageKey) || "null");
  } catch {
    return profile("local");
  }
  if (!stored || typeof stored !== "object") return profile("local");
  const next = {};
  for (const mode of remoteModes) {
    const saved = stored.profiles?.[mode];
    if (!saved || saved.mode !== mode) continue;
    const config = metadata(saved, saved.remember === true);
    if (
      Object.keys(defaults).some(
        (k) => k !== "key" && typeof config[k] !== "string",
      )
    )
      continue;
    try {
      validateConfig(config);
    } catch {
      continue;
    }
    config.key = "";
    if (config.remember) {
      try {
        config.key = await credential(config);
      } catch {}
      if (!config.key) config.unavailable = true;
    }
    next[mode] = config;
  }
  profiles = next;
  return profile(remoteModes.includes(stored.mode) ? stored.mode : "local");
}
export async function saveConnection(c, remember) {
  validateConfig(c);
  if (pageOnly) {
    if (c.mode !== "local") profiles[c.mode] = { ...c, remember: false };
    return;
  }
  if (c.mode === "local") return persist("local", profiles);
  const saveKey = Boolean(remember && c.key);
  const previous = profiles[c.mode];
  // UI-only preference changes must not prompt for another keychain write.
  const changed = saveKey
    ? !previous?.remember ||
      previous.key !== c.key ||
      plannerEndpoint(previous) !== plannerEndpoint(c)
    : !!previous?.remember;
  if (changed) await credential(c, saveKey ? c.key : "");
  try {
    persist(c.mode, { ...profiles, [c.mode]: { ...c, remember: saveKey } });
  } catch (error) {
    if (changed) {
      if (previous?.remember && previous.key)
        await credential(previous, previous.key);
      else await credential(c, "");
    }
    throw error;
  }
}
export async function clearConnections() {
  if (pageOnly) {
    profiles = {};
    // Explicitly clearing settings also removes credentials saved by older versions.
    try {
      localStorage.removeItem(storageKey);
    } catch {}
    try {
      indexedDB.deleteDatabase(storageKey);
    } catch {}
    return;
  }
  for (const mode of remoteModes) {
    if (profiles[mode]?.remember) {
      try {
        await credential(profiles[mode], "");
      } catch {}
    }
  }
  localStorage.removeItem(storageKey);
  profiles = {};
}
