// @bun
// src/persist/migration.ts
function migrateLegacyPayload(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    return null;
  const source = parsed;
  if (source.version === 2 || source.version === "2")
    return null;
  const layout = { ...source };
  const settings = layout.settings;
  delete layout.settings;
  layout.version = 2;
  return {
    layout,
    settings: { version: 2, settings: settings && typeof settings === "object" ? settings : {} }
  };
}

// src/persist/corrupt-file.ts
function buildCorruptKey(key, ts) {
  return key.replace(/\.json$/, `.corrupt-${ts}.json`);
}
async function moveCorruptFile(storage, key, now = Date.now) {
  const ts = now();
  const corruptKey = buildCorruptKey(key, ts);
  try {
    await storage.move(key, corruptKey);
    return corruptKey;
  } catch {
    return null;
  }
}

// src/persist/user-store.ts
var SEEDED_KEYS = ["layout.json", "settings.json"];
function isNotFound(err) {
  return (err instanceof Error ? err.message : String(err)) === "File not found";
}
async function readOrNull(store, key) {
  try {
    const v = await store.read(key);
    if (typeof v === "string")
      return v;
    if (v && typeof v === "object" && typeof v.data === "string") {
      return v.data;
    }
    return null;
  } catch (err) {
    if (isNotFound(err))
      return null;
    throw err;
  }
}
async function seedUserConfigFromShared(shared, user, keys = SEEDED_KEYS) {
  for (const key of keys) {
    if (await readOrNull(user, key) !== null)
      return [];
  }
  const copied = [];
  for (const key of keys) {
    const data = await readOrNull(shared, key);
    if (data === null)
      continue;
    await user.write(key, data);
    copied.push(key);
  }
  return copied;
}

// src/backend.ts
var LAYOUT_KEY = "layout.json";
var SETTINGS_KEY = "settings.json";
var LAYOUT_TMP_KEY = LAYOUT_KEY + ".tmp";
var SETTINGS_TMP_KEY = SETTINGS_KEY + ".tmp";
var DEBUG = false;
var PERSIST_DEBUG = false;
function pblog(...args) {
  if (!DEBUG && !PERSIST_DEBUG)
    return;
  try {
    spindle.log.info(`[SidebarUX][persist] ${args.map(String).join(" ")}`);
  } catch {}
}
var saveQueues = new Map;
function queueFor(userId) {
  return saveQueues.get(userId) ?? Promise.resolve();
}
function sharedStore() {
  return {
    read: (k) => spindle.storage.read(k),
    write: (k, d) => spindle.storage.write(k, d),
    move: (a, b) => spindle.storage.move(a, b),
    delete: (k) => spindle.storage.delete(k)
  };
}
function storeFor(userId) {
  if (!userId)
    return sharedStore();
  return {
    read: (k) => spindle.userStorage.read(k, userId),
    write: (k, d) => spindle.userStorage.write(k, d, userId),
    move: (a, b) => spindle.userStorage.move(a, b, userId),
    delete: (k) => spindle.userStorage.delete(k, userId)
  };
}
var seeding = new Map;
function ensureSeeded(userId, store) {
  if (!userId)
    return Promise.resolve();
  let p = seeding.get(userId);
  if (!p) {
    p = seedUserConfigFromShared(sharedStore(), store).then((copied) => {
      if (copied.length > 0)
        pblog("seeded per-user config from shared", copied.join(","));
    }, (err) => {
      seeding.delete(userId);
      pblog("seed per-user config failed", err instanceof Error ? err.message : String(err));
    });
    seeding.set(userId, p);
  }
  return p;
}
async function readStorageText(store, key) {
  const value = await store.read(key);
  if (typeof value === "string")
    return value;
  if (value && typeof value === "object" && typeof value.data === "string") {
    return value.data;
  }
  return null;
}
async function readJsonFile(store, key) {
  let data;
  try {
    data = await readStorageText(store, key);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === "File not found")
      return null;
    throw err;
  }
  if (data !== null)
    return { data, bytes: data.length };
  return null;
}
async function atomicWrite(store, key, tmpKey, json) {
  await store.write(tmpKey, json);
  try {
    await store.move(tmpKey, key);
  } catch (moveErr) {
    const mmsg = moveErr instanceof Error ? moveErr.message : String(moveErr);
    if (DEBUG || PERSIST_DEBUG) {
      spindle.log.warn(`[SidebarUX] Atomic move failed, falling back to direct write: ${mmsg}`);
    }
    await store.write(key, json);
    try {
      await store.delete(tmpKey);
    } catch {}
  }
}
function currentVersion() {
  return 2;
}
function makePayload(version, data) {
  return { status: "ok", data };
}
function emptyResult() {
  return { status: "empty" };
}
function errorResult(reason) {
  return { status: "error", reason };
}
async function tryMigrateV1ToV2(store, raw) {
  const migrated = migrateLegacyPayload(raw);
  if (migrated) {
    const layoutJson = JSON.stringify(migrated.layout, null, 2);
    const settingsJson = JSON.stringify(migrated.settings, null, 2);
    await atomicWrite(store, LAYOUT_KEY, LAYOUT_TMP_KEY, layoutJson);
    await atomicWrite(store, SETTINGS_KEY, SETTINGS_TMP_KEY, settingsJson);
    pblog("v1\u2192v2 migration: wrote layout.json + settings.json");
    return true;
  }
  return false;
}
async function loadLayout(store) {
  try {
    const raw = await readJsonFile(store, LAYOUT_KEY);
    if (!raw)
      return emptyResult();
    let parsed;
    try {
      parsed = JSON.parse(raw.data);
    } catch (parseErr) {
      const msg = parseErr instanceof Error ? parseErr.message : String(parseErr);
      if (DEBUG || PERSIST_DEBUG) {
        spindle.log.warn(`[SidebarUX] Failed to parse layout: ${msg}`);
      }
      await moveCorruptFile2(store, LAYOUT_KEY, msg);
      return errorResult(`parse failed: ${msg}`);
    }
    if (parsed && typeof parsed === "object") {
      if (parsed.version === 1 || parsed.settings !== undefined && parsed.version !== 2) {
        const migrated = await tryMigrateV1ToV2(store, raw.data);
        if (migrated) {
          const fresh = await readJsonFile(store, LAYOUT_KEY);
          if (fresh) {
            try {
              parsed = JSON.parse(fresh.data);
            } catch {
              return errorResult("migration succeeded but re-read failed");
            }
          }
        }
      }
      pblog("disk-read layout ok", `bytes=${raw.bytes}`, `version=${parsed?.version ?? "?"}`);
      return makePayload(currentVersion(), parsed);
    }
    pblog("disk-read layout empty-or-missing");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    pblog("disk-read layout error", msg);
    if (DEBUG)
      spindle.log.warn(`[SidebarUX] Failed to load layout: ${msg}`);
    return errorResult(`read failed: ${msg}`);
  }
  return emptyResult();
}
async function loadSettings(store) {
  try {
    const raw = await readJsonFile(store, SETTINGS_KEY);
    if (!raw) {
      const layoutRaw = await readJsonFile(store, LAYOUT_KEY);
      if (layoutRaw) {
        let parsed;
        try {
          parsed = JSON.parse(layoutRaw.data);
        } catch {}
        if (parsed && typeof parsed === "object" && parsed.settings !== undefined) {
          const migrated = await tryMigrateV1ToV2(store, layoutRaw.data);
          if (migrated) {
            const fresh = await readJsonFile(store, SETTINGS_KEY);
            if (fresh) {
              try {
                const freshParsed = JSON.parse(fresh.data);
                pblog("disk-read settings ok (v1\u2192v2 migrated)");
                return makePayload(currentVersion(), freshParsed);
              } catch {
                return errorResult("migration succeeded but re-read failed");
              }
            }
          }
        }
      }
      pblog("disk-read settings empty-or-missing");
      return emptyResult();
    }
    let parsed;
    try {
      parsed = JSON.parse(raw.data);
    } catch (parseErr) {
      const msg = parseErr instanceof Error ? parseErr.message : String(parseErr);
      if (DEBUG || PERSIST_DEBUG) {
        spindle.log.warn(`[SidebarUX] Failed to parse settings: ${msg}`);
      }
      await moveCorruptFile2(store, SETTINGS_KEY, msg);
      return errorResult(`parse failed: ${msg}`);
    }
    pblog("disk-read settings ok", `bytes=${raw.bytes}`, `version=${parsed?.version ?? "?"}`);
    return makePayload(currentVersion(), parsed);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    pblog("disk-read settings error", msg);
    if (DEBUG)
      spindle.log.warn(`[SidebarUX] Failed to load settings: ${msg}`);
    return errorResult(`read failed: ${msg}`);
  }
}
async function moveCorruptFile2(store, key, reason) {
  const newKey = await moveCorruptFile({
    read: (k) => readStorageText(store, k),
    write: (k, contents) => store.write(k, contents),
    move: (from, to) => store.move(from, to),
    delete: (k) => store.delete(k)
  }, key);
  if (newKey) {
    pblog(`moved corrupt ${key} \u2192 ${newKey}`, reason);
    if (DEBUG) {
      spindle.log.warn(`[SidebarUX] Corrupt ${key} preserved as ${newKey}: ${reason}`);
    }
  } else {
    pblog(`failed to move corrupt ${key}`, reason);
  }
}
async function saveLayout(store, state) {
  if (!state || typeof state !== "object") {
    throw new Error("invalid layout payload (not an object)");
  }
  const json = JSON.stringify(state, null, 2);
  pblog("disk-write layout start", `bytes=${json.length}`);
  try {
    await atomicWrite(store, LAYOUT_KEY, LAYOUT_TMP_KEY, json);
    pblog("disk-write layout ok");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    pblog("disk-write layout fail", msg);
    if (DEBUG)
      spindle.log.error(`[SidebarUX] Failed to save layout: ${msg}`);
    throw err instanceof Error ? err : new Error(msg);
  }
}
async function saveSettings(store, state) {
  if (!state || typeof state !== "object") {
    throw new Error("invalid settings payload (not an object)");
  }
  const json = JSON.stringify(state, null, 2);
  pblog("disk-write settings start", `bytes=${json.length}`);
  try {
    await atomicWrite(store, SETTINGS_KEY, SETTINGS_TMP_KEY, json);
    pblog("disk-write settings ok");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    pblog("disk-write settings fail", msg);
    if (DEBUG)
      spindle.log.error(`[SidebarUX] Failed to save settings: ${msg}`);
    throw err instanceof Error ? err : new Error(msg);
  }
}
function hashText(text) {
  let h = 2166136261;
  for (let i = 0;i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${(h >>> 0).toString(16)}-${text.length}`;
}
async function currentLayoutRev(store) {
  const raw = await readJsonFile(store, LAYOUT_KEY);
  return raw ? hashText(raw.data) : "";
}
var lastLayoutWriter = new Map;
async function mergeSettingsKeys(store, incoming, changedKeys) {
  const raw = await readJsonFile(store, SETTINGS_KEY);
  if (!raw)
    return incoming;
  let disk;
  try {
    disk = JSON.parse(raw.data);
  } catch {
    return incoming;
  }
  if (!disk || typeof disk !== "object" || !disk.settings || typeof disk.settings !== "object")
    return incoming;
  const src = incoming && typeof incoming.settings === "object" && incoming.settings ? incoming.settings : {};
  const merged = { ...disk.settings };
  for (const key of changedKeys) {
    if (typeof key !== "string")
      continue;
    if (Object.prototype.hasOwnProperty.call(src, key))
      merged[key] = src[key];
    else
      delete merged[key];
  }
  return { ...disk, ...incoming, settings: merged };
}
spindle.onFrontendMessage(async (payload, rawUserId) => {
  const userId = typeof rawUserId === "string" ? rawUserId : "";
  const store = storeFor(userId);
  const reply = (msg) => {
    if (userId)
      spindle.sendToFrontend(msg, userId);
    else
      spindle.sendToFrontend(msg);
  };
  if (payload.type === "SET_DEBUG") {
    DEBUG = !!payload.debug;
    return;
  }
  if (payload.type === "SET_PERSIST_DEBUG") {
    PERSIST_DEBUG = !!payload.enabled;
    pblog("persist-debug", PERSIST_DEBUG ? "on" : "off");
    return;
  }
  if (payload.type === "SAVE_LAYOUT") {
    pblog("ipc SAVE_LAYOUT");
    const saveId = typeof payload.saveId === "number" ? payload.saveId : 0;
    await ensureSeeded(userId, store);
    const baseRev = typeof payload.baseRev === "string" ? payload.baseRev : null;
    const sessionId = typeof payload.sessionId === "string" ? payload.sessionId : "";
    const queued = queueFor(userId).then(async () => {
      const json = payload.layout && typeof payload.layout === "object" ? JSON.stringify(payload.layout, null, 2) : "";
      const nextRev = json ? hashText(json) : "";
      const cur = await currentLayoutRev(store);
      if (nextRev && cur === nextRev) {
        if (saveId > 0) {
          reply({ type: "SAVE_LAYOUT_RESULT", saveId, sessionId, result: { status: "ok", rev: cur } });
        }
        return;
      }
      if (baseRev !== null) {
        const last = lastLayoutWriter.get(userId);
        const ownNewerWrite = !!last && !!sessionId && last.sessionId === sessionId && last.rev === cur;
        if (cur !== baseRev && !ownNewerWrite) {
          pblog("ipc SAVE_LAYOUT conflict", `base=${baseRev}`, `disk=${cur}`);
          if (saveId > 0) {
            reply({ type: "SAVE_LAYOUT_RESULT", saveId, sessionId, result: { status: "conflict", rev: cur } });
          }
          return;
        }
      }
      await saveLayout(store, payload.layout);
      lastLayoutWriter.set(userId, { rev: nextRev, sessionId });
      if (saveId > 0) {
        reply({ type: "SAVE_LAYOUT_RESULT", saveId, sessionId, result: { status: "ok", rev: nextRev } });
      }
    }).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (DEBUG || PERSIST_DEBUG) {
        spindle.log.warn(`[SidebarUX] Queued layout save failed: ${msg}`);
      }
      if (saveId > 0) {
        reply({ type: "SAVE_LAYOUT_RESULT", saveId, sessionId, result: { status: "error", reason: msg } });
      }
    });
    saveQueues.set(userId, queued);
    await queued;
  } else if (payload.type === "SAVE_SETTINGS") {
    pblog("ipc SAVE_SETTINGS");
    const saveId = typeof payload.saveId === "number" ? payload.saveId : 0;
    await ensureSeeded(userId, store);
    const queued = queueFor(userId).then(async () => {
      const changedKeys = Array.isArray(payload.changedKeys) ? payload.changedKeys : null;
      const next = changedKeys ? await mergeSettingsKeys(store, payload.settings, changedKeys) : payload.settings;
      await saveSettings(store, next);
    }).then(() => {
      if (saveId > 0) {
        reply({ type: "SAVE_SETTINGS_RESULT", saveId, result: { status: "ok" } });
      }
    }).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (DEBUG || PERSIST_DEBUG) {
        spindle.log.warn(`[SidebarUX] Queued settings save failed: ${msg}`);
      }
      if (saveId > 0) {
        reply({ type: "SAVE_SETTINGS_RESULT", saveId, result: { status: "error", reason: msg } });
      }
    });
    saveQueues.set(userId, queued);
    await queued;
  } else if (payload.type === "LOAD_LAYOUT") {
    pblog("ipc LOAD_LAYOUT");
    await ensureSeeded(userId, store);
    await queueFor(userId);
    const result = await loadLayout(store);
    const status = result.status;
    let rev = null;
    try {
      rev = await currentLayoutRev(store);
    } catch {
      rev = null;
    }
    pblog("ipc LAYOUT_DATA", status);
    reply({ type: "LAYOUT_DATA", result, rev });
  } else if (payload.type === "GET_HOST_VERSION") {
    let info = null;
    try {
      info = await spindle.version?.getInfo?.();
    } catch (err) {
      if (DEBUG)
        spindle.log.warn(`[SidebarUX] version.getInfo failed: ${String(err)}`);
    }
    reply({ type: "HOST_VERSION", info });
  } else if (payload.type === "SHOW_TRACK_WARNING") {
    const message = typeof payload.message === "string" ? payload.message : "";
    if (message) {
      spindle.toast?.warning?.(message, {
        title: "Wrong Lumiverse branch",
        duration: 30000,
        ...userId ? { userId } : {}
      });
    }
  } else if (payload.type === "LOAD_SETTINGS") {
    pblog("ipc LOAD_SETTINGS");
    await ensureSeeded(userId, store);
    await queueFor(userId);
    const result = await loadSettings(store);
    const status = result.status;
    pblog("ipc SETTINGS_DATA", status);
    reply({ type: "SETTINGS_DATA", result });
  }
});
