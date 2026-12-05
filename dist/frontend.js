var __defProp = Object.defineProperty;
var __returnValue = (v) => v;
function __exportSetter(name, newValue) {
  this[name] = __returnValue.bind(null, newValue);
}
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, {
      get: all[name],
      enumerable: true,
      configurable: true,
      set: __exportSetter.bind(all, name)
    });
};
var __esm = (fn, res, err) => () => {
  if (fn)
    try {
      res = fn(fn = 0);
    } catch (e) {
      err = [e];
    }
  if (err)
    throw err[0];
  return res;
};

// src/debug/boot-diag.ts
function safeStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}
function push(entry) {
  timeline.push(entry);
  if (timeline.length > MAX_ENTRIES)
    timeline.splice(0, timeline.length - MAX_ENTRIES);
  try {
    safeStorage()?.setItem(KEY, JSON.stringify(timeline.slice(-MAX_ENTRIES)));
  } catch {}
}
function bootStep(tag, msg) {
  const entry = { t: performance.now() - startedAt, tag, msg, kind: "step" };
  push(entry);
  console.info(`[Canvas-boot] +${entry.t.toFixed(0)}ms ${tag}${msg ? ` — ${msg}` : ""}`);
}
function bootError(tag, err) {
  const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  push({ t: performance.now() - startedAt, tag, msg: detail, kind: "error" });
  console.error(`[Canvas-boot] FAIL ${tag}`, err);
}
function bootWarn(tag, msg) {
  push({ t: performance.now() - startedAt, tag, msg, kind: "warn" });
  console.warn(`[Canvas-boot] WARN ${tag}${msg ? ` — ${msg}` : ""}`);
}
function armBootWatchdog(onStall) {
  const timer = setTimeout(() => {
    onStall();
    push({ t: performance.now() - startedAt, tag: "watchdog", msg: "boot did not reach a terminal step in time", kind: "stall" });
    console.error(`[Canvas-boot] STALL — setup did not finish within ${WATCHDOG_MS}ms. Timeline:
` + dump());
  }, WATCHDOG_MS);
  if (typeof timer.unref === "function") {
    timer.unref();
  }
  let cancelled = false;
  return () => {
    if (cancelled)
      return;
    cancelled = true;
    clearTimeout(timer);
  };
}
function dump() {
  return JSON.stringify({
    at: new Date().toISOString(),
    ua: typeof navigator !== "undefined" ? navigator.userAgent : null,
    entries: timeline
  }, null, 2);
}
function installBootDiag() {
  try {
    console.info("[Canvas-boot] diagnostics armed", { at: new Date().toISOString() });
    window.addEventListener("error", (event) => {
      push({
        t: performance.now() - startedAt,
        tag: "window.error",
        msg: event.message + (event.filename ? ` @ ${event.filename}:${event.lineno}` : ""),
        kind: "error"
      });
    });
    window.addEventListener("unhandledrejection", (event) => {
      const reason = event.reason;
      const detail = reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);
      push({ t: performance.now() - startedAt, tag: "unhandledrejection", msg: detail, kind: "error" });
    });
    window.__canvasDiag = {
      dump,
      timeline,
      storageKey: KEY
    };
  } catch {}
}
var KEY = "canvas.bootDiag.v1", MAX_ENTRIES = 60, WATCHDOG_MS = 20000, timeline, startedAt;
var init_boot_diag = __esm(() => {
  timeline = [];
  startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
});

// src/compat/track.ts
function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(v ?? "").trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function compareVersions(a, b) {
  for (let i = 0;i < 3; i++)
    if (a[i] !== b[i])
      return a[i] - b[i];
  return 0;
}
function trackFromBranch(branch) {
  const b = String(branch ?? "").trim().toLowerCase();
  if (b === "main" || b === "master")
    return "main";
  if (b === "staging")
    return "staging";
  return null;
}
function checkTrack(info, canvasTrack = CANVAS_TRACK, knownMainVersion = KNOWN_LUMIVERSE_MAIN_VERSION) {
  if (!info)
    return { status: "unknown" };
  let lumiverseTrack = trackFromBranch(info.branch);
  let via = "branch";
  if (!lumiverseTrack) {
    const version = parseVersion(info.backend);
    const known = parseVersion(knownMainVersion);
    if (!version || !known)
      return { status: "unknown" };
    lumiverseTrack = compareVersions(version, known) > 0 ? "staging" : "main";
    via = "version";
  }
  if (lumiverseTrack === canvasTrack)
    return { status: "match", lumiverseTrack, via };
  const name = (t) => t === "main" ? "main" : "staging";
  const seen = via === "branch" ? `this server runs Lumiverse ${name(lumiverseTrack)}` : `this server looks like Lumiverse ${name(lumiverseTrack)} (version ${info.backend})`;
  return {
    status: "mismatch",
    lumiverseTrack,
    via,
    message: `This Canvas build is for Lumiverse ${name(canvasTrack)}, but ${seen}. ` + `Install Canvas's ${name(lumiverseTrack)} build to avoid broken features.`
  };
}
var CANVAS_TRACK = "main", KNOWN_LUMIVERSE_MAIN_VERSION = "1.2.5";

// src/compat/track-warning.ts
function paint(el) {
  const show = _check.status === "mismatch";
  el.hidden = !show;
  el.textContent = show && _check.status === "mismatch" ? _check.message : "";
}
function renderTrackWarning(el) {
  for (const t of Array.from(_targets))
    if (!t.isConnected)
      _targets.delete(t);
  _targets.add(el);
  paint(el);
}
function seenKey(info) {
  return `${SEEN_KEY_PREFIX}${CANVAS_TRACK}:${info.branch ?? ""}:${info.backend ?? ""}`;
}
function firstTimeSeen(info) {
  try {
    const key = seenKey(info);
    if (localStorage.getItem(key))
      return false;
    localStorage.setItem(key, "1");
    return true;
  } catch {
    return true;
  }
}
function startTrackCheck(ctx) {
  let done = false;
  let unsub = null;
  const finish = () => {
    done = true;
    unsub?.();
    unsub = null;
  };
  unsub = ctx.onBackendMessage((payload) => {
    const msg = payload;
    if (done || !msg || msg.type !== "HOST_VERSION")
      return;
    finish();
    _check = checkTrack(msg.info ?? null);
    for (const el of _targets)
      paint(el);
    if (_check.status !== "mismatch" || !msg.info)
      return;
    console.warn(`[Canvas] ${_check.message}`);
    if (firstTimeSeen(msg.info))
      ctx.sendToBackend({ type: "SHOW_TRACK_WARNING", message: _check.message });
  });
  const timer = setTimeout(finish, REPLY_TIMEOUT_MS);
  ctx.sendToBackend({ type: "GET_HOST_VERSION" });
  return () => {
    clearTimeout(timer);
    finish();
  };
}
var REPLY_TIMEOUT_MS = 1e4, SEEN_KEY_PREFIX = "canvas-track-warning:", _check, _targets;
var init_track_warning = __esm(() => {
  _check = { status: "unknown" };
  _targets = new Set;
});

// src/types.ts
function normalizeCanvasSettingsFields(s) {
  let out = s;
  if (out.drawerLocation !== "top" && out.drawerLocation !== "bottom") {
    out = { ...out, drawerLocation: "sides" };
  }
  if (out.lastHorizontalDrawerLocation !== "top" && out.lastHorizontalDrawerLocation !== "bottom") {
    out = { ...out, lastHorizontalDrawerLocation: "top" };
  }
  if (out.drawerLocation !== "sides") {
    out = { ...out, moveControlsToOuterEdge: true, taskbarMode: true };
  }
  {
    const raw = out.horizontalSplit;
    if (typeof raw !== "number" || !Number.isFinite(raw)) {
      out = { ...out, horizontalSplit: 0.5 };
    } else if (raw < 0.1 || raw > 0.9) {
      out = { ...out, horizontalSplit: Math.min(0.9, Math.max(0.1, raw)) };
    }
  }
  {
    const p = out.sidesChromePrefs;
    if (p != null && (typeof p !== "object" || typeof p.taskbarMode !== "boolean" || typeof p.moveControlsToOuterEdge !== "boolean")) {
      out = { ...out, sidesChromePrefs: null };
    }
  }
  if (out.osMode) {
    out = { ...out, taskbarMode: true, moveControlsToOuterEdge: true, coreTabsHidden: true };
  }
  {
    const p = out.osChromePrefs;
    if (p != null && (typeof p !== "object" || typeof p.taskbarMode !== "boolean" || typeof p.moveControlsToOuterEdge !== "boolean" || p.coreTabsHidden !== undefined && typeof p.coreTabsHidden !== "boolean")) {
      out = { ...out, osChromePrefs: null };
    }
  }
  if (typeof out.osForcedSingleDrawer !== "boolean") {
    out = { ...out, osForcedSingleDrawer: false };
  }
  {
    const loc = out.optionsButtonLocation;
    if (loc !== null && loc !== "left" && loc !== "right" && loc !== "both") {
      out = { ...out, optionsButtonLocation: null };
    }
  }
  {
    const loc = out.startButtonLocation;
    if (loc !== null && loc !== "left" && loc !== "right" && loc !== "both") {
      out = { ...out, startButtonLocation: null };
    }
  }
  if (typeof out.startButtonAlwaysOnScreenEdge !== "boolean") {
    out = { ...out, startButtonAlwaysOnScreenEdge: true };
  }
  if (typeof out.startButtonAtStripTop !== "boolean") {
    out = { ...out, startButtonAtStripTop: false };
  }
  if (out.hideDrawerOpenCloseButtons && !out.taskbarMode) {
    out = { ...out, hideDrawerOpenCloseButtons: false };
  }
  return out;
}
function mergeCanvasSettings(saved) {
  const out = { ...DEFAULT_CANVAS_SETTINGS };
  if (saved && typeof saved === "object") {
    for (const key of Object.keys(out)) {
      const v = saved[key];
      if (v !== undefined)
        out[key] = v;
    }
    const raw = saved;
    if (saved.drawerShadowsDesktop === undefined && typeof raw.sidebarShadowsDesktop === "boolean") {
      out.drawerShadowsDesktop = raw.sidebarShadowsDesktop;
    }
    if (saved.drawerShadowsMobile === undefined && typeof raw.sidebarShadowsMobile === "boolean") {
      out.drawerShadowsMobile = raw.sidebarShadowsMobile;
    }
    const hasNewLayoutFacet = saved.persistDrawerOpenState !== undefined || saved.persistDrawerWidth !== undefined;
    if (!hasNewLayoutFacet && typeof raw.layoutPersistence === "boolean") {
      out.persistDrawerOpenState = raw.layoutPersistence;
      out.persistDrawerWidth = raw.layoutPersistence;
    }
    if (saved.taskbarMode === undefined && typeof raw.keepTabListVisible === "boolean") {
      out.taskbarMode = raw.keepTabListVisible;
    }
    if (saved.startButtonLocation === undefined && raw.osSecondaryStartMenu === true) {
      out.startButtonLocation = "both";
    }
    if (saved.lastHorizontalDrawerLocation === undefined && (saved.drawerLocation === "top" || saved.drawerLocation === "bottom")) {
      out.lastHorizontalDrawerLocation = saved.drawerLocation;
    }
  }
  return normalizeCanvasSettingsFields(out);
}
var DEFAULT_CANVAS_SETTINGS;
var init_types = __esm(() => {
  DEFAULT_CANVAS_SETTINGS = {
    secondSidebarEnabled: true,
    resizeSidebars: true,
    mirrorCompactPosition: true,
    drawerLocation: "sides",
    lastHorizontalDrawerLocation: "top",
    horizontalSplit: 0.5,
    sidesChromePrefs: null,
    moveControlsToOuterEdge: false,
    taskbarMode: false,
    hideDrawerOpenCloseButtons: false,
    osMode: false,
    startButtonLocation: null,
    startButtonAlwaysOnScreenEdge: true,
    startButtonAtStripTop: false,
    optionsButtonLocation: null,
    osWindowControls: true,
    coreTabsHidden: false,
    osForcedSingleDrawer: false,
    osChromePrefs: null,
    dragAndDropDrawerTabs: true,
    drawerShadowsDesktop: true,
    drawerShadowsMobile: false,
    chatReflow: true,
    welcomeReflow: true,
    slashCommandsEnabled: true,
    persistDrawerOpenState: true,
    persistDrawerWidth: true,
    drawerTabDrag: true,
    mainDrawerTabOverrideVh: undefined,
    secondaryDrawerTabOverrideVh: undefined,
    unhideVanillaTabs: false,
    debugMode: false
  };
});

// src/persist/backend-ctx.ts
function getBackendCtx() {
  return _backendCtx;
}
function setBackendCtx(ctx) {
  _backendCtx = ctx;
}
var _backendCtx = null, CANVAS_VERSION = "2.0.2";

// src/debug/log.ts
function setDebug(value) {
  DEBUG = value;
  Promise.resolve().then(() => ({})).then(({}) => {
    const ctx = getBackendCtx();
    if (ctx?.sendToBackend) {
      ctx.sendToBackend({ type: "SET_DEBUG", debug: value });
    }
  }).catch(() => {});
}
function dlog(...args) {
  if (!DEBUG)
    return;
  console.log("[Canvas]", ...args);
}
function dwarn(...args) {
  if (!DEBUG)
    return;
  console.warn("[Canvas]", ...args);
}
var DEBUG;
var init_log = __esm(() => {
  DEBUG = (() => {
    try {
      return localStorage.getItem("sidebarUxDebug") === "1";
    } catch {
      return false;
    }
  })();
});

// src/debug/persist-debug.ts
function isPersistDebugEnabled() {
  if (_enabled !== null)
    return _enabled;
  try {
    _enabled = localStorage.getItem(LS_KEY) === "1" || localStorage.getItem("sidebarUxDebug") === "1";
  } catch {
    _enabled = false;
  }
  return _enabled;
}
function nextSeq() {
  _seq += 1;
  return _seq;
}
function plog(...args) {
  if (!isPersistDebugEnabled())
    return;
  console.log("[Canvas][persist]", ...args);
}
function syncPersistDebugToBackend(send) {
  if (!isPersistDebugEnabled() || _backendSynced || !send)
    return;
  _backendSynced = true;
  try {
    send({ type: "SET_PERSIST_DEBUG", enabled: true });
  } catch {
    _backendSynced = false;
  }
}
function summarizeLayout(layout) {
  if (layout == null)
    return "layout=null";
  if (typeof layout !== "object")
    return `layout=type:${typeof layout}`;
  const L = layout;
  const primary = L.primary && typeof L.primary === "object" ? L.primary : null;
  const secondary = L.secondary && typeof L.secondary === "object" ? L.secondary : null;
  const tabs = Array.isArray(L.detachedTabs) ? L.detachedTabs.length : -1;
  const hidden = Array.isArray(L.hiddenTabIds) ? L.hiddenTabIds.length : -1;
  const settings = L.settings;
  const hasSettings = settings != null && typeof settings === "object";
  let settingsKeys = 0;
  let nonDefault = 0;
  if (hasSettings) {
    const s = settings;
    const keys = Object.keys(DEFAULT_CANVAS_SETTINGS);
    for (const k of keys) {
      if (s[k] === undefined)
        continue;
      settingsKeys++;
      if (s[k] !== DEFAULT_CANVAS_SETTINGS[k])
        nonDefault++;
    }
  }
  return [
    `v=${L.version ?? "?"}`,
    `pOpen=${primary?.open ?? "?"}`,
    `sOpen=${secondary?.open ?? "?"}`,
    `tabs=${tabs}`,
    `hidden=${hidden}`,
    hasSettings ? `settings{keys=${settingsKeys} nonDef=${nonDefault}}` : "settings=none"
  ].join(" ");
}
function logPersistLoad(phase, detail = {}) {
  if (!isPersistDebugEnabled())
    return;
  const n = nextSeq();
  const parts = [
    `#${n}`,
    "LOAD",
    phase,
    detail.reason ? `reason=${detail.reason}` : null,
    detail.loadInProgress !== undefined ? `guard=${detail.loadInProgress}` : null,
    detail.generation !== undefined ? `gen=${detail.generation}` : null,
    detail.userTouched !== undefined ? `userTouched=${detail.userTouched}` : null,
    detail.layout !== undefined ? summarizeLayout(detail.layout) : null
  ].filter(Boolean);
  plog(parts.join(" "));
}
function logPersistSave(reason, layout, detail = {}) {
  if (!isPersistDebugEnabled())
    return;
  const n = nextSeq();
  if (detail.skipped) {
    plog(`#${n} SAVE-SKIP reason=${reason} skip=${detail.skipped}`, detail.loadInProgress !== undefined ? `guard=${detail.loadInProgress}` : "", detail.restoreActive !== undefined ? `restore=${detail.restoreActive}` : "");
    return;
  }
  const settings = layout && typeof layout === "object" ? layout.settings : undefined;
  plog(`#${n} SAVE reason=${reason}`, detail.loadInProgress !== undefined ? `guard=${detail.loadInProgress}` : "", detail.restoreActive !== undefined ? `restore=${detail.restoreActive}` : "", summarizeLayout(layout));
}
var LS_KEY = "canvasPersistDebug", _enabled = null, _seq = 0, _backendSynced = false;
var init_persist_debug = __esm(() => {
  init_types();
});

// src/dom/lumiverse.ts
function getMainSidebar() {
  const d = document;
  return d.querySelector?.('[data-spindle-mount="sidebar"]') ?? null;
}
function getMainDrawer() {
  const sidebar = getMainSidebar();
  return sidebar?.parentElement;
}
function getMainPanel() {
  const sidebar = getMainSidebar();
  return sidebar?.parentElement?.querySelector('[class*="_panel_"]');
}
function getMainPanelContent() {
  const panel = getMainPanel();
  return panel?.querySelector('[class*="_panelContent_"]');
}
function getMainPanelHeader() {
  const panel = getMainPanel();
  if (!panel)
    return null;
  const byClass = panel.querySelector('[class*="_panelHeader_"]');
  if (byClass)
    return byClass;
  for (let i = 0;i < panel.children.length; i++) {
    const child = panel.children[i];
    if (!child.className || !String(child.className).includes("_panelContent_")) {
      return child;
    }
  }
  return null;
}
function getMainWrapper() {
  const sidebar = getMainSidebar();
  const host = sidebar;
  return host?.closest?.('[class*="_wrapper_"]');
}
function getChatColumn() {
  const body = document.querySelector('[class*="_body_"][data-chat-constrained]') || document.querySelector('[class*="_body_"]');
  if (!body)
    return null;
  const candidates = body.querySelectorAll('[class*="_chatColumn_"]');
  if (candidates.length === 1)
    return candidates[0];
  for (const el of body.children) {
    if (el.querySelector('[class*="_chatToolbar_"]')) {
      return el;
    }
  }
  return null;
}
function getLandingPage() {
  return document.querySelector('[data-component="LandingPage"]');
}
function getMainDrawerWidth() {
  const drawer = getMainDrawer();
  if (!drawer)
    return 420;
  return drawer.getBoundingClientRect().width;
}

// src/dom/host-bridge.ts
function setHostBridgeContext(ctx) {
  _setupCtx = ctx;
}
function resolveCtx() {
  if (_setupCtx)
    return _setupCtx;
  if (typeof window === "undefined")
    return null;
  const global = window.spindle;
  return global ?? null;
}
function getHostBridge() {
  const ctx = resolveCtx();
  if (!ctx)
    return null;
  return {
    ui: ctx.ui,
    containers: ctx.containers,
    ctx
  };
}
async function ensureUiPanelsPermission() {
  const ctx = resolveCtx();
  if (!ctx?.permissions)
    return false;
  try {
    const granted = await ctx.permissions.getGranted();
    if (granted.includes("ui_panels"))
      return true;
    const perms = ctx.permissions;
    if (typeof perms.request !== "function")
      return false;
    const next = await perms.request(["ui_panels"], {
      reason: "Canvas needs panel access to move built-in tabs (Personas, Lorebook, etc.) into the second drawer."
    });
    return next.includes("ui_panels");
  } catch {
    return false;
  }
}
var _setupCtx = null;

// src/dom/fiber.ts
function findFiberKey(el) {
  const key = Object.keys(el).find((k) => FIBER_PREFIXES.some((prefix) => k.startsWith(prefix)));
  return key ?? null;
}
function getFiberFromElement(el) {
  const key = findFiberKey(el);
  if (!key)
    return null;
  const fiber = el[key];
  return fiber != null ? fiber : null;
}
var FIBER_PREFIXES;
var init_fiber = __esm(() => {
  FIBER_PREFIXES = ["__reactFiber$", "__preact"];
});

// src/dom/clamp.ts
function clampSidebarWidth(px) {
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(window.innerWidth * MAX_SIDEBAR_WIDTH_FRAC, px));
}
var MIN_SIDEBAR_WIDTH = 200, MAX_SIDEBAR_WIDTH_FRAC = 0.8;

// src/dom/wait-for.ts
function waitForElement(getElement, label, maxFrames = MAX_WAIT_FRAMES) {
  let attempts = 0;
  return new Promise((resolve) => {
    const check = () => {
      const el = getElement();
      if (el) {
        resolve(el);
        return;
      }
      if (++attempts > maxFrames) {
        dwarn(`waitForElement: ${label} not found after ${maxFrames} frames (~5s), giving up`);
        resolve(null);
        return;
      }
      requestAnimationFrame(check);
    };
    check();
  });
}
var MAX_WAIT_FRAMES = 300;
var init_wait_for = __esm(() => {
  init_log();
});

// src/chat/tag-buttons.ts
function scheduleTagMainSidebarButtons() {
  if (_tagMainSidebarButtonsRaf !== null)
    return;
  _tagMainSidebarButtonsRaf = requestAnimationFrame(() => {
    _tagMainSidebarButtonsRaf = null;
    tagMainSidebarButtons();
  });
}
function tagMainSidebarButtons() {
  const sidebar = getMainSidebar();
  if (!sidebar)
    return 0;
  findStoreData(true);
  const tabs = getHostStoreTabs();
  if (tabs.length === 0) {
    const fallback = getDrawerTabs();
    if (fallback.length > 0)
      return tagFromTabs(sidebar, fallback);
    return 0;
  }
  return tagFromTabs(sidebar, tabs);
}
function tagFromTabs(sidebar, tabs) {
  let tagged = 0;
  const taggedDetail = [];
  const buttons = sidebar.querySelectorAll("button[title]");
  for (const btn of buttons) {
    const existing = btn.getAttribute("data-tab-id");
    if (existing)
      continue;
    const btnTitle = btn.getAttribute("title");
    if (!btnTitle)
      continue;
    const tab = tabs.find((t) => t.title === btnTitle);
    if (tab) {
      btn.setAttribute("data-tab-id", tab.id);
      tagged++;
      taggedDetail.push({ title: btnTitle, id: tab.id, btnId: existing || "(none)" });
    }
  }
  if (tagged > 0)
    dlog(`tagMainSidebarButtons: tagged ${tagged} button(s)`, { tagged: taggedDetail });
  return tagged;
}
function startTagObserver() {
  const sidebarObserver = new MutationObserver(() => scheduleTagMainSidebarButtons());
  waitForElement(getMainSidebar, "main sidebar").then((sidebar) => {
    if (sidebar) {
      sidebarObserver.observe(sidebar, { childList: true, subtree: true });
      tagMainSidebarButtons();
    }
  });
  return () => {
    sidebarObserver.disconnect();
  };
}
var _tagMainSidebarButtonsRaf = null;
var init_tag_buttons = __esm(() => {
  init_store();
  init_wait_for();
  init_log();
});

// src/debug/styles.ts
function injectStyles(id, css) {
  if (typeof document === "undefined" || !document.head)
    return;
  const existing = document.getElementById?.(id);
  if (existing) {
    if (existing.textContent !== css)
      existing.textContent = css;
    return;
  }
  const style = document.createElement("style");
  style.id = id;
  style.textContent = css;
  document.head.appendChild(style);
}

// src/lifecycle/instance.ts
function beginLifecycle() {
  _generation++;
  _active = true;
  return _generation;
}
function endLifecycle(generation) {
  if (generation !== _generation)
    return;
  _active = false;
}
function currentLifecycleGeneration() {
  return _generation;
}
function isInstanceActive() {
  return _generation === 0 || _active;
}
function isLifecycleCurrent(generation) {
  return generation === _generation && (_generation === 0 || _active);
}
var _generation = 0, _active = false;

// src/core/model.ts
function builtinKey(id) {
  return `${BUILTIN_PREFIX}${id}`;
}
function extensionKey(extensionId, tabName) {
  return `${EXT_PREFIX}${extensionId}/${tabName}`;
}
function isBuiltinKey(key) {
  return key.startsWith(BUILTIN_PREFIX);
}
function isExtensionKey(key) {
  return key.startsWith(EXT_PREFIX);
}
function parseBuiltinKey(key) {
  if (!isBuiltinKey(key))
    return null;
  return key.slice(BUILTIN_PREFIX.length);
}
function parseExtensionKey(key) {
  if (!isExtensionKey(key))
    return null;
  const rest = key.slice(EXT_PREFIX.length);
  const slash = rest.indexOf("/");
  if (slash === -1)
    return null;
  return { extensionId: rest.slice(0, slash), tabName: rest.slice(slash + 1) };
}
function createEmptyModel(side = "left") {
  return {
    version: 2,
    primary: [],
    secondary: [],
    hidden: [],
    menuHidden: [],
    closed: [],
    active: { primary: null, secondary: null },
    drawers: {
      primary: { open: false, width: 420 },
      secondary: { open: false, width: 420 }
    },
    side
  };
}
var BUILTIN_PREFIX = "builtin:", EXT_PREFIX = "ext:";

// src/core/select.ts
function listForSide(model, side) {
  return side === "primary" ? model.primary : model.secondary;
}
function visibleKeys(model, side) {
  const list = listForSide(model, side);
  return list.filter((k) => !model.hidden.includes(k));
}
function isHidden(model, key) {
  return model.hidden.includes(key);
}
function visibleToAbsoluteIndex(model, side, visibleIndex) {
  const list = listForSide(model, side);
  if (visibleIndex < 0)
    return list.length;
  let vi = 0;
  for (let i = 0;i < list.length; i++) {
    if (!isHidden(model, list[i])) {
      if (vi === visibleIndex)
        return i;
      vi++;
    }
  }
  return list.length;
}
function activeAfterRemoval(model, side, removed) {
  const list = listForSide(model, side);
  const idx = list.indexOf(removed);
  if (idx === -1)
    return null;
  for (let i = idx - 1;i >= 0; i--) {
    const key = list[i];
    if (!isHidden(model, key) && !model.closed.includes(key))
      return key;
  }
  for (let i = idx + 1;i < list.length; i++) {
    const key = list[i];
    if (!isHidden(model, key) && !model.closed.includes(key))
      return key;
  }
  return null;
}
function keyExists(model, key) {
  return model.primary.includes(key) || model.secondary.includes(key);
}
function sideOfKey(model, key) {
  if (model.primary.includes(key))
    return "primary";
  if (model.secondary.includes(key))
    return "secondary";
  return null;
}

// src/core/reduce.ts
function removeFrom(list, key) {
  return list.filter((k) => k !== key);
}
function insertAt(list, key, index) {
  const next = list.slice();
  next.splice(index, 0, key);
  return next;
}
function toggleHidden(hidden, key, hide) {
  return toggleMembership(hidden, key, hide);
}
function toggleMembership(list, key, add) {
  const has = list.includes(key);
  if (add && !has)
    return [...list, key];
  if (!add && has)
    return list.filter((k) => k !== key);
  return list;
}
function applyMove(model, key, to, index, activateDest) {
  const from = sideOfKey(model, key);
  if (!from)
    return model;
  const srcList = listForSide(model, from);
  const idx = srcList.indexOf(key);
  if (idx === -1)
    return model;
  const wasActiveInSource = model.active[from] === key;
  const wasActiveInDest = model.active[to] === key;
  let sourceReplacement = null;
  if (wasActiveInSource && from !== to) {
    sourceReplacement = activeAfterRemoval(model, from, key);
  }
  let next = model;
  if (from === to) {
    const without = removeFrom(srcList, key);
    const absIdx = visibleToAbsoluteIndex({ ...model, [from]: without }, from, index);
    const newList = insertAt(without, key, absIdx);
    if (sameOrder(newList, srcList))
      return model;
    next = { ...model, [from]: newList };
  } else {
    const newSrc = removeFrom(srcList, key);
    const destList = listForSide(model, to);
    const absIdx = visibleToAbsoluteIndex({ ...model, [from]: newSrc }, to, index);
    const newDest = insertAt(destList, key, absIdx);
    next = {
      ...model,
      [from]: newSrc,
      [to]: newDest
    };
  }
  if (wasActiveInSource && from !== to) {
    next = { ...next, active: { ...next.active, [from]: sourceReplacement } };
    if (!activateDest && wasActiveInDest) {
      next = { ...next, active: { ...next.active, [to]: key } };
    }
  }
  if (activateDest && !isHidden(next, key)) {
    next = { ...next, active: { ...next.active, [to]: key } };
  }
  return next;
}
function applyReorder(model, key, side, index) {
  const list = listForSide(model, side);
  const idx = list.indexOf(key);
  if (idx === -1)
    return model;
  const without = removeFrom(list, key);
  const absIdx = visibleToAbsoluteIndex({ ...model, [side]: without }, side, index);
  const newList = insertAt(without, key, absIdx);
  if (sameOrder(newList, list))
    return model;
  return { ...model, [side]: newList };
}
function sameOrder(a, b) {
  if (a.length !== b.length)
    return false;
  for (let i = 0;i < a.length; i++) {
    if (a[i] !== b[i])
      return false;
  }
  return true;
}
function applySetHidden(model, key, hide) {
  if (!keyExists(model, key))
    return model;
  const nextHidden = toggleHidden(model.hidden, key, hide);
  const membershipChanged = nextHidden !== model.hidden;
  const activeAffected = hide && (model.active.primary === key || model.active.secondary === key);
  if (!membershipChanged && !activeAffected)
    return model;
  let next = membershipChanged ? { ...model, hidden: nextHidden } : model;
  if (hide) {
    if (model.active.primary === key) {
      const replacement = activeAfterRemoval(next, "primary", key);
      next = { ...next, active: { ...next.active, primary: replacement } };
    }
    if (model.active.secondary === key) {
      const replacement = activeAfterRemoval(next, "secondary", key);
      next = { ...next, active: { ...next.active, secondary: replacement } };
    }
  }
  return next;
}
function applySetMenuHidden(model, key, hide) {
  if (!keyExists(model, key))
    return model;
  const nextMenuHidden = toggleMembership(model.menuHidden, key, hide);
  if (nextMenuHidden === model.menuHidden)
    return model;
  return { ...model, menuHidden: nextMenuHidden };
}
function applySetClosed(model, key, closed) {
  if (!keyExists(model, key))
    return model;
  const nextClosed = toggleMembership(model.closed, key, closed);
  const membershipChanged = nextClosed !== model.closed;
  const activeAffected = closed && (model.active.primary === key || model.active.secondary === key);
  if (!membershipChanged && !activeAffected)
    return model;
  let next = membershipChanged ? { ...model, closed: nextClosed } : model;
  if (closed && model.active.primary === key) {
    next = { ...next, active: { ...next.active, primary: null } };
  }
  if (closed && model.active.secondary === key) {
    next = { ...next, active: { ...next.active, secondary: null } };
  }
  return next;
}
function applyDeactivate(model, side) {
  if (model.active[side] == null)
    return model;
  return { ...model, active: { ...model.active, [side]: null } };
}
function applyActivate(model, key, side) {
  const list = listForSide(model, side);
  if (!list.includes(key))
    return model;
  if (isHidden(model, key))
    return model;
  if (model.closed.includes(key))
    return model;
  if (model.active[side] === key)
    return model;
  return { ...model, active: { ...model.active, [side]: key } };
}
function applySyncActive(model, primary, secondary) {
  let next = model;
  const closed = (m, k) => m.closed.includes(k);
  if (primary !== null && next.active.primary !== primary) {
    const list = listForSide(next, "primary");
    if (list.includes(primary) && !isHidden(next, primary) && !closed(next, primary)) {
      next = { ...next, active: { ...next.active, primary } };
    }
  }
  if (secondary !== null && next.active.secondary !== secondary) {
    const list = listForSide(next, "secondary");
    if (list.includes(secondary) && !isHidden(next, secondary) && !closed(next, secondary)) {
      next = { ...next, active: { ...next.active, secondary } };
    }
  }
  return next;
}
function applySetDrawer(model, side, open, width) {
  const current = model.drawers[side];
  const newOpen = open !== undefined ? open : current.open;
  const newWidth = width !== undefined ? width : current.width;
  if (newOpen === current.open && newWidth === current.width)
    return model;
  return {
    ...model,
    drawers: {
      ...model.drawers,
      [side]: { open: newOpen, width: newWidth }
    }
  };
}
function applySwapSides(model) {
  const newSide = model.side === "left" ? "right" : "left";
  return { ...model, side: newSide };
}
function applySyncFromHost(model, observed) {
  const observedKeys = new Set(observed.tabs.map((t) => t.key));
  const observedMap = new Map(observed.tabs.map((t) => [t.key, t]));
  let next = model;
  const removeFromSide = (side, keys) => {
    const list = listForSide(next, side);
    return list.filter((k) => keys.has(k));
  };
  const newPrimary = [];
  const newSecondary = [];
  const seen = new Set;
  for (const tab of observed.tabs) {
    if (seen.has(tab.key)) {
      if (tab.location === "primary") {
        const idx = newPrimary.indexOf(tab.key);
        if (idx >= 0)
          newPrimary.splice(idx, 1);
        if (newSecondary.includes(tab.key)) {
          const sidx = newSecondary.indexOf(tab.key);
          if (sidx >= 0)
            newSecondary.splice(sidx, 1);
        }
      } else {
        const idx = newSecondary.indexOf(tab.key);
        if (idx >= 0)
          newSecondary.splice(idx, 1);
        if (newPrimary.includes(tab.key)) {
          const pidx = newPrimary.indexOf(tab.key);
          if (pidx >= 0)
            newPrimary.splice(pidx, 1);
        }
      }
    }
    seen.add(tab.key);
    if (tab.location === "primary")
      newPrimary.push(tab.key);
    else
      newSecondary.push(tab.key);
  }
  next = { ...next, primary: newPrimary, secondary: newSecondary };
  next = {
    ...next,
    hidden: next.hidden.filter((k) => observedKeys.has(k)),
    menuHidden: next.menuHidden.filter((k) => observedKeys.has(k))
  };
  const adoptActive = (side) => {
    for (const tab of observed.tabs) {
      const isActive = side === "primary" ? tab.isActiveInPrimary : tab.isActiveInSecondary;
      if (isActive && tab.location === side && !isHidden(next, tab.key) && !next.closed.includes(tab.key)) {
        return tab.key;
      }
    }
    const current = next.active[side];
    const currentTab = current === null ? undefined : observedMap.get(current);
    if (current !== null && currentTab?.location === side && !isHidden(next, current)) {
      return current;
    }
    return null;
  };
  next = {
    ...next,
    active: {
      primary: adoptActive("primary"),
      secondary: adoptActive("secondary")
    }
  };
  next = {
    ...next,
    side: observed.drawerSide,
    drawers: {
      ...next.drawers,
      primary: { open: observed.primaryOpen, width: observed.primaryWidth },
      secondary: { open: observed.secondaryOpen, width: observed.secondaryWidth }
    }
  };
  const sameContent = sameKeys(next.primary, model.primary) && sameKeys(next.secondary, model.secondary) && sameKeys(next.hidden, model.hidden) && sameKeys(next.menuHidden, model.menuHidden) && next.active.primary === model.active.primary && next.active.secondary === model.active.secondary && next.side === model.side && next.drawers.primary.open === model.drawers.primary.open && next.drawers.primary.width === model.drawers.primary.width && next.drawers.secondary.open === model.drawers.secondary.open && next.drawers.secondary.width === model.drawers.secondary.width;
  if (sameContent)
    return model;
  return next;
}
function sameKeys(a, b) {
  if (a.length !== b.length)
    return false;
  for (let i = 0;i < a.length; i++) {
    if (a[i] !== b[i])
      return false;
  }
  return true;
}
function reduce(model, intent) {
  switch (intent.t) {
    case "move":
      return applyMove(model, intent.key, intent.to, intent.index, intent.activateDest);
    case "reorder":
      return applyReorder(model, intent.key, intent.side, intent.index);
    case "setHidden":
      return applySetHidden(model, intent.key, intent.hidden);
    case "setMenuHidden":
      return applySetMenuHidden(model, intent.key, intent.hidden);
    case "setClosed":
      return applySetClosed(model, intent.key, intent.closed);
    case "activate":
      return applyActivate(model, intent.key, intent.side);
    case "deactivate":
      return applyDeactivate(model, intent.side);
    case "syncActive":
      return applySyncActive(model, intent.primary, intent.secondary);
    case "setDrawer":
      return applySetDrawer(model, intent.side, intent.open, intent.width);
    case "swapSides":
      return applySwapSides(model);
    case "syncFromHost":
      return applySyncFromHost(model, intent.observed);
    default: {
      const _exhaustive = intent;
      return model;
    }
  }
}
function foldIntents(model, intents) {
  let next = model;
  for (const intent of intents) {
    next = reduce(next, intent);
  }
  return next;
}
var init_reduce = () => {};

// src/dom/motion-prefs.ts
function prefersReducedMotion() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches === true;
  } catch {
    return false;
  }
}

// src/sidebar/animation.ts
function parseTranslateX(transform) {
  if (!transform || transform === "none")
    return 0;
  const m = transform.match(/translateX\(\s*(-?[\d.]+)\s*px\s*\)/);
  if (m)
    return parseFloat(m[1]) || 0;
  const n = transform.match(/-?[\d.]+/);
  return n ? parseFloat(n[0]) || 0 : 0;
}
function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}
function runSettleCallbacks(callbacks) {
  for (const cb of callbacks) {
    try {
      cb();
    } catch {}
  }
}
function markWrapperAnimating(wrapper) {
  wrapper.setAttribute(PANEL_ANIMATING_ATTR, "1");
}
function clearWrapperAnimating(wrapper) {
  wrapper.removeAttribute(PANEL_ANIMATING_ATTR);
}
function animFrame(wrapper, state, now) {
  if (state.start === null)
    state.start = now;
  const elapsed = now - state.start;
  const progress = Math.min(elapsed / ANIM_DURATION_MS, 1);
  const eased = easeOutCubic(progress);
  const val = state.from + (state.to - state.from) * eased;
  wrapper.style.transform = `translateX(${val}px)`;
  if (progress < 1) {
    state.raf = requestAnimationFrame((t) => animFrame(wrapper, state, t));
  } else {
    state.raf = null;
    state.start = null;
    _liveTranslateWrappers.delete(wrapper);
    clearWrapperAnimating(wrapper);
    const done = state.onComplete;
    state.onComplete = null;
    const callbacks = state.settleCallbacks;
    state.settleCallbacks = [];
    if (done) {
      try {
        done();
      } catch {}
    }
    runSettleCallbacks(callbacks);
  }
}
function cancelTranslateTween(wrapper) {
  const state = _anims.get(wrapper);
  const wasLive = _liveTranslateWrappers.has(wrapper) || state?.raf != null;
  const pending = state ? state.settleCallbacks : [];
  if (state) {
    if (state.raf != null) {
      cancelAnimationFrame(state.raf);
      state.raf = null;
      state.start = null;
      state.onComplete = null;
    }
    state.settleCallbacks = [];
  }
  _liveTranslateWrappers.delete(wrapper);
  if (wasLive)
    clearWrapperAnimating(wrapper);
  return pending;
}
function cancelWrapperAnimation(wrapper) {
  const target = wrapper ?? _lastWrapper;
  if (!target)
    return;
  const drained = cancelTranslateTween(target);
  cancelPanelToggle(target);
  runSettleCallbacks(drained);
}
function cancelAllWrapperAnimations() {
  for (const wrapper of Array.from(_liveTranslateWrappers)) {
    const drained = cancelTranslateTween(wrapper);
    runSettleCallbacks(drained);
  }
  for (const wrapper of Array.from(_livePanelWrappers))
    cancelPanelToggle(wrapper);
}
function animateWrapper(wrapper, targetPx, onComplete) {
  _lastWrapper = wrapper;
  cancelPanelToggle(wrapper);
  let state = _anims.get(wrapper);
  if (!state) {
    state = { raf: null, start: null, from: 0, to: 0, onComplete: null, settleCallbacks: [] };
    _anims.set(wrapper, state);
  }
  const carried = state.settleCallbacks;
  state.settleCallbacks = [];
  const current = parseTranslateX(wrapper.style.transform);
  state.from = current;
  state.to = targetPx;
  state.start = null;
  state.onComplete = onComplete ?? null;
  if (state.raf !== null)
    cancelAnimationFrame(state.raf);
  if (current === targetPx) {
    wrapper.style.transform = `translateX(${targetPx}px)`;
    state.raf = null;
    _liveTranslateWrappers.delete(wrapper);
    clearWrapperAnimating(wrapper);
    const done = state.onComplete;
    state.onComplete = null;
    if (done) {
      try {
        done();
      } catch {}
    }
    runSettleCallbacks(carried);
    return;
  }
  state.settleCallbacks = carried;
  _liveTranslateWrappers.add(wrapper);
  markWrapperAnimating(wrapper);
  state.raf = requestAnimationFrame((t) => animFrame(wrapper, state, t));
}
function computePanelAnchor(button, drawer) {
  if (!(drawer.width > 0) || !(drawer.height > 0))
    return null;
  const cx = button.left + button.width / 2;
  const cy = button.top + button.height / 2;
  return {
    x: (cx - drawer.left) / drawer.width * 100,
    y: (cy - drawer.top) / drawer.height * 100
  };
}
function panelRailSign(edge) {
  return edge === "top" ? -1 : 1;
}
function applyPanelPose(drawer, panel, pose, edge, anchor) {
  drawer.style.opacity = String(pose.opacity);
  drawer.style.transform = `translateY(${pose.ty}px) scale(${pose.scale})`;
  drawer.style.transformOrigin = anchor ? `${anchor.x}% ${anchor.y}%` : edge === "top" ? "50% 0%" : "50% 100%";
  if (panel)
    panel.style.opacity = String(pose.ui);
}
function resetPanelStyles(drawer, panel) {
  drawer.style.opacity = "";
  drawer.style.transform = "";
  drawer.style.transformOrigin = "";
  drawer.style.willChange = "";
  drawer.style.pointerEvents = "auto";
  if (panel)
    panel.style.opacity = "";
}
function settlePanelToggle(state, opts) {
  if (state.done)
    return;
  state.done = true;
  if (state.raf !== null) {
    cancelAnimationFrame(state.raf);
    state.raf = null;
  }
  if (state.timer !== null) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  if (_panelAnims.get(state.wrapper) === state)
    _panelAnims.delete(state.wrapper);
  _livePanelWrappers.delete(state.wrapper);
  resetPanelStyles(state.drawer, state.panel);
  state.wrapper.removeAttribute(PANEL_ANIMATING_ATTR);
  if (!state.open && !opts?.cancelled) {
    state.wrapper.style.transform = `translateX(${state.closedPx}px)`;
  }
  const done = state.onComplete;
  state.onComplete = null;
  const callbacks = state.settleCallbacks;
  state.settleCallbacks = [];
  if (done) {
    try {
      done();
    } catch {}
  }
  for (const cb of callbacks) {
    try {
      cb();
    } catch {}
  }
}
function cancelPanelToggle(wrapper) {
  const state = _panelAnims.get(wrapper);
  if (state)
    settlePanelToggle(state, { cancelled: true });
}
function isPanelAnimating(wrapper) {
  return _panelAnims.has(wrapper) || _liveTranslateWrappers.has(wrapper);
}
function whenPanelMotionSettles(wrapper, cb) {
  const bloom = _panelAnims.get(wrapper);
  if (bloom) {
    bloom.settleCallbacks.push(cb);
    return;
  }
  const tween = _anims.get(wrapper);
  if (tween && _liveTranslateWrappers.has(wrapper)) {
    tween.settleCallbacks.push(cb);
    return;
  }
  cb();
}
function panelFrame(state, now) {
  if (state.done)
    return;
  if (state.start === null)
    state.start = now;
  const t = Math.min((now - state.start) / state.duration, 1);
  const eased = easeOutCubic(t);
  const uiT = state.open ? easeOutCubic(Math.max(0, (t - PANEL_UI_PHASE) / (1 - PANEL_UI_PHASE))) : 0;
  const pose = {
    opacity: state.from.opacity + (state.to.opacity - state.from.opacity) * eased,
    ty: state.from.ty + (state.to.ty - state.from.ty) * eased,
    scale: state.from.scale + (state.to.scale - state.from.scale) * eased,
    ui: state.open ? state.from.ui + (state.to.ui - state.from.ui) * uiT : state.from.ui
  };
  state.cur = pose;
  applyPanelPose(state.drawer, state.panel, pose, state.edge, state.anchor);
  if (t < 1) {
    state.raf = requestAnimationFrame((n) => panelFrame(state, n));
  } else {
    settlePanelToggle(state);
  }
}
function animatePanelToggle(wrapper, drawer, opts) {
  _lastWrapper = wrapper;
  const carried = cancelTranslateTween(wrapper);
  const closedPx = opts.closedPx ?? 0;
  let existing = _panelAnims.get(wrapper) ?? null;
  if (existing) {
    if (!opts.open && !existing.open) {
      runSettleCallbacks(carried);
      return;
    }
    if (existing.raf !== null)
      cancelAnimationFrame(existing.raf);
    if (existing.timer !== null)
      clearTimeout(existing.timer);
    existing.done = true;
    existing.raf = null;
    existing.timer = null;
    existing.settleCallbacks = [];
  } else if (!opts.open && parseTranslateX(wrapper.style.transform) === closedPx) {
    runSettleCallbacks(carried);
    return;
  }
  const panel = drawer.querySelector?.(".sidebar-ux-panel") ?? null;
  const anchor = opts.anchor && Number.isFinite(opts.anchor.x) && Number.isFinite(opts.anchor.y) ? opts.anchor : null;
  const sign = panelRailSign(opts.edge);
  const from = existing ? existing.cur : opts.open ? {
    opacity: 0,
    ty: sign * PANEL_ENTER_PX,
    scale: PANEL_SCALE,
    ui: PANEL_UI_FROM
  } : { opacity: 1, ty: 0, scale: 1, ui: 1 };
  const to = opts.open ? { opacity: 1, ty: 0, scale: 1, ui: 1 } : anchor ? { opacity: 0, ty: sign * PANEL_EXIT_PX, scale: PANEL_SCALE, ui: from.ui } : { opacity: 0, ty: 0, scale: 1, ui: from.ui };
  const state = {
    raf: null,
    timer: null,
    start: null,
    duration: opts.open ? PANEL_OPEN_MS : PANEL_CLOSE_MS,
    open: opts.open,
    edge: opts.edge,
    closedPx,
    wrapper,
    drawer,
    panel,
    anchor,
    from,
    to,
    cur: from,
    onComplete: opts.onComplete ?? null,
    settleCallbacks: carried,
    done: false
  };
  if (opts.open)
    wrapper.style.transform = "translateX(0)";
  applyPanelPose(drawer, panel, from, opts.edge, anchor);
  drawer.style.pointerEvents = "none";
  drawer.style.willChange = "opacity, transform";
  wrapper.setAttribute(PANEL_ANIMATING_ATTR, "1");
  _panelAnims.set(wrapper, state);
  _livePanelWrappers.add(wrapper);
  if (prefersReducedMotion()) {
    applyPanelPose(drawer, panel, to, opts.edge, anchor);
    state.cur = to;
    settlePanelToggle(state);
    return;
  }
  state.timer = setTimeout(() => settlePanelToggle(state), state.duration + PANEL_SETTLE_GRACE_MS);
  state.raf = requestAnimationFrame((n) => panelFrame(state, n));
}
var ANIM_DURATION_MS = 350, _anims, _lastWrapper = null, _liveTranslateWrappers, _panelAnims, _livePanelWrappers, PANEL_OPEN_MS = 270, PANEL_CLOSE_MS = 270, PANEL_ENTER_PX = 10, PANEL_EXIT_PX = 8, PANEL_SCALE = 0.985, PANEL_UI_FROM = 0.55, PANEL_UI_PHASE = 0.1, PANEL_SETTLE_GRACE_MS = 100, PANEL_ANIMATING_ATTR = "data-canvas-panel-animating";
var init_animation = __esm(() => {
  _anims = new WeakMap;
  _liveTranslateWrappers = new Set;
  _panelAnims = new WeakMap;
  _livePanelWrappers = new Set;
});

// src/sidebar/panel-motion.ts
function suppressNextCloseAnchor(side) {
  _suppressCloseAnchor[side] = true;
}
function ensureAnchorTracking() {
  if (_tracking)
    return;
  _tracking = true;
  Promise.resolve().then(() => (init_dispatch(), {})).then(({}) => {
    const sync = () => {
      const model = getModel();
      if (!model)
        return;
      const host = getHost();
      for (const side of Object.keys(_anchors)) {
        const key = model?.active[side] ?? null;
        if (!key) {
          _anchors[side].current = null;
          continue;
        }
        const rec = { key, liveId: host ? host.resolve(key) : null };
        _anchors[side].current = rec;
        _anchors[side].last = rec;
      }
    };
    sync();
    onModelChanged(sync);
  }).catch(() => {});
}
function findStripButton(side, rec) {
  if (!rec || typeof document === "undefined")
    return null;
  const owner = side === "primary" ? PIN_OWNER_MAIN : PIN_OWNER_SECONDARY;
  const candidates = document.querySelectorAll("button[data-tab-id], button[data-mirror-key]");
  for (const el of Array.from(candidates)) {
    const matches = rec.liveId !== null && el.getAttribute("data-tab-id") === rec.liveId || side === "primary" && el.getAttribute("data-mirror-key") === rec.key;
    if (!matches || !el.isConnected)
      continue;
    const host = el.closest(PIN_HOST_SEL);
    if (!host || host.getAttribute(PIN_OWNER_ATTR) !== owner)
      continue;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0)
      return el;
  }
  return null;
}
function resolveAnchor(side, drawer, mode) {
  const state = _anchors[side];
  const rec = mode === "open" ? state.current : state.current ?? state.last;
  const button = findStripButton(side, rec);
  if (!button)
    return null;
  return computePanelAnchor(button.getBoundingClientRect(), drawer.getBoundingClientRect());
}
function animateDrawerOpen(wrapper, drawer, side) {
  if (!isHorizontalStrip()) {
    animateWrapper(wrapper, 0);
    return;
  }
  ensureAnchorTracking();
  wrapper.style.transform = "translateX(0)";
  const anchor = resolveAnchor(side, drawer, "open");
  animatePanelToggle(wrapper, drawer, {
    open: true,
    edge: getStripEdge() ?? "top",
    anchor
  });
}
function animateDrawerClose(wrapper, drawer, closedPx, side) {
  const suppressed = _suppressCloseAnchor[side];
  _suppressCloseAnchor[side] = false;
  if (!isHorizontalStrip()) {
    animateWrapper(wrapper, closedPx);
    return;
  }
  ensureAnchorTracking();
  animatePanelToggle(wrapper, drawer, {
    open: false,
    edge: getStripEdge() ?? "top",
    closedPx,
    anchor: suppressed ? null : resolveAnchor(side, drawer, "close")
  });
}
var PIN_HOST_SEL = ".sidebar-ux-tab-list-pin-host", PIN_OWNER_ATTR = "data-pin-owner", PIN_OWNER_MAIN = "main", PIN_OWNER_SECONDARY = "secondary", _anchors, _tracking = false, _suppressCloseAnchor;
var init_panel_motion = __esm(() => {
  init_animation();
  init_state();
  _anchors = {
    primary: { current: null, last: null },
    secondary: { current: null, last: null }
  };
  _suppressCloseAnchor = { primary: false, secondary: false };
  ensureAnchorTracking();
});

// src/sidebar/styles.ts
function injectHorizontalStripStyles() {
  injectStyles("sidebar-ux-location-horizontal", HORIZONTAL_STRIP_CSS);
}
function injectStartStripTopStyles() {
  injectStyles("sidebar-ux-start-strip-top", `@media (min-width: 601px) {
${START_STRIP_TOP_CSS}
${START_STRIP_TOP_DIVIDER_CSS}
  }`);
}
function injectDrawerTabStyles() {
  injectStyles("sidebar-ux-drawer-tab-styles", `
    /* Ghost grace is presentation-only; !important keeps other inline
       visibility applicators from flashing a missing extension button. */
    .sidebar-ux-tab-list button[data-canvas-ghost-pending="true"] {
      display: none !important;
    }
    .sidebar-ux-drawer-tab {
      box-sizing: border-box;
      flex-shrink: 0;
      align-self: flex-start;
      width: var(--sidebar-ux-drawer-tab-w, 48px);
      height: var(--sidebar-ux-drawer-tab-h, auto);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--sidebar-ux-drawer-tab-gap, 8px);
      padding-top: var(--sidebar-ux-drawer-tab-pt, 16px);
      padding-right: var(--sidebar-ux-drawer-tab-pr, 8px);
      padding-bottom: var(--sidebar-ux-drawer-tab-pb, 20px);
      padding-left: var(--sidebar-ux-drawer-tab-pl, 8px);
      border: var(--sidebar-ux-drawer-tab-border, 1px solid var(--lumiverse-border-hover));
      background: var(--lcs-glass-bg, var(--lumiverse-bg));
      color: var(--lumiverse-text-muted);
      cursor: pointer;
      pointer-events: auto;
      transition: background 0.2s ease, border-color 0.2s ease, color 0.2s ease;
    }
    .sidebar-ux-drawer-tab:hover {
      background: var(--lumiverse-bg-hover, var(--lumiverse-bg));
      border-color: var(--lumiverse-primary-050);
      color: var(--lumiverse-text);
    }
    .sidebar-ux-drawer-tab--active {
      background: var(--lumiverse-bg-hover, var(--lumiverse-bg));
      border-color: var(--lumiverse-primary-050);
      color: var(--lumiverse-text);
    }
    .sidebar-ux-drawer-tab--active:hover {
      background: var(--lumiverse-bg-hover, var(--lumiverse-bg));
      border-color: var(--lumiverse-primary-050);
      color: var(--lumiverse-text);
    }
    .sidebar-ux-drawer-tab-icon {
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--lumiverse-primary);
    }
    .sidebar-ux-drawer-tab-icon svg {
      width: var(--sidebar-ux-drawer-tab-icon-size, 16px);
      height: var(--sidebar-ux-drawer-tab-icon-size, 16px);
      flex-shrink: 0;
    }
    /* Icon container — matches main drawer .extIconSvg
       (ViewportDrawer.module.css:284-290). */
    .sidebar-ux-tab-list button[data-tab-id] > span:first-child {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    /* Label typography — matches main drawer .tabLabel
       (ViewportDrawer.module.css:241-252). The base selector covers every
       button carrying data-tab-id (secondary + mirror after the host tagger
       runs); the two mirror selectors cover mirror buttons WITHOUT
       data-tab-id — extension tabs are not tagged by host React, so a mirror
       button whose host never received Canvas's data-tab-id tag would
       otherwise drop out of this rule and render its label at the inherited
       (larger) font size. Same selector pattern as the label-color rule
       below. */
    .sidebar-ux-tab-list button[data-tab-id] .sidebar-ux-tab-label,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn .sidebar-ux-tab-label,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn .sidebar-ux-tab-label {
      font-size: calc(9px * var(--lumiverse-font-scale, 1));
      font-weight: 500;
      line-height: 1;
      text-align: center;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 48px;
      flex-shrink: 0;
    }
    /* Base button color — matches main drawer .tabBtn
       (ViewportDrawer.module.css:213). */
    /* Tab-list button chrome — under secondary wrapper (unpinned) or the
       body-level pin host (secondary reparent + main mirror strip).
       Main mirror buttons use .sidebar-ux-main-tab-mirror-btn (may lack
       data-tab-id until the host tagger runs). */
    .sidebar-ux-secondary-wrapper .sidebar-ux-tab-list button[data-tab-id],
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button[data-tab-id],
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button[data-tab-id],
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn {
      color: var(--lumiverse-text-muted);
      border-radius: 8px;
      background: transparent;
      border: none;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      /* Square tabs matching Lumiverse tabBtn (48) / tabBtnLabeled (56).
         Host .tabBtn has no padding — only explicit height. */
      width: 100%;
      height: 48px;
      flex-shrink: 0;
      gap: 1px;
      padding: 0;
      box-sizing: border-box;
      transition: all 0.2s ease;
    }
    .sidebar-ux-secondary-wrapper .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-labeled,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-labeled,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn.sidebar-ux-tab-labeled,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-labeled,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn.sidebar-ux-tab-labeled {
      height: 56px;
    }
    /* Label color — matches main drawer .tabLabel
       (ViewportDrawer.module.css:245). */
    .sidebar-ux-secondary-wrapper .sidebar-ux-tab-list button[data-tab-id] .sidebar-ux-tab-label,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button[data-tab-id] .sidebar-ux-tab-label,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn .sidebar-ux-tab-label,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button[data-tab-id] .sidebar-ux-tab-label,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn .sidebar-ux-tab-label {
      color: var(--lumiverse-text-dim);
    }
    /* Per-tab hover — mirrors Lumiverse's .tabBtn:hover
       (ViewportDrawer.module.css:222-225). Rounded corners. */
    .sidebar-ux-secondary-wrapper .sidebar-ux-tab-list button[data-tab-id]:hover,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button[data-tab-id]:hover,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn:hover,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button[data-tab-id]:hover,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn:hover {
      background: var(--lumiverse-primary-015);
      color: var(--lumiverse-text);
      border-radius: 8px;
    }
    /* Hover icon color is set on the SVG itself (not only inherited from
       the button) so removing .sidebar-ux-tab-active mid-hover does not
       flash purple: without this, the SVG briefly inherits the active
       button color (primary) and transitions 0.2s back to text/white. */
    .sidebar-ux-secondary-wrapper .sidebar-ux-tab-list button[data-tab-id]:hover svg,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button[data-tab-id]:hover svg,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn:hover svg,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button[data-tab-id]:hover svg,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn:hover svg,
    .sidebar-ux-secondary-wrapper .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active:hover svg,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active:hover svg,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn.sidebar-ux-tab-active:hover svg,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active:hover svg,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn.sidebar-ux-tab-active:hover svg {
      color: var(--lumiverse-text);
    }
    /* Smooth color transition for SVG icons (matches the tabBtn
       transition: all 0.2s ease which only covers the button). */
    .sidebar-ux-secondary-wrapper .sidebar-ux-tab-list button[data-tab-id] svg,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button[data-tab-id] svg,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn svg,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button[data-tab-id] svg,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn svg {
      transition: color 0.2s ease;
    }
    /* Smooth color transition for labels. */
    .sidebar-ux-secondary-wrapper .sidebar-ux-tab-list button[data-tab-id] .sidebar-ux-tab-label,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button[data-tab-id] .sidebar-ux-tab-label,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn .sidebar-ux-tab-label,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button[data-tab-id] .sidebar-ux-tab-label,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn .sidebar-ux-tab-label {
      transition: color 0.2s ease, opacity 0.2s ease, height 0.2s ease, margin 0.2s ease;
    }
    /* Per-tab active state — mirrors Lumiverse's .tabBtnActive
       (ViewportDrawer.module.css:227-237) exactly: box-shadow
       indicator + directional border-radius. */
    .sidebar-ux-secondary-wrapper .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn.sidebar-ux-tab-active,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn.sidebar-ux-tab-active {
      /* !important so leftover inline styles cannot kill the fill */
      background: var(--lumiverse-primary-020, rgba(139, 92, 246, 0.2)) !important;
      color: var(--lumiverse-primary, #a78bfa) !important;
      box-shadow: inset 3px 0 0 var(--lumiverse-primary, #a78bfa) !important;
      border-radius: 0 8px 8px 0;
    }
    .sidebar-ux-secondary-wrapper.sidebar-ux-side-left .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active,
    .sidebar-ux-main-mirror-wrapper.sidebar-ux-side-left .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active,
    .sidebar-ux-main-mirror-wrapper.sidebar-ux-side-left .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn.sidebar-ux-tab-active,
    .sidebar-ux-tab-list-pin-host.sidebar-ux-side-left .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active,
    .sidebar-ux-tab-list-pin-host.sidebar-ux-side-left .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn.sidebar-ux-tab-active {
      box-shadow: inset -3px 0 0 var(--lumiverse-primary, #a78bfa) !important;
      border-radius: 8px 0 0 8px;
    }
    .sidebar-ux-secondary-wrapper .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active .sidebar-ux-tab-label,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active .sidebar-ux-tab-label,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn.sidebar-ux-tab-active .sidebar-ux-tab-label,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active .sidebar-ux-tab-label,
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn.sidebar-ux-tab-active .sidebar-ux-tab-label {
      color: var(--lumiverse-primary);
    }
  `);
  injectStyles("sidebar-ux-icon-size-styles", `
    .sidebar-ux-tab-list button[data-tab-id] > span > svg,
    .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn > span > svg {
      width: 20px;
      height: 20px;
      flex-shrink: 0;
    }
  `);
  injectStyles("sidebar-ux-os-start-button", OS_START_BUTTON_CSS);
  injectStyles("sidebar-ux-os-header-actions", `
    .sidebar-ux-panel-header-actions {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .sidebar-ux-panel-header [data-canvas-os-hidden] {
      display: none !important;
    }
    /* D17 parking: no displayed window → no stale parked content when the
       drawer is (re)opened via the edge toggle. Keep the parked host DOM —
       this is display suppression, never unmount (spec §4.6).
       The :not([data-canvas-panel-animating]) guard: while a motion is
       running the content must stay visible and move/fade with the panel
       (feedback 2026-09-15 — parking mid-fade made the content vanish
       instantly). The attribute covers BOTH the Top/Bottom bloom and the
       Sides translate tween (2026-09-17) and is set/cleared by
       sidebar/animation.ts (PANEL_ANIMATING_ATTR; literal here because this
       module is a leaf on purpose). */
    .sidebar-ux-main-mirror-wrapper[data-canvas-os-no-active]:not([data-canvas-panel-animating]) .sidebar-ux-panel-content {
      display: none !important;
    }
  `);
  injectStyles("sidebar-ux-shadow-close-suppress", `
    .sidebar-ux-shell[data-drawer-open="false"]:not([data-canvas-panel-animating]) > .sidebar-ux-drawer {
      box-shadow: none !important;
    }
  `);
  injectStyles("canvas-ux-secondary-mobile", SECONDARY_MOBILE_CSS);
  injectStyles("canvas-moved-active-toggle", `
    .sidebar-ux-secondary-wrapper .sidebar-ux-panel-content [data-canvas-moved]:not([data-canvas-active]) {
      display: none !important;
    }
  `);
  injectStyles("canvas-main-mirror-tab-list-structure", `
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list.sidebar-ux-main-tab-list-mirror,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list.sidebar-ux-main-tab-list-mirror {
      overflow-y: hidden;
      min-height: 0;
    }
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list-main,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list-main {
      flex: 1 1 auto;
      min-height: 0;
      display: flex;
      flex-direction: column;
      /* Host .tabList gap is 2px, not sidebar's 4px. */
      gap: 2px;
      overflow-x: hidden;
      overflow-y: auto;
      scrollbar-width: none;
    }
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list-main::-webkit-scrollbar,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list-main::-webkit-scrollbar {
      display: none;
    }
    .sidebar-ux-tab-list-pin-host .sidebar-ux-tab-list-bottom,
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list-bottom,
    /* Secondary drawer's OS Start dock (unpinned fallback — the pinned case
       already matches the host selector above): same divider chrome as the
       main drawer's Settings dock, owned by the container, not the button. */
    .sidebar-ux-secondary-wrapper .sidebar-ux-tab-list-bottom {
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin-top: auto;
      padding-top: 8px;
      border-top: 1px solid var(--lumiverse-primary-020);
    }
  `);
}
var SECONDARY_WIDTH_VAR = "--sidebar-ux-secondary-w", MAIN_MIRROR_WIDTH_VAR = "--sidebar-ux-main-mirror-w", CANVAS_MAIN_ACTIVE_CLASS = "sidebar-ux-canvas-main-active", CANVAS_MAIN_OPEN_CLASS = "sidebar-ux-canvas-main-open", TAB_LIST_WIDTH_PX = 56, TAB_STRIP_BACKGROUND = "color-mix(in srgb, var(--lumiverse-primary) 6%, var(--lumiverse-bg-deep))", SECONDARY_MOBILE_CSS = `
@media (max-width: 600px) {
  .sidebar-ux-secondary-wrapper > .sidebar-ux-drawer {
    flex-direction: column !important;
    overflow: hidden !important;
  }
  .sidebar-ux-secondary-wrapper > .sidebar-ux-drawer > .sidebar-ux-tab-list {
    width: 100% !important;
    flex-direction: row !important;
    overflow-x: auto !important;
    overflow-y: hidden !important;
    scrollbar-width: none !important;
    -ms-overflow-style: none !important;
    border-bottom: 1px solid var(--lumiverse-primary-020) !important;
    border-left: none !important;
    border-right: none !important;
    padding: 6px 8px !important;
  }
  /* Hide webkit scrollbar */
  .sidebar-ux-secondary-wrapper > .sidebar-ux-drawer > .sidebar-ux-tab-list::-webkit-scrollbar {
    display: none !important;
  }
  /* Tab buttons: uniform width on mobile horizontal layout.
     Matches main sidebar's mobile tabBtnLabeled size (52×48). */
  .sidebar-ux-tab-list button[data-tab-id] {
    width: 52px !important;
    min-width: 0;
    flex-shrink: 0;
    padding: 6px 4px !important;
  }
  .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-labeled {
    width: 52px !important;
    height: 48px !important;
  }
  /* OS Start button parity: the mobile row pins the same 52×48 geometry
     (the base OS_START_BUTTON_CSS width:100% would stretch the row). */
  .sidebar-ux-tab-list button[data-canvas-os-start] {
    width: 52px !important;
    height: 48px !important;
    min-width: 0;
    flex-shrink: 0;
    padding: 6px 4px !important;
  }
  /* OS Start dock on the mobile Sides row (this sheet turns the list into a
     row): same inline treatment as the main mirror's Settings dock — no top
     border, divider on the tab-facing left edge, 4px gaps. Top/Bottom keeps
     the HORIZONTAL_STRIP_CSS dock rules (location-scoped, more specific). */
  .sidebar-ux-secondary-wrapper .sidebar-ux-tab-list > .sidebar-ux-tab-list-bottom {
    display: flex !important;
    flex-direction: row !important;
    align-items: center !important;
    flex-shrink: 0 !important;
    margin-top: 0 !important;
    padding-top: 0 !important;
    padding-left: 4px !important;
    margin-left: 4px !important;
    border-top: none !important;
    border-left: 1px solid var(--lumiverse-primary-020) !important;
    gap: 2px !important;
  }
  /* Active tab: bottom underline on mobile. Must match
     .sidebar-ux-side-left specificity and use !important —
     desktop rules set inset 3px/–3px with !important and
     would otherwise win. */
  .sidebar-ux-secondary-wrapper .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active,
  .sidebar-ux-secondary-wrapper.sidebar-ux-side-left .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active,
  .sidebar-ux-secondary-wrapper.sidebar-ux-side-right .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active {
    box-shadow: inset 0 -3px 0 var(--lumiverse-primary) !important;
    border-radius: 8px 8px 0 0 !important;
  }
  /* Hide secondary's drawerTab when primary is open on mobile */
  body.canvas-ux-mobile-primary-open .sidebar-ux-drawer-tab {
    display: none !important;
    pointer-events: none !important;
  }
  /* Hide main's drawerTab when secondary is open on mobile.
     The Canvas shell's handle class is .sidebar-ux-drawer-tab (hyphenated),
     which does NOT contain the host camelCase substring drawerTab — the
     [class*="drawerTab"] selector only covers the host chrome. Match the
     Canvas class explicitly or the main edge toggle stays visible over the
     open secondary. */
  body.canvas-ux-mobile-secondary-open [class*="drawerTab"],
  body.canvas-ux-mobile-secondary-open .sidebar-ux-drawer-tab {
    display: none !important;
    pointer-events: none !important;
  }
  /* Mutual exclusion must be interactive too, not just visual. The drawer
     re-enables pointer-events:auto inline, and while the main shell is
     covered/stacked behind the open secondary a tap on the exposed edge
     could still hit main-shell chrome and open the main drawer. Make the
     whole covered shell inert (descendants included). */
  body.canvas-ux-mobile-secondary-open .sidebar-ux-main-mirror-wrapper,
  body.canvas-ux-mobile-secondary-open .sidebar-ux-main-mirror-wrapper * {
    pointer-events: none !important;
  }
  /* Symmetric: the secondary shell is inert while the main drawer is open. */
  body.canvas-ux-mobile-primary-open .sidebar-ux-secondary-wrapper,
  body.canvas-ux-mobile-primary-open .sidebar-ux-secondary-wrapper * {
    pointer-events: none !important;
  }
    /* Host main drawer on mobile: oversize by 1px to match the +1px oversize
     on Canvas secondary drawers.  Under fractional zoom/AA the host's
     --app-scaled-viewport-width resolves ~1px short of the visual viewport,
     leaving a 1px underfill gap when the drawer is open (translateX(0)).
     Adding 1px to the width via calc() fills that gap.
     The extra 1px is harmless on desktop (@media >600px scoped below). */
  [class*="wrapperLeft"],
  [class*="wrapperRight"] {
    --drawer-panel-w: calc(var(--app-scaled-viewport-width, calc(100vw / var(--lumiverse-ui-scale, 1))) + 1px) !important;
  }
  /* Backdrop: full-viewport overlay that darkens the screen (including the
     safe area at the top) when the secondary drawer is open on mobile.
     Mirrors Lumiverse's main-drawer .backdrop element
     (ViewportDrawer.module.css:101-109 + ViewportDrawer.tsx:174-184).
     The secondary wrapper itself stays at top: env(safe-area-inset-top)
     so the drawer tab aligns vertically with the main drawer tab; the
     backdrop is a SEPARATE fixed-position layer behind the wrapper that
     fills the entire viewport (inset:0), so the safe-area-inset-top zone
     is also darkened. Body class is toggled by setMobileOpenClass() in
     mobile-exclusion.ts:99-110 (called from openSecondarySidebar /
     closeSecondarySidebar). pointer-events: none — purely visual, so
     chat/touch interactions underneath are unaffected (the user closes
     via the X button in the secondary header). */
  body.canvas-ux-mobile-secondary-open::before {
    content: '';
    position: fixed;
    inset: 0;
    background: var(--lumiverse-fill-heavy);
    z-index: 9989;
    pointer-events: none;
  }
}
`, MAIN_MIRROR_MOBILE_CSS = `
@media (max-width: 600px) {
  .sidebar-ux-main-mirror-wrapper > .sidebar-ux-drawer {
    flex-direction: column !important;
    overflow: hidden !important;
    /* Belt-and-braces full-bleed: matches the JS inline width set by
       createDrawerShell(fullViewportWidth) / syncMainMirrorToViewport.
       Same +1px oversize (fractional zoom/AA underfill). Literal is
       inlined (drawer-shell ↔ styles cycle: styles is a leaf module). */
    width: calc(var(--app-scaled-viewport-width, calc(100vw / var(--lumiverse-ui-scale, 1))) + 1px) !important;
  }
  .sidebar-ux-main-mirror-wrapper > .sidebar-ux-drawer > .sidebar-ux-tab-list {
    width: 100% !important;
    flex-direction: row !important;
    align-items: center !important;
    overflow-x: auto !important;
    overflow-y: hidden !important;
    scrollbar-width: none !important;
    -ms-overflow-style: none !important;
    border-bottom: 1px solid var(--lumiverse-primary-020) !important;
    border-top: none !important;
    border-left: none !important;
    border-right: none !important;
    padding: 6px 8px !important;
    gap: 2px !important;
  }
  .sidebar-ux-main-mirror-wrapper > .sidebar-ux-drawer > .sidebar-ux-tab-list::-webkit-scrollbar {
    display: none !important;
  }
  /* S7 host-shaped strip: [ .sidebar-ux-tab-list-main, .sidebar-ux-tab-list-bottom ]
     live INSIDE the list, each forced to inline flex-direction: column by
     the renderer (ensureMirrorListStructure, main-renderer.ts) for the desktop
     vertical layout. Without flipping them here the outer row has a single
     column child and every button still stacks vertically on mobile. Class
     names are literal (main-renderer imports styles — no cycle). */
  .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list > .sidebar-ux-tab-list-main {
    flex-direction: row !important;
    align-items: center !important;
    flex: 1 1 auto !important;
    min-width: 0 !important;
    min-height: auto !important;
    overflow-x: auto !important;
    overflow-y: hidden !important;
    scrollbar-width: none !important;
    -ms-overflow-style: none !important;
    gap: 2px !important;
  }
  .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list > .sidebar-ux-tab-list-main::-webkit-scrollbar {
    display: none !important;
  }
  /* Settings dock inline at the row end (host .sidebarBottom mobile rules). */
  .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list > .sidebar-ux-tab-list-bottom {
    display: flex !important;
    flex-direction: row !important;
    align-items: center !important;
    flex-shrink: 0 !important;
    margin-top: 0 !important;
    padding-top: 0 !important;
    padding-left: 4px !important;
    margin-left: 4px !important;
    border-top: none !important;
    border-left: 1px solid var(--lumiverse-primary-020) !important;
    gap: 2px !important;
  }
  /* The renderer writes width: 100% inline on every mirror button (correct
     for the desktop vertical strip). In the mobile row that would stretch
     each button to the full scroller width — pin the host mobile geometry. */
  .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn {
    width: 52px !important;
    height: 48px !important;
    min-width: 0 !important;
    flex-shrink: 0 !important;
    padding: 6px 4px !important;
  }
  /* OS Start button parity — same mobile row geometry (base width:100% would
     stretch the row). Kept as a separate rule so the mirror selector above
     stays a stable convention anchor (mobile-active-tab-css test). */
  .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button[data-canvas-os-start] {
    width: 52px !important;
    height: 48px !important;
    min-width: 0 !important;
    flex-shrink: 0 !important;
    padding: 6px 4px !important;
  }
  .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn.sidebar-ux-tab-labeled {
    width: 52px !important;
    height: 48px !important;
  }
  /* Active tab: bottom underline on mobile. Must beat the desktop
     .sidebar-ux-side-left/right inset rules → same shape as the
     secondary block (wrapper-scoped + !important). */
  .sidebar-ux-main-mirror-wrapper .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active,
  .sidebar-ux-main-mirror-wrapper.sidebar-ux-side-left .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active,
  .sidebar-ux-main-mirror-wrapper.sidebar-ux-side-right .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active {
    box-shadow: inset 0 -3px 0 var(--lumiverse-primary) !important;
    border-radius: 8px 8px 0 0 !important;
  }
  /* Panel content fills below the horizontal list. */
  .sidebar-ux-main-mirror-wrapper > .sidebar-ux-drawer > .sidebar-ux-panel {
    flex: 1 1 auto !important;
    min-height: 0 !important;
    width: 100% !important;
  }
}
`, LOCATION_CLASS_SIDES = "sidebar-ux-location-sides", LOCATION_CLASS_TOP = "sidebar-ux-location-top", LOCATION_CLASS_BOTTOM = "sidebar-ux-location-bottom", STRIP_HEIGHT_PX = 56, STRIP_HEIGHT_VAR = "--sidebar-ux-strip-h", HORIZONTAL_STRIP_CSS, OS_START_BUTTON_CSS = `
  .sidebar-ux-tab-list button[data-canvas-os-start] {
    width: 100%;
    height: 48px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    padding: 0;
    box-sizing: border-box;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--lumiverse-text-muted);
    cursor: pointer;
    transition: all 0.2s ease;
  }
  .sidebar-ux-tab-list button[data-canvas-os-start]:hover {
    background: var(--lumiverse-primary-015);
    color: var(--lumiverse-text);
    border-radius: 8px;
  }
  .sidebar-ux-tab-list button[data-canvas-os-start] > svg {
    width: 20px;
    height: 20px;
    flex-shrink: 0;
    transition: color 0.2s ease;
  }
  .sidebar-ux-tab-list button[data-canvas-os-start]:hover > svg {
    color: var(--lumiverse-text);
  }
`, START_STRIP_TOP_DIVIDER_CLASS = "sidebar-ux-start-strip-top-divider", START_STRIP_TOP_CSS = `
  html.sidebar-ux-start-at-strip-top .sidebar-ux-tab-list > button[data-canvas-os-start] {
    margin-bottom: 0;
  }
`, START_STRIP_TOP_DIVIDER_CSS;
var init_styles = __esm(() => {
  HORIZONTAL_STRIP_CSS = `
/* List fills the fixed zone host absolutely (never fixed + width:100% —
   a fixed element's containing block is the viewport, which would span a
   half-zone list across the whole screen). */
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"] > .sidebar-ux-tab-list,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"] > .sidebar-ux-tab-list {
  position: absolute !important;
  inset: 0 !important;
  display: flex !important;
  flex-direction: row !important;
  align-items: center !important;
  width: auto !important;
  height: 100% !important;
  padding: 4px 8px !important;
  gap: 2px !important;
  overflow-x: auto !important;
  overflow-y: hidden !important;
  scrollbar-width: none !important;
  -ms-overflow-style: none !important;
  border-top: none !important;
  border-right: none !important;
  border-bottom: none !important;
  border-left: none !important;
  pointer-events: auto !important;
}
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"] > .sidebar-ux-tab-list::-webkit-scrollbar,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"] > .sidebar-ux-tab-list::-webkit-scrollbar {
  display: none !important;
}

/* Chat-facing 1px edge separator (six-concerns #2): same primary-020 token
   as the panel↔chat border (CHAT_FACING_BORDER in tab-position.ts). Inset
   box-shadow, not a border — the strip arithmetic (4 + 48 + 4 = 56) has no
   room for a border pair without clipping the 48px buttons (overflow-y is
   hidden). The active-tab indicator is a child; the 4px padding keeps the
   line clear of it. (2px in the first pass; user-tuned to 1px.) */
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"] > .sidebar-ux-tab-list {
  box-shadow: inset 0 -1px 0 var(--lumiverse-primary-020) !important;
}
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"] > .sidebar-ux-tab-list {
  box-shadow: inset 0 1px 0 var(--lumiverse-primary-020) !important;
}

/* ── Dual-drawer split (Top/Bottom) ─────────────────────────────────────
   One full-width painted surface (the main list) + a transparent secondary
   overlay anchored to its screen edge. The overlay's inner edge is the
   split, carried by --sidebar-ux-hsplit (a % of the strip; written by
   tab-position.syncHorizontalSplit). The main lane is padded by the same
   value PLUS both safe-area insets (the overlay edge is inset-anchored) so
   each drawer's tabs stay in their own region — same percentage basis as
   the fixed host width (viewport), so the edges coincide at any split.
   Selectors need the owner + axis + location tier to beat the base list
   rule (0,3,1) and inline backgrounds; axis-gating keeps the Sides pinned
   list (same data-pin-owner) untouched. */

/* Secondary overlay list: no surface of its own, and the chat-facing
   separator is suppressed — the main list paints it once, and the token is
   translucent (double paint would darken the line). */
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-tab-list,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-tab-list {
  background: transparent !important;
  box-shadow: none !important;
}

/* Main lane: pad the list's secondary-facing side out to the split. The
   background paints through the padding (full-width surface); max() keeps
   the plain 8px gutter while there is no zone. The lane edge must meet the
   overlay's inset-anchored edge, so both safe-area insets are added: at
   zero insets + present var the sum is exactly the hsplit var, and the
   var's fallback is the negated inset sum, so an absent var collapses to
   the 8px gutter. The sidebar side classes name the MAIN drawer's side, so
   the secondary sits opposite: main right → lane starts on the left; main
   left → lane ends on the right. */
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"][data-pin-owner="main"].sidebar-ux-side-right:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__) > .sidebar-ux-tab-list,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"][data-pin-owner="main"].sidebar-ux-side-right:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__) > .sidebar-ux-tab-list {
  padding-left: max(8px, calc(env(safe-area-inset-left, 0px) + env(safe-area-inset-right, 0px) + var(--sidebar-ux-hsplit, calc(-1 * (env(safe-area-inset-left, 0px) + env(safe-area-inset-right, 0px)))))) !important;
}
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"][data-pin-owner="main"].sidebar-ux-side-left:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__) > .sidebar-ux-tab-list,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"][data-pin-owner="main"].sidebar-ux-side-left:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__) > .sidebar-ux-tab-list {
  padding-right: max(8px, calc(env(safe-area-inset-left, 0px) + env(safe-area-inset-right, 0px) + var(--sidebar-ux-hsplit, calc(-1 * (env(safe-area-inset-left, 0px) + env(safe-area-inset-right, 0px)))))) !important;
}

/* Boundary handle: hidden everywhere by default (Sides keeps its pinned
   list but has no split), shown only on the horizontal secondary host at
   the overlay's inner edge (physical placement matches the physical host
   anchoring). 12px grab zone, 1px visual line. */
[data-pin-owner="secondary"] > .sidebar-ux-hsplit-handle {
  display: none !important;
}
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-hsplit-handle,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-hsplit-handle {
  display: block !important;
  position: absolute;
  top: 0;
  bottom: 0;
  width: 12px;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  pointer-events: auto !important;
  touch-action: none;
  cursor: col-resize;
  z-index: 1;
}
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"][data-pin-owner="secondary"].sidebar-ux-side-left > .sidebar-ux-hsplit-handle,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"][data-pin-owner="secondary"].sidebar-ux-side-left > .sidebar-ux-hsplit-handle {
  right: -6px;
  left: auto;
}
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"][data-pin-owner="secondary"].sidebar-ux-side-right > .sidebar-ux-hsplit-handle,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"][data-pin-owner="secondary"].sidebar-ux-side-right > .sidebar-ux-hsplit-handle {
  left: -6px;
  right: auto;
}
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-hsplit-handle::after,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-hsplit-handle::after {
  content: '' !important;
  position: absolute;
  top: 6px;
  bottom: 6px;
  left: 50%;
  /* 1px BORDER, not a 1px background. At fractional browser zoom (75% →
     1 CSS px = 0.75 device px) a 1px-wide background antialiases to ~half
     coverage, while the border paint path keeps a near-full-intensity
     hairline — the same reason every other 1px UI border stays visible
     (live report 2026-09-16: "other 1px lines show up"). Measured at
     DPR 0.75 over a light tab button: background 1px → delta 15/30;
     border 1px → delta 28/43. */
  width: 0;
  margin: 0;
  border-left: 1px solid var(--lumiverse-primary-020) !important;
  background: transparent !important;
  /* Idle: hidden. The line fades in only while the pointer is inside the
     strip band and within SPLIT_REVEAL_RADIUS_PX (100) of the boundary —
     the --near class toggled by tab-position's proximity tracker — or
     when the handle is directly hovered / focused / dragged. The radius is
     measured in JS: a CSS :hover zone wide enough for 100px would swallow
     tab clicks. */
  opacity: 0;
  transition: opacity 150ms ease;
  pointer-events: none;
}
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-hsplit-handle:hover::after,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-hsplit-handle:hover::after,
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-hsplit-handle:focus-visible::after,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-hsplit-handle:focus-visible::after,
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-hsplit-handle.sidebar-ux-hsplit-handle--active::after,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-hsplit-handle.sidebar-ux-hsplit-handle--active::after {
  border-left-color: var(--lumiverse-primary-050, var(--lumiverse-primary-020)) !important;
  /* Directly engaged (hover/focus/drag) always shows the line, independent
     of the 100px proximity tracker. */
  opacity: 1 !important;
}

/* Proximity reveal: tab-position's document pointer tracker toggles
   the --near class only while the pointer is inside the strip band and
   within 100px of the boundary; the opacity transition above fades it. */
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-hsplit-handle.sidebar-ux-hsplit-handle--near::after,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-hsplit-handle.sidebar-ux-hsplit-handle--near::after {
  opacity: 1 !important;
}
/* Touch/coarse-pointer (and the mobile sheet width): the split still applies
   but there is no handle — same policy as DnD and the resize handles. */
@media (max-width: 600px), (pointer: coarse) {
  [data-strip-axis="horizontal"][data-pin-owner="secondary"] > .sidebar-ux-hsplit-handle {
    display: none !important;
  }
}

/* Buttons: square 48x48 (56 - 4 - 4). Beats the renderer inline width:100%
   and the OS Start button's base width:100% (OS_START_BUTTON_CSS) — a row
   must never stretch it. */
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"] .sidebar-ux-tab-list button[data-tab-id],
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"] .sidebar-ux-tab-list button[data-tab-id],
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"] .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"] .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn,
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"] .sidebar-ux-tab-list button[data-canvas-os-start],
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"] .sidebar-ux-tab-list button[data-canvas-os-start] {
  width: 48px !important;
  height: 48px !important;
  min-width: 48px !important;
  flex-shrink: 0 !important;
  padding: 0 !important;
}

/* OS Start button: OUTERMOST slot of its own dock/list, at the drawer-side
   screen edge (left-attached strip → first item; right-attached → last).
   CSS-owned so an S4 in-place side flip re-orders immediately — the old
   inline btn.style.order (JS, keyed on getMainDrawerSide at ensure time)
   kept the stale value until a shell remount/refresh, which left the Options
   dock on the edge instead of Start. The Settings button inside the dock has
   the default order:0; the values also work in the no-dock fallback, where
   the list's sections default to 0. Placed AFTER the 48×48 sizing rule so
   os-start-button-css.test.ts keeps parsing the sizing block as the first
   [data-canvas-os-start] occurrence.

   These outer rules are the unstamped default. The inner variant
   (startButtonAlwaysOnScreenEdge off, chrome-locations sets
   .sidebar-ux-start-edge-inner on <html>) overrides them below with higher
   specificity — a root class, not per-host attrs, so pin-host recreation
   cannot drop the variant. */
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"].sidebar-ux-side-left .sidebar-ux-tab-list button[data-canvas-os-start],
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"].sidebar-ux-side-left .sidebar-ux-tab-list button[data-canvas-os-start] {
  order: -1 !important;
}
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"].sidebar-ux-side-right .sidebar-ux-tab-list button[data-canvas-os-start],
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"].sidebar-ux-side-right .sidebar-ux-tab-list button[data-canvas-os-start] {
  order: 1 !important;
}
/* Inner variant: Start on the TAB-FACING side of its dock. Left side:
   order:1 puts Start AFTER the gear regardless of DOM order — the secondary
   dock appends its gear, so its DOM can be [start, gear], where an order tie
   at 0 left Start outermost (M3 2026-09-19). Right side: order:-1 — Start
   before the gear (tab-facing on a right-attached strip). */
html.sidebar-ux-start-edge-inner.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"].sidebar-ux-side-left .sidebar-ux-tab-list button[data-canvas-os-start],
html.sidebar-ux-start-edge-inner.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"].sidebar-ux-side-left .sidebar-ux-tab-list button[data-canvas-os-start] {
  order: 1 !important;
}
html.sidebar-ux-start-edge-inner.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"].sidebar-ux-side-right .sidebar-ux-tab-list button[data-canvas-os-start],
html.sidebar-ux-start-edge-inner.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"].sidebar-ux-side-right .sidebar-ux-tab-list button[data-canvas-os-start] {
  order: -1 !important;
}

/* Main strip's inner section: row + fills the zone. Cluster anchoring lives
   on the SECTION (not the outer list) via the host's drawer-side class. */
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"] .sidebar-ux-tab-list > .sidebar-ux-tab-list-main,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"] .sidebar-ux-tab-list > .sidebar-ux-tab-list-main {
  display: flex !important;
  flex-direction: row !important;
  align-items: center !important;
  flex: 1 1 auto !important;
  min-width: 0 !important;
  min-height: auto !important;
  height: 100% !important;
  overflow-x: auto !important;
  overflow-y: hidden !important;
  scrollbar-width: none !important;
  -ms-overflow-style: none !important;
  gap: 2px !important;
}
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"] .sidebar-ux-tab-list > .sidebar-ux-tab-list-main::-webkit-scrollbar,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"] .sidebar-ux-tab-list > .sidebar-ux-tab-list-main::-webkit-scrollbar {
  display: none !important;
}
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"].sidebar-ux-side-left .sidebar-ux-tab-list > .sidebar-ux-tab-list-main,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"].sidebar-ux-side-left .sidebar-ux-tab-list > .sidebar-ux-tab-list-main {
  justify-content: flex-start !important;
}
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"].sidebar-ux-side-right .sidebar-ux-tab-list > .sidebar-ux-tab-list-main,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"].sidebar-ux-side-right .sidebar-ux-tab-list > .sidebar-ux-tab-list-main {
  justify-content: flex-start !important;
}
/* Right-anchored clusters (2026-09-15, final form): a zero-width
   pseudo-element is ALWAYS the first flex item and absorbs the positive free
   space with margin-left:auto — NEVER justify-content:flex-end on the
   scroller. flex-end pushes the overflow past the inline-start edge, which
   is not part of the scrollable region — scrollWidth collapses to
   clientWidth and the earliest tabs become unreachable (live bug 2026-09-13,
   right-side main drawer is the host default). The auto margin absorbs only
   POSITIVE free space: it right-anchors while the tabs fit and resolves to 0
   once they overflow, leaving flex-start with a fully reachable scroll range.
   The anchor is a PSEUDO, not a class on a button: button-identity stamping
   (first visible / skip hidden / re-stamp after add-remove-reorder) broke
   three times in three days — a hidden first button (2026-09-14), a removed
   or mid-drag reparented anchor button (2026-09-15), and finally the DnD
   drop-slot placeholder being excluded, so the overlay settled on the
   un-anchored slot while the post-commit real button jumped to the anchored
   one (2026-09-15). The pseudo exists in EVERY state — hidden/removed/
   reparented buttons, empty lists, placeholder slot holders — so no JS
   participant and no lifecycle remain. Fit-case geometry is pixel-identical
   to the old class marker (verified in-browser); under overflow the pseudo's
   own flex gap adds 2px of leading space, harmless. */
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"].sidebar-ux-side-right .sidebar-ux-tab-list > .sidebar-ux-tab-list-main::before,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"].sidebar-ux-side-right .sidebar-ux-tab-list > .sidebar-ux-tab-list-main::before {
  content: '' !important;
  flex: 0 0 0 !important;
  width: 0 !important;
  min-width: 0 !important;
  height: 0 !important;
  margin: 0 0 0 auto !important;
  padding: 0 !important;
  border: none !important;
  pointer-events: none !important;
}

/* Secondary list (buttons are direct children): anchor to the drawer edge. */
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"].sidebar-ux-side-left > .sidebar-ux-tab-list,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"].sidebar-ux-side-left > .sidebar-ux-tab-list {
  justify-content: flex-start !important;
}
/* Explicit flex-start on the right-side scrollers too — the anchor is the
   pseudo's auto margin below; the scroller itself must never be flex-end
   (S8 #1 scroll-lock). */
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"].sidebar-ux-side-right > .sidebar-ux-tab-list,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"].sidebar-ux-side-right > .sidebar-ux-tab-list {
  justify-content: flex-start !important;
}
/* Same pseudo spacer for the leaf scroller: the secondary list, and the
   outer main-mirror list in the legacy flat fallback (buttons as direct
   children). On the structured outer list the section's flex-grow consumes
   the free space first, so the auto margin here is inert (probe-verified:
   dock and section positions unchanged). */
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"].sidebar-ux-side-right > .sidebar-ux-tab-list::before,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"].sidebar-ux-side-right > .sidebar-ux-tab-list::before {
  content: '' !important;
  flex: 0 0 0 !important;
  width: 0 !important;
  min-width: 0 !important;
  height: 0 !important;
  margin: 0 0 0 auto !important;
  padding: 0 !important;
  border: none !important;
  pointer-events: none !important;
}

/* Settings dock: pinned to the drawer-side screen edge (outer end), tabs grow
   inward from it. The dock comes BEFORE the tabs on a left-side host
   (order:-1 — the DOM order is [main, bottom]) and AFTER them on a right-side
   host (plain DOM order), so it always sits flush against the host's outer
   edge instead of the cluster's inner end (which was mid-bar whenever both
   zones were present — live feedback 2026-09-14). The divider always faces
   the tabs; the opposite-side spacing/border is cleared so only one divider
   can win (the S6 mobile sheet writes left-side values at lower specificity). */
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"] .sidebar-ux-tab-list > .sidebar-ux-tab-list-bottom,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"] .sidebar-ux-tab-list > .sidebar-ux-tab-list-bottom {
  display: flex !important;
  flex-direction: row !important;
  align-items: center !important;
  flex-shrink: 0 !important;
  margin-top: 0 !important;
  padding-top: 0 !important;
  border-top: none !important;
  gap: 2px !important;
}
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"].sidebar-ux-side-left .sidebar-ux-tab-list > .sidebar-ux-tab-list-bottom,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"].sidebar-ux-side-left .sidebar-ux-tab-list > .sidebar-ux-tab-list-bottom {
  order: -1 !important;
  margin-left: 0 !important;
  padding-left: 0 !important;
  border-left: none !important;
  margin-right: 4px !important;
  padding-right: 4px !important;
  border-right: 1px solid var(--lumiverse-primary-020) !important;
}
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"].sidebar-ux-side-right .sidebar-ux-tab-list > .sidebar-ux-tab-list-bottom,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"].sidebar-ux-side-right .sidebar-ux-tab-list > .sidebar-ux-tab-list-bottom {
  order: 0 !important;
  margin-right: 0 !important;
  padding-right: 0 !important;
  border-right: none !important;
  margin-left: 4px !important;
  padding-left: 4px !important;
  border-left: 1px solid var(--lumiverse-primary-020) !important;
}

/* Inner variant + no VISIBLE Settings gear: a lone Start has no sibling to
   reorder within the outer-anchored dock, so the setting would be a silent
   no-op. Move the DOCK across the tabs (divider/margins mirrored) so Start
   lands on the tab-facing side. :has counts only a displayed gear — a gear
   hidden by the location setting must not suppress the flip (M2 2026-09-19). */
html.sidebar-ux-start-edge-inner.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"].sidebar-ux-side-left .sidebar-ux-tab-list > .sidebar-ux-tab-list-bottom:not(:has(button[data-canvas-settings-gear]:not(.sidebar-ux-options-hidden))),
html.sidebar-ux-start-edge-inner.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"].sidebar-ux-side-left .sidebar-ux-tab-list > .sidebar-ux-tab-list-bottom:not(:has(button[data-canvas-settings-gear]:not(.sidebar-ux-options-hidden))) {
  order: 1 !important;
  margin-right: 0 !important;
  padding-right: 0 !important;
  border-right: none !important;
  margin-left: 4px !important;
  padding-left: 4px !important;
  border-left: 1px solid var(--lumiverse-primary-020) !important;
}
html.sidebar-ux-start-edge-inner.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"].sidebar-ux-side-right .sidebar-ux-tab-list > .sidebar-ux-tab-list-bottom:not(:has(button[data-canvas-settings-gear]:not(.sidebar-ux-options-hidden))),
html.sidebar-ux-start-edge-inner.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"].sidebar-ux-side-right .sidebar-ux-tab-list > .sidebar-ux-tab-list-bottom:not(:has(button[data-canvas-settings-gear]:not(.sidebar-ux-options-hidden))) {
  order: -1 !important;
  margin-left: 0 !important;
  padding-left: 0 !important;
  border-left: none !important;
  margin-right: 4px !important;
  padding-right: 4px !important;
  border-right: 1px solid var(--lumiverse-primary-020) !important;
}

/* Active indicator on the panel-facing side: top-edge strip -> bottom inset,
   bottom-edge strip -> top inset. */
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"] .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active,
html.${LOCATION_CLASS_TOP} [data-strip-axis="horizontal"] .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn.sidebar-ux-tab-active {
  box-shadow: inset 0 -3px 0 var(--lumiverse-primary) !important;
  border-radius: 8px 8px 0 0 !important;
}
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"] .sidebar-ux-tab-list button[data-tab-id].sidebar-ux-tab-active,
html.${LOCATION_CLASS_BOTTOM} [data-strip-axis="horizontal"] .sidebar-ux-tab-list button.sidebar-ux-main-tab-mirror-btn.sidebar-ux-tab-active {
  box-shadow: inset 0 3px 0 var(--lumiverse-primary) !important;
  border-radius: 0 0 8px 8px !important;
}

/* Chat + Landing top/bottom reserve. CSS-owned so it works with the
   L/R-only reflow contract and on mobile (reflow early-returns there).

   Host structure: .body is a flex ROW (height:100%) whose child
   .chatColumn has height:100%. A cross-axis margin on a row flex item does
   NOT reduce its height, so the column becomes 100% + 56px and the host's
   overflow:clip cuts the bottom 56px — the composer. The reserve therefore
   also lands on .chatColumnInner (a column-flex child with default
   flex-shrink): margin-bottom:56 shrinks it to 100% - 56, which lifts the
   composer above the strip in BOTTOM mode and (combined with the outer top
   margin) makes the inner exactly fill the visible lane in TOP mode.
   User-confirmed local fix (2026-09-15) productized; only CSS-owned so it
   applies on mobile too where updateChatReflow early-returns.

   SPECIFICITY: the selectors carry the :not(#__theme_studio_authority_a/b__)
   guards. They are INERT for matching (no element carries those ids), but they
   add the 2-ID authority tier used by Theme Studio's "strong" overrides
   (:where(base):not(#a):not(#b)), whose !important rules would otherwise
   beat Canvas on specificity and drop the reserve (verified against a live
   Theme Studio project that sets a strong margin-bottom on
   _chatColumnInner_). Keep the guards on every rule that owns the reserve —
   an unguarded rule loses to a themed override even with !important. */
html.${LOCATION_CLASS_TOP} [class*="_chatColumn_"]:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__) {
  margin-top: var(--sidebar-ux-strip-h, 56px) !important;
}
html.${LOCATION_CLASS_BOTTOM} [class*="_chatColumn_"]:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__) {
  margin-bottom: var(--sidebar-ux-strip-h, 56px) !important;
}
html.${LOCATION_CLASS_TOP} [class*="_chatColumnInner_"]:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__),
html.${LOCATION_CLASS_BOTTOM} [class*="_chatColumnInner_"]:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__) {
  margin-bottom: var(--sidebar-ux-strip-h, 56px) !important;
}
html.${LOCATION_CLASS_TOP} [data-component="LandingPage"]:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__) {
  margin-top: var(--sidebar-ux-strip-h, 56px) !important;
}
html.${LOCATION_CLASS_BOTTOM} [data-component="LandingPage"]:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__) {
  margin-bottom: var(--sidebar-ux-strip-h, 56px) !important;
}
`;
  START_STRIP_TOP_DIVIDER_CSS = `
  html.sidebar-ux-start-at-strip-top .sidebar-ux-tab-list > .${START_STRIP_TOP_DIVIDER_CLASS} {
    flex-shrink: 0;
    margin: 3px 0;
    border-top: 1px solid var(--lumiverse-primary-020);
  }
`;
});

// src/sidebar/drawer-shell.ts
function closedTransformPx(side, widthPx) {
  const w = Math.ceil(widthPx) + 1;
  return side === "left" ? -w : w;
}
function applyWrapperStripEdge(wrapper, edge) {
  if (!wrapper)
    return;
  const safeTop = "env(safe-area-inset-top, 0px)";
  const safeBottom = "env(safe-area-inset-bottom, 0px)";
  const strip = "var(--sidebar-ux-strip-h, 56px)";
  const top = edge === "top" ? `calc(${safeTop} + ${strip})` : safeTop;
  const bottom = edge === "bottom" ? `calc(${safeBottom} + ${strip})` : safeBottom;
  if (wrapper.style.top !== top)
    wrapper.style.top = top;
  if (wrapper.style.bottom !== bottom)
    wrapper.style.bottom = bottom;
}
function syncSpacerForLocation(spacer, location) {
  if (!spacer)
    return;
  if (location === "sides") {
    if (spacer.style.width !== "56px")
      spacer.style.width = "56px";
    if (spacer.style.height !== "auto")
      spacer.style.height = "auto";
  } else {
    if (spacer.style.width !== "0px")
      spacer.style.width = "0px";
    if (spacer.style.height !== "0px")
      spacer.style.height = "0px";
  }
}
function readWidthCssVar(varName, fallback = 420) {
  try {
    const style = document.documentElement?.style;
    if (!style?.getPropertyValue)
      return fallback;
    const n = parseFloat(style.getPropertyValue(varName));
    return isFinite(n) && n > 0 ? n : fallback;
  } catch {
    return fallback;
  }
}
function readUiScale() {
  try {
    return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--lumiverse-ui-scale")) || 1;
  } catch {
    return 1;
  }
}
function createDrawerShell(options) {
  const {
    owner,
    side,
    widthCssVar,
    defaultWidth = 420,
    initialWidth,
    initialOpen = false,
    fullViewportWidth = false,
    title: titleText = "Drawer",
    drawerTabDisplay = "none",
    stripEdge = null,
    onDrawerTabClick,
    onHeaderClose
  } = options;
  const wrapperClass = owner === "secondary" ? "sidebar-ux-secondary-wrapper" : "sidebar-ux-main-mirror-wrapper";
  const wrapper = document.createElement("div");
  wrapper.className = `${wrapperClass} sidebar-ux-shell sidebar-ux-side-${side}`;
  wrapper.setAttribute("data-drawer-owner", owner);
  wrapper.dataset.drawerOpen = initialOpen ? "true" : "false";
  const cssVarWidth = parseFloat(document.documentElement.style.getPropertyValue(widthCssVar));
  const rawWidth = initialWidth && initialWidth > 0 ? initialWidth : isFinite(cssVarWidth) && cssVarWidth > 0 ? cssVarWidth : defaultWidth;
  const initWidth = fullViewportWidth ? Math.round(window.innerWidth / readUiScale()) : Math.ceil(clampSidebarWidth(rawWidth));
  document.documentElement.style.setProperty(widthCssVar, `${initWidth}px`);
  const initWrapperTransform = initialOpen ? "translateX(0)" : `translateX(${closedTransformPx(side, initWidth)}px)`;
  wrapper.style.cssText = `
    position: fixed;
    top: env(safe-area-inset-top, 0px); bottom: env(safe-area-inset-bottom, 0px);
    z-index: 9990;
    display: flex;
    align-items: stretch;
    pointer-events: none;
    transform: ${initWrapperTransform};
    ${side === "left" ? `left: 0; flex-direction: row-reverse;` : `right: 0; flex-direction: row;`};
  `;
  applyWrapperStripEdge(wrapper, stripEdge);
  injectDrawerTabStyles();
  const drawerTab = document.createElement("button");
  drawerTab.className = "sidebar-ux-drawer-tab";
  drawerTab.style.cssText = `
    display: ${drawerTabDisplay};
    border-${side === "left" ? "left" : "right"}: none;
    border-radius: ${side === "left" ? "0 12px 12px 0" : "12px 0 0 12px"};
  `;
  const iconWrapper = document.createElement("div");
  iconWrapper.className = "sidebar-ux-drawer-tab-icon";
  iconWrapper.innerHTML = owner === "main" ? VANILLA_MAIN_DRAWER_TAB_ICON : CANVAS_DRAWER_TAB_ICON;
  drawerTab.appendChild(iconWrapper);
  if (onDrawerTabClick) {
    drawerTab.addEventListener("click", onDrawerTabClick);
  }
  const drawer = document.createElement("div");
  drawer.className = "sidebar-ux-drawer";
  drawer.style.cssText = `
    width: ${fullViewportWidth ? FULL_BLEED_WIDTH_EXPR : `var(${widthCssVar}, ${defaultWidth}px)`};
    height: 100%;
    position: relative;
    display: flex;
    background: var(--lumiverse-bg-deep);
    box-shadow: var(--lumiverse-shadow-xl);
    pointer-events: auto;
    isolation: isolate;
    flex-direction: ${side === "right" ? "row" : "row-reverse"};
  `;
  const tabList = document.createElement("div");
  tabList.className = "sidebar-ux-tab-list";
  tabList.style.cssText = `
    width: 56px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    padding: 6px 0;
    gap: 4px;
    overflow-y: auto;
    scrollbar-width: none;
    border-${side === "right" ? "right" : "left"}: 1px solid var(--lumiverse-primary-020);
    background: ${TAB_STRIP_BACKGROUND};
  `;
  const panel = document.createElement("div");
  panel.className = "sidebar-ux-panel";
  panel.style.cssText = `
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  `;
  const header = document.createElement("div");
  header.className = "sidebar-ux-panel-header";
  header.style.cssText = `
    min-height: var(--sidebar-ux-panel-header-h, 48px);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--sidebar-ux-panel-header-pt, 12px) 16px var(--sidebar-ux-panel-header-pb, 12px);
    border-bottom: var(--sidebar-ux-panel-header-border-bottom, 1px solid var(--lumiverse-primary-015));
    background: var(--sidebar-ux-panel-header-bg, var(--lumiverse-primary-008, rgba(255, 255, 255, 0.02)));
    flex-shrink: 0;
  `;
  const title = document.createElement("h2");
  title.className = "sidebar-ux-panel-title";
  title.style.cssText = `
    margin: 0;
    font-size: var(--sidebar-ux-panel-header-font-size, calc(15px * var(--lumiverse-font-scale, 1)));
    font-weight: 600;
    color: var(--lumiverse-text);
  `;
  title.textContent = titleText;
  const closeBtn = document.createElement("button");
  closeBtn.className = "sidebar-ux-close-btn";
  closeBtn.type = "button";
  closeBtn.setAttribute("aria-label", "Close");
  closeBtn.style.cssText = `
    width: 32px;
    height: 32px;
    flex-shrink: 0;
    background: transparent;
    border: none;
    border-radius: 8px;
    color: var(--lumiverse-text-muted);
    cursor: pointer;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background 0.15s ease, color 0.15s ease;
  `;
  closeBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L6 18M6 6l12 12"/></svg>`;
  if (onHeaderClose) {
    closeBtn.addEventListener("click", onHeaderClose);
  }
  const headerActions = document.createElement("div");
  headerActions.className = HEADER_ACTIONS_CLASS;
  headerActions.appendChild(closeBtn);
  header.appendChild(title);
  header.appendChild(headerActions);
  const content = document.createElement("div");
  content.className = "sidebar-ux-panel-content";
  content.style.cssText = `
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior-y: contain;
    --sidebar-ux-content-pt: 12px;
    --sidebar-ux-content-pr: 12px;
    --sidebar-ux-content-pb: 40px;
    --sidebar-ux-content-pl: 12px;
    padding: var(--sidebar-ux-content-pt) var(--sidebar-ux-content-pr) var(--sidebar-ux-content-pb) var(--sidebar-ux-content-pl);
    position: relative;
  `;
  panel.appendChild(header);
  panel.appendChild(content);
  drawer.appendChild(tabList);
  drawer.appendChild(panel);
  wrapper.appendChild(drawerTab);
  wrapper.appendChild(drawer);
  if (typeof window !== "undefined" && typeof CustomEvent !== "undefined") {
    try {
      window.dispatchEvent(new CustomEvent(DRAWER_SHELL_CREATED_EVENT, { detail: { owner } }));
    } catch {}
  }
  return {
    wrapper,
    drawerTab,
    drawer,
    tabList,
    panel,
    header,
    title,
    headerActions,
    closeBtn,
    content,
    side,
    widthCssVar,
    owner
  };
}
function restyleShellSide(wrapper, side) {
  if (!wrapper)
    return;
  wrapper.classList.toggle("sidebar-ux-side-left", side === "left");
  wrapper.classList.toggle("sidebar-ux-side-right", side === "right");
  const ws = wrapper.style;
  if (side === "left") {
    ws.setProperty("left", "0");
    ws.removeProperty("right");
    ws.setProperty("flex-direction", "row-reverse");
  } else {
    ws.setProperty("right", "0");
    ws.removeProperty("left");
    ws.setProperty("flex-direction", "row");
  }
  const tabList = wrapper.querySelector(".sidebar-ux-tab-list");
  const pinned = tabList === null;
  const horizontalLocation = typeof document !== "undefined" && !!document.documentElement?.classList && (document.documentElement.classList.contains(LOCATION_CLASS_TOP) || document.documentElement.classList.contains(LOCATION_CLASS_BOTTOM));
  const drawer = wrapper.querySelector(".sidebar-ux-drawer");
  if (drawer && !horizontalLocation) {
    const wantFlex = side === "right" ? pinned ? "row-reverse" : "row" : pinned ? "row" : "row-reverse";
    drawer.style.setProperty("flex-direction", wantFlex);
  }
  const drawerTab = wrapper.querySelector(".sidebar-ux-drawer-tab");
  if (drawerTab) {
    if (side === "left") {
      drawerTab.style.setProperty("border-left", "none");
      drawerTab.style.removeProperty("border-right");
      drawerTab.style.setProperty("border-radius", "0 12px 12px 0");
    } else {
      drawerTab.style.setProperty("border-right", "none");
      drawerTab.style.removeProperty("border-left");
      drawerTab.style.setProperty("border-radius", "12px 0 0 12px");
    }
  }
  if (tabList) {
    if (side === "right") {
      tabList.style.setProperty("border-right", "1px solid var(--lumiverse-primary-020)");
      tabList.style.removeProperty("border-left");
    } else {
      tabList.style.setProperty("border-left", "1px solid var(--lumiverse-primary-020)");
      tabList.style.removeProperty("border-right");
    }
  }
}
var HEADER_ACTIONS_CLASS = "sidebar-ux-panel-header-actions", DRAWER_SHELL_CREATED_EVENT = "canvas:drawer-shell-created", FULL_BLEED_WIDTH_EXPR = "calc(var(--app-scaled-viewport-width, calc(100vw / var(--lumiverse-ui-scale, 1))) + 1px)", CANVAS_DRAWER_TAB_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/></svg>`, VANILLA_MAIN_DRAWER_TAB_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/><path d="M4 17v2"/><path d="M5 18H3"/></svg>`;
var init_drawer_shell = __esm(() => {
  init_styles();
});

// src/sidebar/dock-offset.ts
function getDockInsets() {
  if (typeof document === "undefined")
    return { left: 0, right: 0 };
  const appEl = document.querySelector("[data-app-root]");
  if (!appEl)
    return { left: 0, right: 0 };
  const left = parseFloat(appEl.style.getPropertyValue("--spindle-dock-left")) || 0;
  const right = parseFloat(appEl.style.getPropertyValue("--spindle-dock-right")) || 0;
  return { left, right };
}
function stripPinnedOn(side) {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") {
    return false;
  }
  const hosts = document.querySelectorAll(PIN_HOST_SEL2);
  for (const host of Array.from(hosts)) {
    const el = host;
    if (el.getAttribute?.("data-strip-axis") === "horizontal")
      continue;
    const s = el.classList.contains(SIDE_LEFT_CLASS) ? "left" : "right";
    if (s === side)
      return true;
  }
  return false;
}
function readComputedStyle(el) {
  try {
    return window.getComputedStyle(el);
  } catch {
    return null;
  }
}
function findDockPanels() {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") {
    return [];
  }
  const out = [];
  for (const cached of Array.from(_knownDockNodes)) {
    if (!cached.isConnected)
      _knownDockNodes.delete(cached);
  }
  const els = document.querySelectorAll("div");
  for (const el of Array.from(els)) {
    if (_knownDockNodes.has(el)) {
      out.push(el);
      continue;
    }
    const cs = readComputedStyle(el);
    if (!cs)
      continue;
    if (cs.position !== "fixed")
      continue;
    if (cs.zIndex !== "9980")
      continue;
    if (cs.top !== "0px" || cs.bottom !== "0px")
      continue;
    if (cs.left !== "0px" && cs.right !== "0px" && !el.style.left && !el.style.right)
      continue;
    _knownDockNodes.add(el);
    out.push(el);
  }
  return out;
}
function dockEdgeOf(panel, cs) {
  if (cs) {
    if (cs.right === "0px")
      return "right";
    if (cs.left === "0px")
      return "left";
    if (panel.style.left && cs.right === "auto")
      return "left";
    if (panel.style.right && cs.left === "auto")
      return "right";
  }
  if (panel.style.left)
    return "left";
  if (panel.style.right)
    return "right";
  return null;
}
function updateDockOffsets() {
  if (!isInstanceActive())
    return;
  if (typeof document === "undefined" || typeof window === "undefined")
    return;
  const dock = getDockInsets();
  if (dock.left === 0 && dock.right === 0)
    return;
  const stripLeft = stripPinnedOn("left");
  const stripRight = stripPinnedOn("right");
  const insetsChanged = _lastInsets === null || _lastInsets.left !== dock.left || _lastInsets.right !== dock.right;
  _lastInsets = { left: dock.left, right: dock.right };
  const panels = insetsChanged ? findDockPanels() : Array.from(_knownDockNodes);
  for (const panel of panels) {
    const cs = readComputedStyle(panel);
    const edge = dockEdgeOf(panel, cs);
    if (!edge)
      continue;
    const offset = edge === "left" ? stripLeft : stripRight;
    if (offset) {
      if (edge === "left") {
        if (panel.style.left !== `${DOCK_EDGE_OFFSET_PX}px`) {
          panel.style.left = `${DOCK_EDGE_OFFSET_PX}px`;
          dlog("[dock-offset] shifted left dock right of strip", { offset: DOCK_EDGE_OFFSET_PX });
        }
        if (panel.style.right)
          panel.style.right = "";
      } else {
        if (panel.style.right !== `${DOCK_EDGE_OFFSET_PX}px`) {
          panel.style.right = `${DOCK_EDGE_OFFSET_PX}px`;
          dlog("[dock-offset] shifted right dock left of strip", { offset: DOCK_EDGE_OFFSET_PX });
        }
        if (panel.style.left)
          panel.style.left = "";
      }
    } else if (panel.style.left || panel.style.right) {
      panel.style.left = "";
      panel.style.right = "";
      dlog("[dock-offset] cleared dock edge offset", { edge });
    }
  }
}
var DOCK_EDGE_OFFSET_PX, PIN_HOST_SEL2 = ".sidebar-ux-tab-list-pin-host", SIDE_LEFT_CLASS = "sidebar-ux-side-left", _knownDockNodes, _lastInsets = null;
var init_dock_offset = __esm(() => {
  init_styles();
  init_log();
  DOCK_EDGE_OFFSET_PX = TAB_LIST_WIDTH_PX;
  _knownDockNodes = new Set;
});

// src/sidebar/strip-gutter.ts
function injectStripGutterStyles() {
  injectStyles(STYLE_ID, `
    /* Static taskbar-mode chrome for Welcome only — no transition.
       Chat column is owned by chat reflow (higher-churn open/close margins). */
    html.${STRIP_GUTTER_CLASS} [data-component="LandingPage"] {
      margin-left: var(${STRIP_L_VAR}, 0px) !important;
      margin-right: var(${STRIP_R_VAR}, 0px) !important;
    }
    @media (max-width: 600px) {
      html.${STRIP_GUTTER_CLASS} [data-component="LandingPage"] {
        margin-left: 0 !important;
        margin-right: 0 !important;
      }
    }
  `);
}
function stopStripGutterObservers() {
  if (_dockObserver) {
    _dockObserver.disconnect();
    _dockObserver = null;
  }
  if (_mediaQuery && _onMediaChange) {
    _mediaQuery.removeEventListener("change", _onMediaChange);
  }
  _mediaQuery = null;
  _onMediaChange = null;
}
function clearStripGutterVars() {
  const root = document.documentElement;
  root.classList.remove(STRIP_GUTTER_CLASS);
  root.style.removeProperty(STRIP_L_VAR);
  root.style.removeProperty(STRIP_R_VAR);
  updateDockOffsets();
}
function ensureStripGutterObservers() {
  if (!_dockObserver) {
    const appEl = document.querySelector("[data-app-root]");
    if (appEl) {
      _dockObserver = new MutationObserver(() => {
        updateStripGutters();
        updateDockOffsets();
      });
      _dockObserver.observe(appEl, { attributes: true, attributeFilter: ["style"] });
    }
  }
  if (!_mediaQuery) {
    _mediaQuery = window.matchMedia("(max-width: 600px)");
    _onMediaChange = (e) => {
      if (e.matches) {
        clearStripGutterVars();
      } else {
        updateStripGutters();
      }
    };
    _mediaQuery.addEventListener("change", _onMediaChange);
  }
}
function computeStripGutters() {
  const mainSide = getMainDrawerSide();
  const mainBase = TAB_LIST_WIDTH_PX;
  const secondaryBase = hasSecondaryAssignedTabs() ? TAB_LIST_WIDTH_PX : 0;
  let leftBase = 0;
  let rightBase = 0;
  if (mainSide === "left") {
    leftBase = mainBase;
    rightBase = secondaryBase;
  } else {
    rightBase = mainBase;
    leftBase = secondaryBase;
  }
  return { left: leftBase, right: rightBase };
}
function clearStripGutters() {
  clearStripGutterVars();
  stopStripGutterObservers();
}
function updateStripGutters() {
  if (!isInstanceActive())
    return;
  if (isHorizontalStrip()) {
    clearStripGutterVars();
    return;
  }
  if (isMobileViewport()) {
    clearStripGutterVars();
    return;
  }
  if (!isTaskbarModeEnabled()) {
    clearStripGutters();
    return;
  }
  injectStripGutterStyles();
  ensureStripGutterObservers();
  const { left, right } = computeStripGutters();
  const root = document.documentElement;
  root.classList.add(STRIP_GUTTER_CLASS);
  root.style.setProperty(STRIP_L_VAR, `${left}px`);
  root.style.setProperty(STRIP_R_VAR, `${right}px`);
  updateDockOffsets();
}
var STRIP_GUTTER_CLASS = "sidebar-ux-strip-gutters", STRIP_L_VAR = "--sidebar-ux-strip-l", STRIP_R_VAR = "--sidebar-ux-strip-r", STYLE_ID = "sidebar-ux-strip-gutter", _dockObserver = null, _mediaQuery = null, _onMediaChange = null;
var init_strip_gutter = __esm(() => {
  init_store();
  init_state();
  init_assignment();
  init_mobile_exclusion();
  init_styles();
  init_dock_offset();
});

// src/sidebar/tab-position.ts
function getPinnedTabList() {
  if (!_pinHost)
    return null;
  const kids = _pinHost.children;
  if (kids && kids.length) {
    let last = null;
    for (let i = 0;i < kids.length; i++) {
      const c = kids[i];
      if (isTabListElement(c))
        last = c;
    }
    if (last)
      return last;
  }
  return _pinHost.querySelector?.(".sidebar-ux-tab-list") ?? null;
}
function isTabListElement(el) {
  if (!el)
    return false;
  const cn = el.className;
  if (typeof cn === "string") {
    const tokens = cn.split(/\s+/).filter(Boolean);
    if (tokens.includes("sidebar-ux-tab-list") || tokens.includes(TAB_LIST_PINNED_CLASS)) {
      return true;
    }
  }
  const cls = el.classList;
  if (typeof cls?.contains === "function") {
    return cls.contains("sidebar-ux-tab-list") || cls.contains(TAB_LIST_PINNED_CLASS);
  }
  return false;
}
function getMainPinHost() {
  return _mainPinHost;
}
function ensureMainPinHost(side) {
  if (!isInstanceActive())
    return null;
  if (typeof document === "undefined" || !document.body)
    return null;
  if (!_mainPinHost) {
    _mainPinHost = document.createElement("div");
    document.body.appendChild(_mainPinHost);
  }
  sweepStrayPinHosts();
  applyPinHostChrome(_mainPinHost, side, PIN_OWNER_MAIN2);
  return _mainPinHost;
}
function destroyMainPinHost() {
  if (_mainPinHost) {
    while (_mainPinHost.firstChild) {
      _mainPinHost.removeChild(_mainPinHost.firstChild);
    }
    _mainPinHost.remove();
    _mainPinHost = null;
  }
  sweepStrayPinHosts();
}
function secondaryZonePresent() {
  if (!getSettings().secondSidebarEnabled)
    return false;
  if (!isSecondaryShellLive())
    return false;
  if (!hasSecondaryAssignedTabs())
    return false;
  return !!getSecondaryTabList();
}
function currentStripWidthPx() {
  const hostIsHorizontal = _mainPinHost?.getAttribute?.(STRIP_AXIS_ATTR) === STRIP_AXIS_HORIZONTAL;
  if (hostIsHorizontal) {
    const rect = _mainPinHost?.getBoundingClientRect?.();
    if (rect && Number.isFinite(rect.width) && rect.width > 0)
      return rect.width;
  }
  if (typeof document !== "undefined" && document.documentElement) {
    return document.documentElement.clientWidth || 0;
  }
  return 0;
}
function computeSplitPct(fraction, stripWidthPx = currentStripWidthPx()) {
  const f = Number.isFinite(fraction) ? fraction : 0.5;
  const px = Number.isFinite(stripWidthPx) && stripWidthPx > 0 ? stripWidthPx : 0;
  const minPct = px > 0 ? Math.max(10, SPLIT_MIN_SIDE_PX / px * 100) : 10;
  const maxPct = 100 - minPct;
  if (maxPct < minPct)
    return 50;
  const pct = Math.min(maxPct, Math.max(minPct, f * 100));
  return Math.round(pct * 100) / 100;
}
function syncHorizontalSplit() {
  if (_splitDragging)
    return;
  if (typeof document === "undefined" || !document.documentElement?.style)
    return;
  if (!isHorizontalStrip() || !secondaryZonePresent()) {
    clearSplitVar();
    return;
  }
  writeSplitVar(`${computeSplitPct(getSettings().horizontalSplit)}%`);
}
function setHorizontalSplitPct(pct) {
  if (!Number.isFinite(pct) || pct <= 0 || pct >= 100)
    return;
  writeSplitVar(`${Math.round(pct * 100) / 100}%`);
}
function clearHorizontalSplit() {
  const cancel = _splitDragCancel;
  _splitDragCancel = null;
  _splitDragging = false;
  cancel?.();
  clearSplitVar();
}
function writeSplitVar(value) {
  if (typeof document === "undefined" || !document.documentElement?.style)
    return;
  const root = document.documentElement;
  if (root.style.getPropertyValue(SPLIT_VAR) !== value) {
    root.style.setProperty(SPLIT_VAR, value);
  }
}
function clearSplitVar() {
  if (typeof document === "undefined" || !document.documentElement?.style)
    return;
  document.documentElement.style.removeProperty?.(SPLIT_VAR);
}
function applyPinHostChrome(host, side, owner) {
  const loc = getDrawerLocation();
  const horizontal = loc !== "sides";
  const edge = horizontal ? getStripEdge() : side;
  host.className = `${TAB_LIST_PIN_HOST_CLASS} sidebar-ux-side-${side}`;
  host.setAttribute("data-pin-owner", owner);
  host.setAttribute(STRIP_AXIS_ATTR, horizontal ? STRIP_AXIS_HORIZONTAL : STRIP_AXIS_VERTICAL);
  if (edge)
    host.setAttribute(STRIP_EDGE_ATTR, edge);
  const s = host.style;
  setIfDifferent(s, "position", "fixed");
  setIfDifferent(s, "zIndex", owner === PIN_OWNER_SECONDARY2 && horizontal ? PIN_Z_INDEX_SECONDARY : PIN_Z_INDEX);
  setIfDifferent(s, "pointerEvents", "none");
  if (horizontal) {
    setImportant(s, "height", "var(--sidebar-ux-strip-h, 56px)");
    if (edge === "top") {
      setIfDifferent(s, "top", SAFE_TOP);
      setIfDifferent(s, "bottom", "");
    } else {
      setIfDifferent(s, "bottom", SAFE_BOTTOM);
      setIfDifferent(s, "top", "");
    }
    if (owner === PIN_OWNER_MAIN2) {
      setImportant(s, "width", "100%");
    } else {
      setImportant(s, "width", `var(${SPLIT_VAR}, 50%)`);
    }
    if (side === "right") {
      setIfDifferent(s, "right", SAFE_RIGHT);
      setIfDifferent(s, "left", "");
    } else {
      setIfDifferent(s, "left", SAFE_LEFT);
      setIfDifferent(s, "right", "");
    }
  } else {
    setIfDifferent(s, "top", SAFE_TOP);
    setIfDifferent(s, "bottom", SAFE_BOTTOM);
    setIfDifferent(s, "height", "");
    setImportant(s, "width", `${TAB_LIST_WIDTH_PX}px`);
    if (side === "right") {
      setIfDifferent(s, "right", "0");
      setIfDifferent(s, "left", "");
    } else {
      setIfDifferent(s, "left", "0");
      setIfDifferent(s, "right", "");
    }
  }
}
function setIfDifferent(el, prop, val) {
  if (el[prop] !== val) {
    el[prop] = val;
  }
}
function setImportant(el, prop, val) {
  if (typeof el.setProperty !== "function") {
    if (el[prop] !== val)
      el[prop] = val;
    return;
  }
  if (el[prop] !== val || el.getPropertyPriority?.(prop) !== "important") {
    el.setProperty(prop, val, "important");
  }
}
function applyFlexAndBorder(drawer, tabList, wantFlex) {
  setIfDifferent(drawer.style, "flexDirection", wantFlex);
  const wantBorder = wantFlex === "row" ? "right" : "left";
  setIfDifferent(tabList.style, "borderTop", "none");
  setIfDifferent(tabList.style, "borderBottom", "none");
  if (wantBorder === "right") {
    setIfDifferent(tabList.style, "borderRight", "1px solid var(--lumiverse-primary-020)");
    setIfDifferent(tabList.style, "borderLeft", "none");
  } else {
    setIfDifferent(tabList.style, "borderLeft", "1px solid var(--lumiverse-primary-020)");
    setIfDifferent(tabList.style, "borderRight", "none");
  }
}
function applyPanelChatBorder(panel, drawerSide, enabled) {
  const chatSide = drawerSide === "left" ? "right" : "left";
  if (enabled) {
    if (chatSide === "right") {
      setIfDifferent(panel.style, "borderRight", CHAT_FACING_BORDER);
      setIfDifferent(panel.style, "borderLeft", "none");
    } else {
      setIfDifferent(panel.style, "borderLeft", CHAT_FACING_BORDER);
      setIfDifferent(panel.style, "borderRight", "none");
    }
  } else {
    setIfDifferent(panel.style, "borderRight", "none");
    setIfDifferent(panel.style, "borderLeft", "none");
  }
  setIfDifferent(panel.style, "borderTop", "none");
  setIfDifferent(panel.style, "borderBottom", "none");
}
function wantsChatFacingPanelBorder(outerEdgeEnabled) {
  return outerEdgeEnabled || !!getSettings().taskbarMode;
}
function applyTabListPosition(enabled, opts) {
  if (isMobileViewport())
    return;
  const side = getMainDrawerSide();
  const chatBorder = wantsChatFacingPanelBorder(enabled);
  const drawer = opts?.drawer ?? getSecondaryDrawer();
  const tabList = opts?.tabList ?? getSecondaryTabList();
  const panel = opts?.panel ?? getSecondaryPanel();
  if (drawer && tabList) {
    const pinned = typeof tabList.classList?.contains === "function" && tabList.classList.contains(TAB_LIST_PINNED_CLASS);
    const secondaryDrawerSide = side === "left" ? "right" : "left";
    if (!pinned) {
      const defaultFlex = secondaryDrawerSide === "left" ? "row-reverse" : "row";
      const toggledFlex = secondaryDrawerSide === "left" ? "row" : "row-reverse";
      const wantFlex = enabled ? toggledFlex : defaultFlex;
      applyFlexAndBorder(drawer, tabList, wantFlex);
    }
    if (panel)
      applyPanelChatBorder(panel, secondaryDrawerSide, chatBorder);
  }
  const mainDrawer = opts?.mainDrawer ?? getMainDrawer();
  const mainTabList = opts?.mainTabList ?? getMainSidebar();
  const mainPanel = opts?.mainPanel ?? getMainPanel();
  if (mainDrawer && mainTabList) {
    const mainPinned = typeof mainTabList.classList?.contains === "function" && mainTabList.classList.contains(TAB_LIST_PINNED_CLASS);
    if (!mainPinned) {
      const mainDefaultFlex = side === "left" ? "row-reverse" : "row";
      const mainToggledFlex = side === "left" ? "row" : "row-reverse";
      const mainWantFlex = enabled ? mainToggledFlex : mainDefaultFlex;
      applyFlexAndBorder(mainDrawer, mainTabList, mainWantFlex);
    }
    if (mainPanel)
      applyPanelChatBorder(mainPanel, side, chatBorder);
  }
}
function clearTabListPosition() {
  const clearProps = (el, props) => {
    if (!el?.style)
      return;
    for (const p of props)
      el.style[p] = "";
  };
  clearProps(getSecondaryDrawer(), ["flexDirection"]);
  clearProps(getSecondaryTabList(), ["borderTop", "borderBottom", "borderLeft", "borderRight"]);
  clearProps(getSecondaryPanel(), ["borderLeft", "borderRight"]);
  clearProps(getMainDrawer(), ["flexDirection"]);
  clearProps(getMainSidebar(), ["borderTop", "borderBottom", "borderLeft", "borderRight"]);
  clearProps(getMainPanel(), ["borderLeft", "borderRight"]);
}
function reconcileTabListPin() {
  if (!isInstanceActive())
    return;
  if (isMobileViewport() && !isHorizontalStrip()) {
    applyTabListPin(false, { force: true });
    Promise.resolve().then(() => (init_strip_gutter(), {})).then((m) => updateStripGutters());
    return;
  }
  const want = isTaskbarModeEnabled() && hasSecondaryAssignedTabs();
  applyTabListPin(want, { force: true });
  Promise.resolve().then(() => (init_strip_gutter(), {})).then((m) => updateStripGutters());
}
function applyTabListPin(enabled, opts) {
  if (isMobileViewport() && !isHorizontalStrip()) {
    if (enabled && !opts?.force)
      return;
    const el = getSecondaryTabList() ?? getPinnedTabList();
    if (el?.classList?.contains(TAB_LIST_PINNED_CLASS) || _pinHost || _pinSpacer) {
      unpinTabList(el);
    }
    return;
  }
  const wantPin = enabled && hasSecondaryAssignedTabs();
  if (!wantPin) {
    const el = getSecondaryTabList() ?? getPinnedTabList();
    const hasPinState = !!el?.classList?.contains(TAB_LIST_PINNED_CLASS) || !!_pinHost || !!_pinSpacer;
    if (!hasPinState) {
      if (opts?.force)
        destroyPinChrome();
      return;
    }
    unpinTabList(el);
    return;
  }
  const tabList = getSecondaryTabList();
  if (!tabList)
    return;
  const isPinned = tabList.classList.contains(TAB_LIST_PINNED_CLASS);
  if (isPinned && !opts?.force)
    return;
  pinTabList(tabList);
}
function secondarySide() {
  return getMainDrawerSide() === "left" ? "right" : "left";
}
function ensurePinHost(side) {
  if (typeof document === "undefined" || !document.body)
    return null;
  if (!_pinHost) {
    _pinHost = document.createElement("div");
    document.body.appendChild(_pinHost);
  }
  sweepStrayPinHosts();
  applyPinHostChrome(_pinHost, side, PIN_OWNER_SECONDARY2);
  syncHorizontalSplit();
  return _pinHost;
}
function sweepStrayPinHosts() {
  if (!isInstanceActive())
    return;
  if (typeof document === "undefined" || !document.querySelectorAll)
    return;
  const hosts = document.querySelectorAll(`.${TAB_LIST_PIN_HOST_CLASS}`);
  for (const host of Array.from(hosts)) {
    if (host !== _pinHost && host !== _mainPinHost) {
      host.remove();
    }
  }
}
function removeOrphanTabListsFromHost(keep) {
  if (!_pinHost)
    return;
  const kids = _pinHost.children ? Array.from(_pinHost.children) : Array.from(_pinHost.childNodes).filter((c) => c.nodeType === 1 || isTabListElement(c));
  for (const child of kids) {
    if (child === keep)
      continue;
    if (isTabListElement(child)) {
      _pinHost.removeChild(child);
    }
  }
}
function applyPinnedTabListChrome(tabList, side) {
  const loc = getDrawerLocation();
  const horizontal = loc !== "sides";
  const innerBorderSide = side === "right" ? "left" : "right";
  tabList.classList.add(TAB_LIST_PINNED_CLASS);
  setIfDifferent(tabList.style, "pointerEvents", "auto");
  if (horizontal) {
    setIfDifferent(tabList.style, "position", "absolute");
    setIfDifferent(tabList.style, "top", "");
    setIfDifferent(tabList.style, "bottom", "");
    setIfDifferent(tabList.style, "left", "");
    setIfDifferent(tabList.style, "right", "");
    setIfDifferent(tabList.style, "width", "");
    setIfDifferent(tabList.style, "height", "");
    setIfDifferent(tabList.style, "zIndex", "");
    setIfDifferent(tabList.style, "flexDirection", "");
    setIfDifferent(tabList.style, "overflow", "");
    setIfDifferent(tabList.style, "overflowX", "");
    setIfDifferent(tabList.style, "overflowY", "");
    setIfDifferent(tabList.style, "borderTop", "");
    setIfDifferent(tabList.style, "borderRight", "");
    setIfDifferent(tabList.style, "borderBottom", "");
    setIfDifferent(tabList.style, "borderLeft", "");
    return;
  }
  setIfDifferent(tabList.style, "position", "fixed");
  setIfDifferent(tabList.style, "top", SAFE_TOP);
  setIfDifferent(tabList.style, "bottom", SAFE_BOTTOM);
  setIfDifferent(tabList.style, "height", "");
  setIfDifferent(tabList.style, "zIndex", PIN_Z_INDEX);
  setIfDifferent(tabList.style, "width", `${TAB_LIST_WIDTH_PX}px`);
  if (side === "right") {
    setIfDifferent(tabList.style, "right", "0");
    setIfDifferent(tabList.style, "left", "");
  } else {
    setIfDifferent(tabList.style, "left", "0");
    setIfDifferent(tabList.style, "right", "");
  }
  setIfDifferent(tabList.style, "flexDirection", "column");
  setIfDifferent(tabList.style, "overflowY", "auto");
  setIfDifferent(tabList.style, "overflowX", "hidden");
  if (innerBorderSide === "right") {
    setIfDifferent(tabList.style, "borderRight", INNER_BORDER);
    setIfDifferent(tabList.style, "borderLeft", "none");
  } else {
    setIfDifferent(tabList.style, "borderLeft", INNER_BORDER);
    setIfDifferent(tabList.style, "borderRight", "none");
  }
  updateDockOffsets();
}
function clearPinnedTabListChrome(tabList) {
  tabList.classList.remove(TAB_LIST_PINNED_CLASS);
  setIfDifferent(tabList.style, "position", "");
  setIfDifferent(tabList.style, "top", "");
  setIfDifferent(tabList.style, "bottom", "");
  setIfDifferent(tabList.style, "left", "");
  setIfDifferent(tabList.style, "right", "");
  setIfDifferent(tabList.style, "height", "");
  setIfDifferent(tabList.style, "zIndex", "");
  setIfDifferent(tabList.style, "pointerEvents", "");
  setIfDifferent(tabList.style, "width", `${TAB_LIST_WIDTH_PX}px`);
  setIfDifferent(tabList.style, "flexDirection", "column");
  setIfDifferent(tabList.style, "overflowY", "auto");
  setIfDifferent(tabList.style, "overflowX", "hidden");
  setIfDifferent(tabList.style, "borderTop", "");
  setIfDifferent(tabList.style, "borderBottom", "");
  setIfDifferent(tabList.style, "borderLeft", "");
  setIfDifferent(tabList.style, "borderRight", "");
}
function isCoarsePointer() {
  try {
    return typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)")?.matches;
  } catch {
    return false;
  }
}
function shouldRevealSplitHandle(opts) {
  const { x, y, stripTop, stripBottom, dividerX } = opts;
  if (!Number.isFinite(stripTop) || !Number.isFinite(stripBottom))
    return false;
  if (!Number.isFinite(x) || !Number.isFinite(y))
    return false;
  if (y < stripTop || y > stripBottom)
    return false;
  if (dividerX === null || !Number.isFinite(dividerX))
    return false;
  return Math.abs(x - dividerX) <= SPLIT_REVEAL_RADIUS_PX;
}
function installSplitProximityTracker(handle) {
  if (typeof document === "undefined" || typeof window === "undefined")
    return;
  if (typeof document.addEventListener !== "function")
    return;
  if (typeof window.addEventListener !== "function")
    return;
  if (typeof handle.addEventListener !== "function")
    return;
  if (typeof handle.getBoundingClientRect !== "function")
    return;
  teardownSplitProximityTracker();
  let near = false;
  let frame = 0;
  let lastX = 0;
  let lastY = 0;
  const schedule = typeof requestAnimationFrame === "function" ? (cb) => requestAnimationFrame(cb) : (cb) => {
    cb();
    return 0;
  };
  const setNear = (on) => {
    if (near === on)
      return;
    near = on;
    if (on)
      handle.classList?.add?.(SPLIT_HANDLE_NEAR_CLASS);
    else
      handle.classList?.remove?.(SPLIT_HANDLE_NEAR_CLASS);
  };
  const stripBand = () => {
    const rect = handle.parentElement?.getBoundingClientRect?.();
    if (!rect)
      return null;
    return { top: rect.top, bottom: rect.bottom };
  };
  const apply = () => {
    frame = 0;
    if (!handle.isConnected) {
      teardownSplitProximityTracker();
      return;
    }
    if (_splitDragging) {
      setNear(true);
      return;
    }
    if (!isHorizontalStrip() || isMobileViewport() || isCoarsePointer()) {
      setNear(false);
      return;
    }
    const band = stripBand();
    const rect = handle.getBoundingClientRect();
    setNear(shouldRevealSplitHandle({
      x: lastX,
      y: lastY,
      stripTop: band ? band.top : NaN,
      stripBottom: band ? band.bottom : NaN,
      dividerX: rect ? rect.left + rect.width / 2 : null
    }));
  };
  const onMove = (e) => {
    lastX = e.clientX;
    lastY = e.clientY;
    if (!frame)
      frame = schedule(apply);
  };
  const onOut = (e) => {
    if (!near || _splitDragging)
      return;
    const band = stripBand();
    if (band && e.clientY >= band.top && e.clientY <= band.bottom)
      return;
    setNear(false);
  };
  const hide = () => {
    setNear(false);
  };
  document.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("pointerout", onOut, true);
  document.addEventListener("pointerleave", hide, true);
  document.addEventListener("mouseleave", hide, true);
  window.addEventListener("blur", hide);
  _splitProximityCleanup = () => {
    if (frame && typeof cancelAnimationFrame === "function")
      cancelAnimationFrame(frame);
    frame = 0;
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerout", onOut, true);
    document.removeEventListener("pointerleave", hide, true);
    document.removeEventListener("mouseleave", hide, true);
    window.removeEventListener("blur", hide);
  };
}
function teardownSplitProximityTracker() {
  const cleanup = _splitProximityCleanup;
  _splitProximityCleanup = null;
  cleanup?.();
}
function ensureSplitHandle(host) {
  if (typeof document === "undefined")
    return null;
  if (_splitHandle?.isConnected && _splitHandle.parentElement === host) {
    return _splitHandle;
  }
  _splitHandle?.remove();
  const handle = document.createElement("div");
  handle.className = SPLIT_HANDLE_CLASS;
  handle.setAttribute("data-canvas-hsplit", "");
  handle.setAttribute("role", "separator");
  handle.setAttribute("aria-orientation", "vertical");
  handle.setAttribute("aria-label", "Resize drawer split");
  if ("tabIndex" in handle)
    handle.tabIndex = 0;
  installSplitHandleInteraction(handle);
  host.appendChild(handle);
  _splitHandle = handle;
  return handle;
}
function removeSplitHandle() {
  teardownSplitProximityTracker();
  _splitDragCancel?.();
  _splitHandle?.remove();
  _splitHandle = null;
}
function installSplitHandleInteraction(handle) {
  if (typeof handle.addEventListener !== "function")
    return;
  handle.addEventListener("pointerdown", (e) => {
    if (!isHorizontalStrip())
      return;
    if (isMobileViewport() || isCoarsePointer())
      return;
    if (e.pointerType === "mouse" && e.button !== 0)
      return;
    e.preventDefault();
    e.stopPropagation();
    startSplitDrag(handle);
  });
  handle.addEventListener("dblclick", (e) => {
    if (!isHorizontalStrip())
      return;
    if (isMobileViewport() || isCoarsePointer())
      return;
    e.preventDefault();
    e.stopPropagation();
    setHorizontalSplitPct(computeSplitPct(0.5));
    setSettings({ horizontalSplit: 0.5 });
  });
  installSplitProximityTracker(handle);
}
function startSplitDrag(handle) {
  if (typeof document === "undefined" || _splitDragging)
    return;
  const root = document.documentElement;
  if (!root?.style)
    return;
  const side = secondarySide();
  const vw = currentStripWidthPx();
  if (!(vw > 0))
    return;
  const preDrag = root.style.getPropertyValue(SPLIT_VAR);
  _splitDragging = true;
  handle.classList?.add("sidebar-ux-hsplit-handle--active");
  if (document.body?.style) {
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }
  let overlay = null;
  if (document.body) {
    overlay = document.createElement("div");
    overlay.setAttribute("data-canvas-hsplit-overlay", "");
    overlay.style.cssText = "position:fixed;inset:0;z-index:13000;cursor:col-resize;background:transparent;pointer-events:auto;touch-action:none;";
    document.body.appendChild(overlay);
  }
  const finish = (persist) => {
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerup", onUp);
    document.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("blur", onCancel);
    overlay?.remove();
    handle.classList?.remove("sidebar-ux-hsplit-handle--active");
    if (document.body?.style) {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }
    _splitDragging = false;
    _splitDragCancel = null;
    _splitDragFinish = null;
    if (persist && handle.isConnected) {
      const pct = parseFloat(root.style.getPropertyValue(SPLIT_VAR));
      if (Number.isFinite(pct)) {
        setSettings({ horizontalSplit: pct / 100 });
        syncHorizontalSplit();
        return;
      }
    }
    if (preDrag)
      root.style.setProperty(SPLIT_VAR, preDrag);
    else
      root.style.removeProperty(SPLIT_VAR);
  };
  const onMove = (e) => {
    if (!handle.isConnected) {
      finish(false);
      return;
    }
    const rect = handle.parentElement?.getBoundingClientRect?.() ?? _mainPinHost?.getBoundingClientRect?.();
    const left = rect && Number.isFinite(rect.left) ? rect.left : 0;
    const right = rect && Number.isFinite(rect.right) ? rect.right : left + vw;
    const boundaryPx = side === "left" ? e.clientX - left : right - e.clientX;
    setHorizontalSplitPct(computeSplitPct(boundaryPx / vw, vw));
  };
  const onUp = () => finish(true);
  const onCancel = () => finish(false);
  _splitDragCancel = onCancel;
  _splitDragFinish = finish;
  document.addEventListener("pointermove", onMove);
  document.addEventListener("pointerup", onUp);
  document.addEventListener("pointercancel", onCancel);
  window.addEventListener("blur", onCancel);
}
function pinTabList(tabList) {
  const drawer = getSecondaryDrawer();
  const panel = getSecondaryPanel();
  const side = secondarySide();
  const parent = tabList.parentElement;
  if (parent && parent !== _pinHost) {
    _restoreParent = parent;
    _restoreNext = tabList.nextSibling;
    if (!_pinSpacer) {
      _pinSpacer = document.createElement("div");
      _pinSpacer.className = TAB_LIST_SPACER_CLASS;
      _pinSpacer.setAttribute("aria-hidden", "true");
      setIfDifferent(_pinSpacer.style, "flexShrink", "0");
    }
    if (_pinSpacer.parentElement !== parent) {
      parent.insertBefore(_pinSpacer, _restoreNext);
    }
    const host = ensurePinHost(side);
    if (host && tabList.parentElement !== host) {
      removeOrphanTabListsFromHost(tabList);
      host.appendChild(tabList);
    }
    removeOrphanTabListsFromHost(tabList);
  } else if (_pinHost) {
    applyPinHostChrome(_pinHost, side, PIN_OWNER_SECONDARY2);
    removeOrphanTabListsFromHost(tabList);
  }
  syncSpacerForLocation(_pinSpacer, getDrawerLocation());
  applyPinnedTabListChrome(tabList, side);
  if (_pinHost)
    ensureSplitHandle(_pinHost);
  if (drawer && !isHorizontalStrip()) {
    const flexDirection = side === "right" ? "row-reverse" : "row";
    setIfDifferent(drawer.style, "flexDirection", flexDirection);
  }
  if (panel) {
    applyPanelChatBorder(panel, side, true);
  }
}
function unpinTabList(tabList) {
  if (tabList) {
    clearPinnedTabListChrome(tabList);
    if (_restoreParent && tabList.parentElement === _pinHost) {
      if (_pinSpacer?.parentElement === _restoreParent) {
        _restoreParent.insertBefore(tabList, _pinSpacer);
      } else if (_restoreNext && _restoreNext.parentNode === _restoreParent) {
        _restoreParent.insertBefore(tabList, _restoreNext);
      } else {
        const panel = getSecondaryPanel();
        if (panel && panel.parentElement === _restoreParent) {
          _restoreParent.insertBefore(tabList, panel);
        } else {
          _restoreParent.appendChild(tabList);
        }
      }
    }
  }
  destroyPinChrome();
  applyTabListPosition(getSettings().moveControlsToOuterEdge);
}
function destroyPinChrome() {
  removeSplitHandle();
  if (_pinSpacer) {
    _pinSpacer.remove();
    _pinSpacer = null;
  }
  _restoreParent = null;
  _restoreNext = null;
  if (_pinHost) {
    if (_pinHost.childNodes.length > 0) {
      const drawer = getSecondaryDrawer();
      const panel = getSecondaryPanel();
      while (_pinHost.firstChild) {
        const child = _pinHost.removeChild(_pinHost.firstChild);
        if (drawer && panel) {
          drawer.insertBefore(child, panel);
        } else if (drawer) {
          drawer.appendChild(child);
        }
      }
    }
    _pinHost.remove();
    _pinHost = null;
  }
  clearSplitVar();
  sweepStrayPinHosts();
}
var TAB_LIST_PINNED_CLASS = "sidebar-ux-tab-list--pinned", TAB_LIST_PIN_HOST_CLASS = "sidebar-ux-tab-list-pin-host", PIN_OWNER_SECONDARY2 = "secondary", PIN_OWNER_MAIN2 = "main", TAB_LIST_SPACER_CLASS = "sidebar-ux-tab-list-spacer", STRIP_AXIS_ATTR = "data-strip-axis", STRIP_EDGE_ATTR = "data-strip-edge", STRIP_AXIS_HORIZONTAL = "horizontal", STRIP_AXIS_VERTICAL = "vertical", PIN_Z_INDEX = "10000", PIN_Z_INDEX_SECONDARY = "10001", SAFE_TOP = "env(safe-area-inset-top, 0px)", SAFE_BOTTOM = "env(safe-area-inset-bottom, 0px)", SAFE_LEFT = "env(safe-area-inset-left, 0px)", SAFE_RIGHT = "env(safe-area-inset-right, 0px)", INNER_BORDER = "1px solid var(--lumiverse-primary-020)", CHAT_FACING_BORDER = "1px solid var(--lumiverse-primary-020)", SPLIT_VAR = "--sidebar-ux-hsplit", SPLIT_HANDLE_CLASS = "sidebar-ux-hsplit-handle", SPLIT_HANDLE_NEAR_CLASS = "sidebar-ux-hsplit-handle--near", SPLIT_REVEAL_RADIUS_PX = 100, SPLIT_MIN_SIDE_PX = 64, _pinHost = null, _pinSpacer = null, _restoreParent = null, _restoreNext = null, _splitHandle = null, _splitDragging = false, _splitDragCancel = null, _splitDragFinish = null, _splitProximityCleanup = null, _mainPinHost = null;
var init_tab_position = __esm(() => {
  init_store();
  init_state();
  init_assignment();
  init_mobile_exclusion();
  init_secondary();
  init_styles();
  init_dock_offset();
  init_drawer_shell();
});

// src/dom/host-settings.ts
function scanForHostSettings(fiber, depth, maxDepth, visited) {
  if (!fiber || depth > maxDepth || visited.has(fiber))
    return;
  visited.add(fiber);
  let hook = fiber.memoizedState;
  let hookIdx = 0;
  while (hook && hookIdx < 40) {
    const state = hook.memoizedState;
    if (state && typeof state === "object" && !Array.isArray(state)) {
      const keys = Object.keys(state);
      const hasDrawerSettings = keys.includes("drawerSettings");
      const hasSetSetting = keys.includes("setSetting") && typeof state.setSetting === "function";
      if (hasDrawerSettings) {
        _cachedDrawerSettings = state.drawerSettings;
      }
      if (hasSetSetting) {
        _cachedSetSetting = state.setSetting;
      }
      if (hasDrawerSettings && hasSetSetting) {
        _cacheTimestamp = Date.now();
        return;
      }
    }
    hook = hook.next;
    hookIdx++;
  }
  scanForHostSettings(fiber.child, depth + 1, maxDepth, visited);
  scanForHostSettings(fiber.sibling, depth, maxDepth, visited);
}
function walkElementForHostSettings(el, visited) {
  if (!el)
    return;
  const rootFiber = getFiberFromElement(el);
  if (!rootFiber)
    return;
  let fiber = rootFiber;
  const ancestors = [];
  while (fiber) {
    ancestors.push(fiber);
    fiber = fiber.return;
  }
  for (let i = ancestors.length - 1;i >= Math.max(0, ancestors.length - 8); i--) {
    scanForHostSettings(ancestors[i], 0, 40, visited);
    if (_cachedSetSetting && _cachedDrawerSettings)
      return;
  }
}
function findHostSettings(force = false) {
  const now = Date.now();
  if (!force && _cachedSetSetting && _cachedDrawerSettings && now - _cacheTimestamp < CACHE_TTL_MS) {
    return;
  }
  if (_testSetSetting) {
    if (_cachedDrawerSettings)
      return;
    _cachedDrawerSettings = { tabOrder: [], hiddenTabIds: [], side: "right" };
    return;
  }
  if (typeof document === "undefined")
    return;
  const visited = new Set;
  walkElementForHostSettings(getMainSidebar(), visited);
  if (!(_cachedSetSetting && _cachedDrawerSettings)) {
    walkElementForHostSettings(getMainPanel(), visited);
  }
  if (!(_cachedSetSetting && _cachedDrawerSettings)) {
    walkElementForHostSettings(getMainWrapper(), visited);
  }
  if (!(_cachedSetSetting && _cachedDrawerSettings)) {
    const getById = typeof document.getElementById === "function" ? (id) => document.getElementById(id) : () => null;
    const appRoot = getById("root") || getById("app") || document.body || null;
    walkElementForHostSettings(appRoot, visited);
  }
  if (_cachedSetSetting || _cachedDrawerSettings) {
    _cacheTimestamp = Date.now();
  }
}
function getHostDrawerSettings() {
  findHostSettings();
  return _cachedDrawerSettings;
}
function refreshHostDrawerSettings() {
  findHostSettings(true);
  return _cachedDrawerSettings;
}
function patchHostDrawerSettings(partial) {
  findHostSettings();
  if (_testSetSetting) {
    const current = getHostDrawerSettings() ?? {};
    const merged = { ...current, ...partial };
    _testSetSetting("drawerSettings", merged);
    _cachedDrawerSettings = merged;
    _cacheTimestamp = Date.now();
    findStoreData(true);
    return true;
  }
  if (!_cachedSetSetting) {
    findStoreData(true);
    const snap = getStoreSnapshot();
    if (snap && typeof snap.setSetting === "function") {
      _cachedSetSetting = snap.setSetting.bind(snap);
      if (snap.drawerSettings && typeof snap.drawerSettings === "object") {
        _cachedDrawerSettings = snap.drawerSettings;
      }
      _cacheTimestamp = Date.now();
      dlog("patchHostDrawerSettings: setSetting recovered from store snapshot");
    }
  }
  const current = _cachedDrawerSettings ?? {};
  const merged = { ...current, ...partial };
  _cachedDrawerSettings = merged;
  _cacheTimestamp = Date.now();
  if (!_cachedSetSetting) {
    if ("side" in partial) {
      delete merged.side;
      _cachedDrawerSettings = merged;
    }
    dlog("patchHostDrawerSettings: setSetting not available (NO-GO)");
    return false;
  }
  _cachedSetSetting("drawerSettings", merged);
  findStoreData(true);
  return true;
}
async function writeHostDrawerSettingsViaApi(patch, signal) {
  const controller = new AbortController;
  const abortFromCaller = () => controller.abort();
  if (signal?.aborted)
    controller.abort();
  else
    signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const doFetch = _settingsApiFetch ?? ((url, init) => fetch(url, init));
    const initBase = { signal: controller.signal };
    let current = {};
    const getRes = await doFetch("/api/v1/settings/drawerSettings", {
      ...initBase,
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json" }
    });
    if (getRes.status !== 404) {
      if (!getRes.ok) {
        dlog("writeHostDrawerSettingsViaApi: read rejected", { status: getRes.status });
        return false;
      }
      try {
        const row = await getRes.json();
        if (!row || typeof row.value !== "object" || row.value === null)
          return false;
        current = row.value;
      } catch {
        dlog("writeHostDrawerSettingsViaApi: unreadable settings row");
        return false;
      }
    }
    const merged = { ...current, ...patch };
    const res = await doFetch("/api/v1/settings/drawerSettings", {
      ...initBase,
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: merged })
    });
    if (res.ok) {
      dlog("writeHostDrawerSettingsViaApi: ok", { patch });
      return true;
    }
    dlog("writeHostDrawerSettingsViaApi: rejected", { status: res.status });
    return false;
  } catch (err) {
    dlog("writeHostDrawerSettingsViaApi: failed", String(err));
    return false;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abortFromCaller);
  }
}
function isHostDrawerSettingsWritable() {
  if (_testSetSetting)
    return true;
  findHostSettings();
  return _cachedSetSetting !== null;
}
var _cachedDrawerSettings = null, _cachedSetSetting = null, _cacheTimestamp = 0, CACHE_TTL_MS = 3000, _testSetSetting = null, _settingsApiFetch = null;
var init_host_settings = __esm(() => {
  init_fiber();
  init_log();
  init_store();
});

// node_modules/preact/dist/preact.module.js
function m(n, l) {
  for (var u in l)
    n[u] = l[u];
  return n;
}
function b(n) {
  n && n.parentNode && n.parentNode.removeChild(n);
}
function k(l, u, t) {
  var i, r, o, e = {};
  for (o in u)
    o == "key" ? i = u[o] : o == "ref" ? r = u[o] : e[o] = u[o];
  if (arguments.length > 2 && (e.children = arguments.length > 3 ? n.call(arguments, 2) : t), typeof l == "function" && l.defaultProps != null)
    for (o in l.defaultProps)
      e[o] === undefined && (e[o] = l.defaultProps[o]);
  return x(l, e, i, r, null);
}
function x(n, t, i, r, o) {
  var e = { type: n, props: t, key: i, ref: r, __k: null, __: null, __b: 0, __e: null, __c: null, constructor: undefined, __v: o == null ? ++u : o, __i: -1, __u: 0 };
  return o == null && l.vnode != null && l.vnode(e), e;
}
function S(n) {
  return n.children;
}
function C(n, l) {
  this.props = n, this.context = l;
}
function $(n, l) {
  if (l == null)
    return n.__ ? $(n.__, n.__i + 1) : null;
  for (var u;l < n.__k.length; l++)
    if ((u = n.__k[l]) != null && u.__e != null)
      return u.__e;
  return typeof n.type == "function" ? $(n) : null;
}
function I(n) {
  if (n.__P && n.__d) {
    var u = n.__v, t = u.__e, i = [], r = [], o = m({}, u);
    o.__v = u.__v + 1, l.vnode && l.vnode(o), q(n.__P, o, u, n.__n, n.__P.namespaceURI, 32 & u.__u ? [t] : null, i, t == null ? $(u) : t, !!(32 & u.__u), r), o.__v = u.__v, o.__.__k[o.__i] = o, D(i, o, r), u.__e = u.__ = null, o.__e != t && P(o);
  }
}
function P(n) {
  if ((n = n.__) != null && n.__c != null)
    return n.__e = n.__c.base = null, n.__k.some(function(l) {
      if (l != null && l.__e != null)
        return n.__e = n.__c.base = l.__e;
    }), P(n);
}
function A(n) {
  (!n.__d && (n.__d = true) && i.push(n) && !H.__r++ || r != l.debounceRendering) && ((r = l.debounceRendering) || o)(H);
}
function H() {
  try {
    for (var n, l = 1;i.length; )
      i.length > l && i.sort(e), n = i.shift(), l = i.length, I(n);
  } finally {
    i.length = H.__r = 0;
  }
}
function L(n, l, u, t, i, r, o, e, f, c, a) {
  var s, h, p, v, y, _, g, m = t && t.__k || w, b = l.length;
  for (f = T(u, l, m, f, b), s = 0;s < b; s++)
    (p = u.__k[s]) != null && (h = p.__i != -1 && m[p.__i] || d, p.__i = s, _ = q(n, p, h, i, r, o, e, f, c, a), v = p.__e, p.ref && h.ref != p.ref && (h.ref && J(h.ref, null, p), a.push(p.ref, p.__c || v, p)), y == null && v != null && (y = v), (g = !!(4 & p.__u)) || h.__k === p.__k ? (f = j(p, f, n, g), g && h.__e && (h.__e = null)) : typeof p.type == "function" && _ !== undefined ? f = _ : v && (f = v.nextSibling), p.__u &= -7);
  return u.__e = y, f;
}
function T(n, l, u, t, i) {
  var r, o, e, f, c, a = u.length, s = a, h = 0;
  for (n.__k = new Array(i), r = 0;r < i; r++)
    (o = l[r]) != null && typeof o != "boolean" && typeof o != "function" ? (typeof o == "string" || typeof o == "number" || typeof o == "bigint" || o.constructor == String ? o = n.__k[r] = x(null, o, null, null, null) : g(o) ? o = n.__k[r] = x(S, { children: o }, null, null, null) : o.constructor === undefined && o.__b > 0 ? o = n.__k[r] = x(o.type, o.props, o.key, o.ref ? o.ref : null, o.__v) : n.__k[r] = o, f = r + h, o.__ = n, o.__b = n.__b + 1, e = null, (c = o.__i = O(o, u, f, s)) != -1 && (s--, (e = u[c]) && (e.__u |= 2)), e == null || e.__v == null ? (c == -1 && (i > a ? h-- : i < a && h++), typeof o.type != "function" && (o.__u |= 4)) : c != f && (c == f - 1 ? h-- : c == f + 1 ? h++ : (c > f ? h-- : h++, o.__u |= 4))) : n.__k[r] = null;
  if (s)
    for (r = 0;r < a; r++)
      (e = u[r]) != null && (2 & e.__u) == 0 && (e.__e == t && (t = $(e)), K(e, e));
  return t;
}
function j(n, l, u, t) {
  var i, r;
  if (typeof n.type == "function") {
    for (i = n.__k, r = 0;i && r < i.length; r++)
      i[r] && (i[r].__ = n, l = j(i[r], l, u, t));
    return l;
  }
  n.__e != l && (t && (l && n.type && !l.parentNode && (l = $(n)), u.insertBefore(n.__e, l || null)), l = n.__e);
  do {
    l = l && l.nextSibling;
  } while (l != null && l.nodeType == 8);
  return l;
}
function O(n, l, u, t) {
  var i, r, o, { key: e, type: f } = n, c = l[u], a = c != null && (2 & c.__u) == 0;
  if (c === null && e == null || a && e == c.key && f == c.type)
    return u;
  if (t > (a ? 1 : 0)) {
    for (i = u - 1, r = u + 1;i >= 0 || r < l.length; )
      if ((c = l[o = i >= 0 ? i-- : r++]) != null && (2 & c.__u) == 0 && e == c.key && f == c.type)
        return o;
  }
  return -1;
}
function z(n, l, u) {
  l[0] == "-" ? n.setProperty(l, u == null ? "" : u) : n[l] = u == null ? "" : typeof u != "number" || _.test(l) ? u : u + "px";
}
function N(n, l, u, t, i) {
  var r, o;
  n:
    if (l == "style")
      if (typeof u == "string")
        n.style.cssText = u;
      else {
        if (typeof t == "string" && (n.style.cssText = t = ""), t)
          for (l in t)
            u && l in u || z(n.style, l, "");
        if (u)
          for (l in u)
            t && u[l] == t[l] || z(n.style, l, u[l]);
      }
    else if (l[0] == "o" && l[1] == "n")
      r = l != (l = l.replace(s, "$1")), o = l.toLowerCase(), l = o in n || l == "onFocusOut" || l == "onFocusIn" ? o.slice(2) : l.slice(2), n.l || (n.l = {}), n.l[l + r] = u, u ? t ? u[a] = t[a] : (u[a] = h, n.addEventListener(l, r ? v : p, r)) : n.removeEventListener(l, r ? v : p, r);
    else {
      if (i == "http://www.w3.org/2000/svg")
        l = l.replace(/xlink(H|:h)/, "h").replace(/sName$/, "s");
      else if (l != "width" && l != "height" && l != "href" && l != "list" && l != "form" && l != "tabIndex" && l != "download" && l != "rowSpan" && l != "colSpan" && l != "role" && l != "popover" && l in n)
        try {
          n[l] = u == null ? "" : u;
          break n;
        } catch (n) {}
      typeof u == "function" || (u == null || u === false && l[4] != "-" ? n.removeAttribute(l) : n.setAttribute(l, l == "popover" && u == 1 ? "" : u));
    }
}
function V(n) {
  return function(u) {
    if (this.l) {
      var t = this.l[u.type + n];
      if (u[c] == null)
        u[c] = h++;
      else if (u[c] < t[a])
        return;
      return t(l.event ? l.event(u) : u);
    }
  };
}
function q(n, u, t, i, r, o, e, f, c, a) {
  var s, h, p, v, y, d, _, k, x, M, $, I, P, A, H, T = u.type;
  if (u.constructor !== undefined)
    return null;
  128 & t.__u && (c = !!(32 & t.__u), o = [f = u.__e = t.__e]), (s = l.__b) && s(u);
  n:
    if (typeof T == "function")
      try {
        if (k = u.props, x = T.prototype && T.prototype.render, M = (s = T.contextType) && i[s.__c], $ = s ? M ? M.props.value : s.__ : i, t.__c ? _ = (h = u.__c = t.__c).__ = h.__E : (x ? u.__c = h = new T(k, $) : (u.__c = h = new C(k, $), h.constructor = T, h.render = Q), M && M.sub(h), h.state || (h.state = {}), h.__n = i, p = h.__d = true, h.__h = [], h._sb = []), x && h.__s == null && (h.__s = h.state), x && T.getDerivedStateFromProps != null && (h.__s == h.state && (h.__s = m({}, h.__s)), m(h.__s, T.getDerivedStateFromProps(k, h.__s))), v = h.props, y = h.state, h.__v = u, p)
          x && T.getDerivedStateFromProps == null && h.componentWillMount != null && h.componentWillMount(), x && h.componentDidMount != null && h.__h.push(h.componentDidMount);
        else {
          if (x && T.getDerivedStateFromProps == null && k !== v && h.componentWillReceiveProps != null && h.componentWillReceiveProps(k, $), u.__v == t.__v || !h.__e && h.shouldComponentUpdate != null && h.shouldComponentUpdate(k, h.__s, $) === false) {
            u.__v != t.__v && (h.props = k, h.state = h.__s, h.__d = false), u.__e = t.__e, u.__k = t.__k, u.__k.some(function(n) {
              n && (n.__ = u);
            }), w.push.apply(h.__h, h._sb), h._sb = [], h.__h.length && e.push(h);
            break n;
          }
          h.componentWillUpdate != null && h.componentWillUpdate(k, h.__s, $), x && h.componentDidUpdate != null && h.__h.push(function() {
            h.componentDidUpdate(v, y, d);
          });
        }
        if (h.context = $, h.props = k, h.__P = n, h.__e = false, I = l.__r, P = 0, x)
          h.state = h.__s, h.__d = false, I && I(u), s = h.render(h.props, h.state, h.context), w.push.apply(h.__h, h._sb), h._sb = [];
        else
          do {
            h.__d = false, I && I(u), s = h.render(h.props, h.state, h.context), h.state = h.__s;
          } while (h.__d && ++P < 25);
        h.state = h.__s, h.getChildContext != null && (i = m(m({}, i), h.getChildContext())), x && !p && h.getSnapshotBeforeUpdate != null && (d = h.getSnapshotBeforeUpdate(v, y)), A = s != null && s.type === S && s.key == null ? E(s.props.children) : s, f = L(n, g(A) ? A : [A], u, t, i, r, o, e, f, c, a), h.base = u.__e, u.__u &= -161, h.__h.length && e.push(h), _ && (h.__E = h.__ = null);
      } catch (n) {
        if (u.__v = null, c || o != null)
          if (n.then) {
            for (u.__u |= c ? 160 : 128;f && f.nodeType == 8 && f.nextSibling; )
              f = f.nextSibling;
            o[o.indexOf(f)] = null, u.__e = f;
          } else {
            for (H = o.length;H--; )
              b(o[H]);
            B(u);
          }
        else
          u.__e = t.__e, u.__k = t.__k, n.then || B(u);
        l.__e(n, u, t);
      }
    else
      o == null && u.__v == t.__v ? (u.__k = t.__k, u.__e = t.__e) : f = u.__e = G(t.__e, u, t, i, r, o, e, c, a);
  return (s = l.diffed) && s(u), 128 & u.__u ? undefined : f;
}
function B(n) {
  n && (n.__c && (n.__c.__e = true), n.__k && n.__k.some(B));
}
function D(n, u, t) {
  for (var i = 0;i < t.length; i++)
    J(t[i], t[++i], t[++i]);
  l.__c && l.__c(u, n), n.some(function(u) {
    try {
      n = u.__h, u.__h = [], n.some(function(n) {
        n.call(u);
      });
    } catch (n) {
      l.__e(n, u.__v);
    }
  });
}
function E(n) {
  return typeof n != "object" || n == null || n.__b > 0 ? n : g(n) ? n.map(E) : n.constructor !== undefined ? null : m({}, n);
}
function G(u, t, i, r, o, e, f, c, a) {
  var s, h, p, v, y, w, _, m = i.props || d, { props: k, type: x } = t;
  if (x == "svg" ? o = "http://www.w3.org/2000/svg" : x == "math" ? o = "http://www.w3.org/1998/Math/MathML" : o || (o = "http://www.w3.org/1999/xhtml"), e != null) {
    for (s = 0;s < e.length; s++)
      if ((y = e[s]) && "setAttribute" in y == !!x && (x ? y.localName == x : y.nodeType == 3)) {
        u = y, e[s] = null;
        break;
      }
  }
  if (u == null) {
    if (x == null)
      return document.createTextNode(k);
    u = document.createElementNS(o, x, k.is && k), c && (l.__m && l.__m(t, e), c = false), e = null;
  }
  if (x == null)
    m === k || c && u.data == k || (u.data = k);
  else {
    if (e = x == "textarea" && k.defaultValue != null ? null : e && n.call(u.childNodes), !c && e != null)
      for (m = {}, s = 0;s < u.attributes.length; s++)
        m[(y = u.attributes[s]).name] = y.value;
    for (s in m)
      y = m[s], s == "dangerouslySetInnerHTML" ? p = y : s == "children" || (s in k) || s == "value" && ("defaultValue" in k) || s == "checked" && ("defaultChecked" in k) || N(u, s, null, y, o);
    for (s in k)
      y = k[s], s == "children" ? v = y : s == "dangerouslySetInnerHTML" ? h = y : s == "value" ? w = y : s == "checked" ? _ = y : c && typeof y != "function" || m[s] === y || N(u, s, y, m[s], o);
    if (h)
      c || p && (h.__html == p.__html || h.__html == u.innerHTML) || (u.innerHTML = h.__html), t.__k = [];
    else if (p && (u.innerHTML = ""), L(t.type == "template" ? u.content : u, g(v) ? v : [v], t, i, r, x == "foreignObject" ? "http://www.w3.org/1999/xhtml" : o, e, f, e ? e[0] : i.__k && $(i, 0), c, a), e != null)
      for (s = e.length;s--; )
        b(e[s]);
    c && x != "textarea" || (s = "value", x == "progress" && w == null ? u.removeAttribute("value") : w != null && (w !== u[s] || x == "progress" && !w || x == "option" && w != m[s]) && N(u, s, w, m[s], o), s = "checked", _ != null && _ != u[s] && N(u, s, _, m[s], o));
  }
  return u;
}
function J(n, u, t) {
  try {
    if (typeof n == "function") {
      var i = typeof n.__u == "function";
      i && n.__u(), i && u == null || (n.__u = n(u));
    } else
      n.current = u;
  } catch (n) {
    l.__e(n, t);
  }
}
function K(n, u, t) {
  var i, r;
  if (l.unmount && l.unmount(n), (i = n.ref) && (i.current && i.current != n.__e || J(i, null, u)), (i = n.__c) != null) {
    if (i.componentWillUnmount)
      try {
        i.componentWillUnmount();
      } catch (n) {
        l.__e(n, u);
      }
    i.base = i.__P = null;
  }
  if (i = n.__k)
    for (r = 0;r < i.length; r++)
      i[r] && K(i[r], u, t || typeof n.type != "function");
  t || b(n.__e), n.__c = n.__ = n.__e = undefined;
}
function Q(n, l, u) {
  return this.constructor(n, u);
}
function R(u, t, i) {
  var r, o, e, f;
  t == document && (t = document.documentElement), l.__ && l.__(u, t), o = (r = typeof i == "function") ? null : i && i.__k || t.__k, e = [], f = [], q(t, u = (!r && i || t).__k = k(S, null, [u]), o || d, d, t.namespaceURI, !r && i ? [i] : o ? null : t.firstChild ? n.call(t.childNodes) : null, e, !r && i ? i : o ? o.__e : t.firstChild, r, f), D(e, u, f);
}
var n, l, u, t, i, r, o, e, f, c, a, s, h, p, v, y, d, w, _, g;
var init_preact_module = __esm(() => {
  d = {};
  w = [];
  _ = /acit|ex(?:s|g|n|p|$)|rph|grid|ows|mnc|ntw|ine[ch]|zoo|^ord|itera/i;
  g = Array.isArray;
  n = w.slice, l = { __e: function(n, l, u, t) {
    for (var i, r, o;l = l.__; )
      if ((i = l.__c) && !i.__)
        try {
          if ((r = i.constructor) && r.getDerivedStateFromError != null && (i.setState(r.getDerivedStateFromError(n)), o = i.__d), i.componentDidCatch != null && (i.componentDidCatch(n, t || {}), o = i.__d), o)
            return i.__E = i;
        } catch (l) {
          n = l;
        }
    throw n;
  } }, u = 0, t = function(n) {
    return n != null && n.constructor === undefined;
  }, C.prototype.setState = function(n, l) {
    var u;
    u = this.__s != null && this.__s != this.state ? this.__s : this.__s = m({}, this.state), typeof n == "function" && (n = n(m({}, u), this.props)), n && m(u, n), n != null && this.__v && (l && this._sb.push(l), A(this));
  }, C.prototype.forceUpdate = function(n) {
    this.__v && (this.__e = true, n && this.__h.push(n), A(this));
  }, C.prototype.render = S, i = [], o = typeof Promise == "function" ? Promise.prototype.then.bind(Promise.resolve()) : setTimeout, e = function(n, l) {
    return n.__v.__b - l.__v.__b;
  }, H.__r = 0, f = Math.random().toString(8), c = "__d" + f, a = "__a" + f, s = /(PointerCapture)$|Capture$/i, h = 0, p = V(false), v = V(true), y = 0;
});

// node_modules/preact/hooks/dist/hooks.module.js
function p2(n, t) {
  c2.__h && c2.__h(r2, n, o2 || t), o2 = 0;
  var u = r2.__H || (r2.__H = { __: [], __h: [] });
  return n >= u.__.length && u.__.push({}), u.__[n];
}
function d2(n) {
  return o2 = 1, h2(D2, n);
}
function h2(n, u, i) {
  var o = p2(t2++, 2);
  if (o.t = n, !o.__c && (o.__ = [i ? i(u) : D2(undefined, u), function(n) {
    var t = o.__N ? o.__N[0] : o.__[0], r = o.t(t, n);
    t !== r && (o.__N = [r, o.__[1]], o.__c.setState({}));
  }], o.__c = r2, !r2.__f)) {
    var f = function(n, t, r) {
      if (!o.__c.__H)
        return true;
      var u = o.__c.__H.__.filter(function(n) {
        return n.__c;
      });
      if (u.every(function(n) {
        return !n.__N;
      }))
        return !c || c.call(this, n, t, r);
      var i = o.__c.props !== n;
      return u.some(function(n) {
        if (n.__N) {
          var t = n.__[0];
          n.__ = n.__N, n.__N = undefined, t !== n.__[0] && (i = true);
        }
      }), c && c.call(this, n, t, r) || i;
    };
    r2.__f = true;
    var c = r2.shouldComponentUpdate, e = r2.componentWillUpdate;
    r2.componentWillUpdate = function(n, t, r) {
      if (this.__e) {
        var u = c;
        c = undefined, f(n, t, r), c = u;
      }
      e && e.call(this, n, t, r);
    }, r2.shouldComponentUpdate = f;
  }
  return o.__N || o.__;
}
function y2(n, u) {
  var i = p2(t2++, 3);
  !c2.__s && C2(i.__H, u) && (i.__ = n, i.u = u, r2.__H.__h.push(i));
}
function A2(n) {
  return o2 = 5, T2(function() {
    return { current: n };
  }, []);
}
function T2(n, r) {
  var u = p2(t2++, 7);
  return C2(u.__H, r) && (u.__ = n(), u.__H = r, u.__h = n), u.__;
}
function q2(n, t) {
  return o2 = 8, T2(function() {
    return n;
  }, t);
}
function j2() {
  for (var n;n = f2.shift(); ) {
    var t = n.__H;
    if (n.__P && t)
      try {
        t.__h.some(z2), t.__h.some(B2), t.__h = [];
      } catch (r) {
        t.__h = [], c2.__e(r, n.__v);
      }
  }
}
function w2(n) {
  var t, r = function() {
    clearTimeout(u), k2 && cancelAnimationFrame(t), setTimeout(n);
  }, u = setTimeout(r, 35);
  k2 && (t = requestAnimationFrame(r));
}
function z2(n) {
  var t = r2, u = n.__c;
  typeof u == "function" && (n.__c = undefined, u()), r2 = t;
}
function B2(n) {
  var t = r2;
  n.__c = n.__(), r2 = t;
}
function C2(n, t) {
  return !n || n.length !== t.length || t.some(function(t, r) {
    return t !== n[r];
  });
}
function D2(n, t) {
  return typeof t == "function" ? t(n) : t;
}
var t2, r2, u2, i2, o2 = 0, f2, c2, e2, a2, v2, l2, m2, s2, k2;
var init_hooks_module = __esm(() => {
  init_preact_module();
  f2 = [];
  c2 = l;
  e2 = c2.__b;
  a2 = c2.__r;
  v2 = c2.diffed;
  l2 = c2.__c;
  m2 = c2.unmount;
  s2 = c2.__;
  c2.__b = function(n) {
    r2 = null, e2 && e2(n);
  }, c2.__ = function(n, t) {
    n && t.__k && t.__k.__m && (n.__m = t.__k.__m), s2 && s2(n, t);
  }, c2.__r = function(n) {
    a2 && a2(n), t2 = 0;
    var i = (r2 = n.__c).__H;
    i && (u2 === r2 ? (i.__h = [], r2.__h = [], i.__.some(function(n) {
      n.__N && (n.__ = n.__N), n.u = n.__N = undefined;
    })) : (i.__h.some(z2), i.__h.some(B2), i.__h = [], t2 = 0)), u2 = r2;
  }, c2.diffed = function(n) {
    v2 && v2(n);
    var t = n.__c;
    t && t.__H && (t.__H.__h.length && (f2.push(t) !== 1 && i2 === c2.requestAnimationFrame || ((i2 = c2.requestAnimationFrame) || w2)(j2)), t.__H.__.some(function(n) {
      n.u && (n.__H = n.u), n.u = undefined;
    })), u2 = r2 = null;
  }, c2.__c = function(n, t) {
    t.some(function(n) {
      try {
        n.__h.some(z2), n.__h = n.__h.filter(function(n) {
          return !n.__ || B2(n);
        });
      } catch (r) {
        t.some(function(n) {
          n.__h && (n.__h = []);
        }), t = [], c2.__e(r, n.__v);
      }
    }), l2 && l2(n, t);
  }, c2.unmount = function(n) {
    m2 && m2(n);
    var t, r = n.__c;
    r && r.__H && (r.__H.__.some(function(n) {
      try {
        z2(n);
      } catch (n) {
        t = n;
      }
    }), r.__H = undefined, t && c2.__e(t, r.__v));
  };
  k2 = typeof requestAnimationFrame == "function";
});

// src/tabs/core-tabs.ts
function isCoreTabId(id) {
  return CORE_HIDE_LOCKED.has(id);
}
var CORE_HIDE_LOCKED;
var init_core_tabs = __esm(() => {
  CORE_HIDE_LOCKED = new Set([
    "profile",
    "presets",
    "loom",
    "characters",
    "personas",
    "branches",
    "spindle",
    "theme",
    "lorebook"
  ]);
});

// src/tabs/configure-catalog.ts
function humanizeTabId(id) {
  const known = BUILTIN_TAB_TITLES[id];
  if (known)
    return known;
  const words = id.replace(/([a-z])([A-Z])/g, "$1 $2").split(/[-_\s]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  return words.join(" ");
}
function getBuiltinCatalog() {
  return BUILTIN_TAB_IDS.map((id) => ({
    id,
    kind: "builtin",
    title: humanizeTabId(id),
    description: BUILTIN_TAB_DESCRIPTIONS[id] || undefined,
    hideLocked: CORE_HIDE_LOCKED.has(id)
  }));
}
function isExtensionDrawerTab(t) {
  if (t.extensionId)
    return true;
  const root = t.root;
  if (root && typeof root.className === "string" && root.className.includes("tabBtnExtension")) {
    return true;
  }
  return t.id.includes(":");
}
function getExtensionCatalog() {
  const tabs = getDrawerTabs();
  if (!tabs || tabs.length === 0)
    return [];
  return tabs.filter(isExtensionDrawerTab).map((t) => ({
    id: t.id,
    kind: "extension",
    title: t.title || humanizeTabId(t.id),
    description: t.description || `Open ${t.title || t.id} extension tab`,
    hideLocked: false,
    extensionId: t.extensionId || undefined,
    iconSvg: t.iconSvg || undefined,
    iconUrl: t.iconUrl || undefined
  }));
}
function getFullCatalog() {
  return [...getBuiltinCatalog(), ...getExtensionCatalog()];
}
function filterCatalogToLive(catalog, host, knownLiveIds) {
  if (!host)
    return catalog;
  return catalog.filter((tab) => host.findKey(tab.id) !== null || knownLiveIds.has(tab.id));
}
function isHideLocked(tabId) {
  return isCoreTabId(tabId);
}
var BUILTIN_TAB_IDS, BUILTIN_TAB_TITLES, BUILTIN_TAB_DESCRIPTIONS;
var init_configure_catalog = __esm(() => {
  init_store();
  init_core_tabs();
  init_core_tabs();
  BUILTIN_TAB_IDS = [
    "profile",
    "presets",
    "loom",
    "weaver",
    "connections",
    "browser",
    "characters",
    "personas",
    "multiplayer",
    "lorebook",
    "cortex",
    "databank",
    "create",
    "ooc",
    "prompt",
    "council",
    "summary",
    "feedback",
    "worldinfo",
    "imagegen",
    "wallpaper",
    "regex",
    "branches",
    "theme",
    "spindle"
  ];
  BUILTIN_TAB_TITLES = {
    profile: "Profile",
    presets: "Reasoning",
    loom: "Loom",
    weaver: "Weaver",
    connections: "Connections",
    browser: "Pack Browser",
    characters: "Characters",
    personas: "Personas",
    multiplayer: "Multiplayer",
    lorebook: "Lorebook",
    cortex: "Memory Cortex",
    databank: "Databank",
    create: "Creator Workshop",
    ooc: "OOC",
    prompt: "Composition",
    council: "Council",
    summary: "Summary",
    feedback: "Council Feedback",
    worldinfo: "World Info",
    imagegen: "Image Generation",
    wallpaper: "Wallpaper",
    regex: "Regex Scripts",
    branches: "Branch Tree",
    theme: "Theme",
    spindle: "Extensions"
  };
  BUILTIN_TAB_DESCRIPTIONS = {
    profile: "View and edit the active character",
    presets: "Configure reasoning, chain-of-thought, and prompt behavior",
    loom: "Configure narrative structure and story beats",
    weaver: "Craft a character from your idea",
    connections: "Manage API connections and providers",
    browser: "Browse and manage content packs",
    characters: "Browse and manage your character cards",
    personas: "Manage your user personas",
    multiplayer: "Host or join a room and chat with bots alongside friends",
    lorebook: "Edit world book and lorebook entries",
    cortex: "View and manage memory cortex entries",
    databank: "Upload and manage reference documents for AI context",
    create: "Create and edit Lumia items and Loom presets",
    ooc: "Out-of-character comment display settings",
    prompt: "Pick Lumia and Loom content, Sovereign Hand, and context filters",
    council: "Configure the Lumia Council and tool functions",
    summary: "Configure context summarization and truncation",
    feedback: "View the latest council execution results",
    worldinfo: "View currently activated world info entries",
    imagegen: "Configure and control AI scene generation",
    wallpaper: "Set global or per-chat background wallpapers",
    regex: "Create and manage regex find/replace scripts",
    branches: "View and navigate the chat branch history",
    theme: "Customize colors, accent, and visual style",
    spindle: "Manage Spindle extensions"
  };
});

// src/tabs/identity.ts
function liveIdForKey(key, tabs) {
  const frozen = tabs.find((t) => t.key === key);
  if (frozen)
    return frozen.id;
  if (isBuiltinKey(key)) {
    const builtinId = parseBuiltinKey(key) ?? "";
    const base = builtinId.includes(":") ? builtinId.slice(0, builtinId.lastIndexOf(":")) : builtinId;
    const idMatch = tabs.find((t) => {
      if (t.id === builtinId)
        return true;
      const tBase = t.id.includes(":") ? t.id.slice(0, t.id.lastIndexOf(":")) : t.id;
      return tBase === base;
    });
    if (idMatch)
      return idMatch.id;
    const titleMatch = builtinId ? tabs.find((t) => t.title === builtinId) : undefined;
    if (titleMatch)
      return titleMatch.id;
    return builtinId;
  }
  const parsed = parseExtensionKey(key);
  if (!parsed)
    return null;
  const extMatch = tabs.find((t) => (t.extensionId === parsed.extensionId || !t.extensionId && parsed.extensionId === "unknown") && t.title === parsed.tabName);
  if (extMatch)
    return extMatch.id;
  const titleMatch = tabs.find((t) => t.title === parsed.tabName);
  return titleMatch ? titleMatch.id : null;
}
function keyForLiveId(id, tabs) {
  let match = tabs.find((t) => t.id === id);
  if (match)
    return match.key ?? null;
  const idBase = id.includes(":") ? id.slice(0, id.lastIndexOf(":")) : id;
  match = tabs.find((t) => {
    const tBase = t.id.includes(":") ? t.id.slice(0, t.id.lastIndexOf(":")) : t.id;
    return tBase === id || tBase === idBase;
  });
  if (match)
    return match.key ?? null;
  match = tabs.find((t) => t.title === id || t.titles?.has(id));
  if (match)
    return match.key ?? null;
  match = tabs.find((t) => {
    const btn = t.root;
    return !!btn && btn.getAttribute("data-tab-id") === id;
  });
  if (match)
    return match.key ?? null;
  return null;
}
function liveIdForTitle(title, tabs) {
  const t = tabs.find((x) => x.title === title || x.titles?.has(title));
  return t ? t.id : null;
}
var init_identity = () => {};

// src/tabs/configure-model.ts
function normalizeIdsToCatalog(ids, catalog) {
  const byTitle = new Map;
  for (const tab of catalog) {
    if (tab.title && !byTitle.has(tab.title))
      byTitle.set(tab.title, tab.id);
  }
  const observed = drawerObserver.getAllTabs().map((t) => ({
    id: t.tabId,
    extensionId: t.extensionId,
    title: t.title
  }));
  return ids.map((id) => byTitle.get(id) ?? liveIdForTitle(id, observed) ?? id);
}
function builtinIdSet() {
  return _builtinIdSet ??= new Set(BUILTIN_TAB_IDS);
}
function partitionOrderByCatalog(tabOrder, catalog) {
  const builtinOrder = [];
  const extensionOrder = [];
  const seen = new Set;
  for (const id of tabOrder) {
    if (seen.has(id))
      continue;
    seen.add(id);
    if (builtinIdSet().has(id)) {
      builtinOrder.push(id);
    } else {
      extensionOrder.push(id);
    }
  }
  for (const tab of catalog) {
    if (!seen.has(tab.id)) {
      seen.add(tab.id);
      if (tab.kind === "builtin") {
        builtinOrder.push(tab.id);
      } else {
        extensionOrder.push(tab.id);
      }
    }
  }
  return { builtinOrder, extensionOrder };
}
function resolveSide(tabId, assignments) {
  return assignments.get(tabId) ?? "primary";
}
function syncKindOrders(draft) {
  const builtinOrder = [];
  const extensionOrder = [];
  const seen = new Set;
  const all = [...draft.primaryIds, ...draft.secondaryIds];
  for (const id of all) {
    if (seen.has(id))
      continue;
    seen.add(id);
    if (builtinIdSet().has(id)) {
      builtinOrder.push(id);
    } else {
      extensionOrder.push(id);
    }
  }
  return { builtinOrder, extensionOrder };
}
function createDraft(input) {
  const { catalog, tabOrder, hiddenTabIds, drawerSide, assignments } = input;
  const tabOrderNormalized = normalizeIdsToCatalog(tabOrder, catalog);
  const hiddenNormalized = normalizeIdsToCatalog(hiddenTabIds, catalog);
  const { builtinOrder, extensionOrder } = partitionOrderByCatalog(tabOrderNormalized, catalog);
  const hiddenSet = new Set(hiddenNormalized);
  const allOrdered = [...builtinOrder, ...extensionOrder];
  const primaryIds = [];
  const secondaryIds = [];
  for (const id of allOrdered) {
    const side = resolveSide(id, assignments);
    if (side === "primary") {
      primaryIds.push(id);
    } else {
      secondaryIds.push(id);
    }
  }
  return {
    drawerSide,
    primaryIds,
    secondaryIds,
    builtinOrder,
    extensionOrder,
    hiddenIds: hiddenSet
  };
}
function encodeHostTabOrder(draft) {
  return [...draft.builtinOrder, ...draft.extensionOrder];
}
function baseSnapshotFromDraft(draft) {
  const assignments = new Map;
  for (const id of draft.primaryIds) {
    assignments.set(id, "primary");
  }
  for (const id of draft.secondaryIds) {
    assignments.set(id, "secondary");
  }
  return {
    tabOrder: encodeHostTabOrder(draft),
    hiddenTabIds: [...draft.hiddenIds],
    drawerSide: draft.drawerSide,
    assignments
  };
}
function rebaseBaseIfEpochUnchanged(draftToCommit, epochAtStart, currentEpoch) {
  if (epochAtStart !== currentEpoch)
    return null;
  return baseSnapshotFromDraft(draftToCommit);
}
function isDraftDirty(draft, base) {
  const order = encodeHostTabOrder(draft);
  if (order.length !== base.tabOrder.length)
    return true;
  for (let i = 0;i < order.length; i++) {
    if (order[i] !== base.tabOrder[i])
      return true;
  }
  if (draft.hiddenIds.size !== base.hiddenTabIds.length)
    return true;
  for (const id of draft.hiddenIds) {
    if (!base.hiddenTabIds.includes(id))
      return true;
  }
  if (draft.drawerSide !== base.drawerSide)
    return true;
  for (const id of draft.primaryIds) {
    const baseSide = base.assignments.get(id) ?? "primary";
    if (baseSide !== "primary")
      return true;
  }
  for (const id of draft.secondaryIds) {
    const baseSide = base.assignments.get(id) ?? "primary";
    if (baseSide !== "secondary")
      return true;
  }
  return false;
}
function swapDrawerSide(draft) {
  return { ...draft, drawerSide: draft.drawerSide === "left" ? "right" : "left" };
}
function moveTab(draft, tabId, to, index) {
  const fromList = draft.primaryIds.includes(tabId) ? "primaryIds" : "secondaryIds";
  const toList = to === "primary" ? "primaryIds" : "secondaryIds";
  const source = [...draft[fromList]];
  const srcIdx = source.indexOf(tabId);
  if (srcIdx === -1)
    return draft;
  source.splice(srcIdx, 1);
  const target = [...draft[toList]];
  const insertAt = index < 0 ? target.length : Math.min(index, target.length);
  target.splice(insertAt, 0, tabId);
  const next = { ...draft, [fromList]: source, [toList]: target };
  const { builtinOrder, extensionOrder } = syncKindOrders(next);
  return { ...next, builtinOrder, extensionOrder };
}
function reorderWithin(draft, side, fromIndex, toIndex) {
  const isSecondaryList = draft.drawerSide === "right" && side === "left" || draft.drawerSide === "left" && side === "right";
  const listKey = isSecondaryList ? "secondaryIds" : "primaryIds";
  const list = [...draft[listKey]];
  if (fromIndex < 0 || fromIndex >= list.length)
    return draft;
  const [moved] = list.splice(fromIndex, 1);
  const insertAt = toIndex < 0 ? list.length : Math.min(toIndex, list.length);
  list.splice(insertAt, 0, moved);
  const next = { ...draft, [listKey]: list };
  const { builtinOrder, extensionOrder } = syncKindOrders(next);
  return { ...next, builtinOrder, extensionOrder };
}
function alignIdsToLiveVisibleOrder(sideIds, liveVisibleIds, hiddenIds) {
  if (sideIds.length === 0)
    return [];
  const sideSet = new Set(sideIds);
  const liveOnSide = liveVisibleIds.filter((id) => sideSet.has(id));
  const liveSet = new Set(liveOnSide);
  const missingVisible = sideIds.filter((id) => !hiddenIds.has(id) && !liveSet.has(id));
  const nextVisible = [...liveOnSide, ...missingVisible];
  if (nextVisible.length === 0) {
    return sideIds.slice();
  }
  let vi = 0;
  return sideIds.map((id) => hiddenIds.has(id) ? id : nextVisible[vi++]);
}
function alignDraftToLiveVisibleOrder(draft, livePrimaryIds, liveSecondaryIds) {
  const primaryIds = alignIdsToLiveVisibleOrder(draft.primaryIds, livePrimaryIds, draft.hiddenIds);
  const secondaryIds = alignIdsToLiveVisibleOrder(draft.secondaryIds, liveSecondaryIds, draft.hiddenIds);
  const primarySame = primaryIds.length === draft.primaryIds.length && primaryIds.every((id, i) => id === draft.primaryIds[i]);
  const secondarySame = secondaryIds.length === draft.secondaryIds.length && secondaryIds.every((id, i) => id === draft.secondaryIds[i]);
  if (primarySame && secondarySame)
    return draft;
  const next = { ...draft, primaryIds, secondaryIds };
  const { builtinOrder, extensionOrder } = syncKindOrders(next);
  return { ...next, builtinOrder, extensionOrder };
}
function reorderVisibleInList(fullIds, movedId, toVisibleIndex, hiddenIds) {
  const isVisible = (id) => !hiddenIds.has(id);
  const visible = fullIds.filter(isVisible);
  const from = visible.indexOf(movedId);
  if (from === -1)
    return fullIds.slice();
  const nextVis = visible.slice();
  nextVis.splice(from, 1);
  const insertAt = toVisibleIndex < 0 ? nextVis.length : Math.min(toVisibleIndex, nextVis.length);
  nextVis.splice(insertAt, 0, movedId);
  let vi = 0;
  return fullIds.map((id) => isVisible(id) ? nextVis[vi++] : id);
}
function insertAtVisibleIndex(fullIds, tabId, toVisibleIndex, hiddenIds) {
  const without = fullIds.filter((id) => id !== tabId);
  const visibleCount = without.reduce((n, id) => n + (hiddenIds.has(id) ? 0 : 1), 0);
  const targetVis = toVisibleIndex < 0 ? visibleCount : Math.min(toVisibleIndex, visibleCount);
  if (targetVis >= visibleCount) {
    return [...without, tabId];
  }
  let seen = 0;
  for (let i = 0;i < without.length; i++) {
    if (hiddenIds.has(without[i]))
      continue;
    if (seen === targetVis) {
      const next = without.slice();
      next.splice(i, 0, tabId);
      return next;
    }
    seen++;
  }
  return [...without, tabId];
}
function reorderWithinVisible(draft, listKey, tabId, toVisibleIndex) {
  const list = draft[listKey];
  const nextList = reorderVisibleInList(list, tabId, toVisibleIndex, draft.hiddenIds);
  if (nextList.length === list.length && nextList.every((id, i) => id === list[i])) {
    return draft;
  }
  const next = { ...draft, [listKey]: nextList };
  const { builtinOrder, extensionOrder } = syncKindOrders(next);
  return { ...next, builtinOrder, extensionOrder };
}
function moveTabVisible(draft, tabId, to, toVisibleIndex) {
  const fromList = draft.primaryIds.includes(tabId) ? "primaryIds" : "secondaryIds";
  const toList = to === "primary" ? "primaryIds" : "secondaryIds";
  if (fromList === toList) {
    return reorderWithinVisible(draft, fromList, tabId, toVisibleIndex);
  }
  const source = draft[fromList].filter((id) => id !== tabId);
  const target = insertAtVisibleIndex(draft[toList], tabId, toVisibleIndex, draft.hiddenIds);
  const next = { ...draft, [fromList]: source, [toList]: target };
  const { builtinOrder, extensionOrder } = syncKindOrders(next);
  return { ...next, builtinOrder, extensionOrder };
}
function setHidden(draft, tabId, hidden, allowCore = false) {
  if (!allowCore && isHideLocked(tabId))
    return draft;
  const next = new Set(draft.hiddenIds);
  if (hidden) {
    next.add(tabId);
  } else {
    next.delete(tabId);
  }
  return { ...draft, hiddenIds: next };
}
function partitionDisplayLists(draft, catalog) {
  const catalogById = new Map(catalog.map((t) => [t.id, t]));
  const primary = [];
  const secondary = [];
  for (const id of draft.secondaryIds) {
    const tab = catalogById.get(id);
    if (!tab)
      continue;
    secondary.push(tab);
  }
  for (const id of draft.primaryIds) {
    const tab = catalogById.get(id);
    if (!tab)
      continue;
    primary.push(tab);
  }
  return { primary, secondary };
}
function leftColumnIsSecondary(drawerSide) {
  return drawerSide === "right";
}
var _builtinIdSet = null;
var init_configure_model = __esm(() => {
  init_configure_catalog();
  init_identity();
  init_drawer_observer();
});

// src/tabs/builtin-icons.ts
var BUILTIN_ICON_SVGS;
var init_builtin_icons = __esm(() => {
  BUILTIN_ICON_SVGS = {
    profile: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
    presets: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/></svg>`,
    loom: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><path d="M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9"/><path d="M12 12v3"/></svg>`,
    weaver: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12.67 19a2 2 0 0 0 1.416-.588l6.154-6.172a6 6 0 0 0-8.49-8.49L5.586 9.914A2 2 0 0 0 5 11.328V18a1 1 0 0 0 1 1z"/><path d="M16 8 2 22"/><path d="M17.5 15H9"/></svg>`,
    connections: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><line x1="8" x2="16" y1="12" y2="12"/></svg>`,
    browser: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><path d="m3.3 7 7.703 4.734a2 2 0 0 0 1.994 0L20.7 7"/><path d="m7.5 4.27 9 5.15"/></svg>`,
    characters: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
    personas: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M10 11h.01"/><path d="M14 6h.01"/><path d="M18 6h.01"/><path d="M6.5 13.1h.01"/><path d="M22 5c0 9-4 12-6 12s-6-3-6-12c0-2 2-3 6-3s6 1 6 3"/><path d="M17.4 9.9c-.8.8-2 .8-2.8 0"/><path d="M10.1 7.1C9 7.2 7.7 7.7 6 8.6c-3.5 2-4.7 3.9-3.7 5.6 4.5 7.8 9.5 8.4 11.2 7.4.9-.5 1.9-2.1 1.9-4.7"/><path d="M9.1 16.5c.3-1.1 1.4-1.7 2.4-1.4"/></svg>`,
    multiplayer: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><line x1="6" x2="10" y1="11" y2="11"/><line x1="8" x2="8" y1="9" y2="13"/><line x1="15" x2="15.01" y1="12" y2="12"/><line x1="18" x2="18.01" y1="10" y2="10"/><path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z"/></svg>`,
    lorebook: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/></svg>`,
    cortex: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/><path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4"/><path d="M17.599 6.5a3 3 0 0 0 .399-1.375"/><path d="M6.003 5.125A3 3 0 0 0 6.401 6.5"/><path d="M3.477 10.896a4 4 0 0 1 .585-.396"/><path d="M19.938 10.5a4 4 0 0 1 .585.396"/><path d="M6 18a4 4 0 0 1-1.967-.516"/><path d="M19.967 17.484A4 4 0 0 1 18 18"/></svg>`,
    databank: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/></svg>`,
    create: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15.707 21.293a1 1 0 0 1-1.414 0l-1.586-1.586a1 1 0 0 1 0-1.414l5.586-5.586a1 1 0 0 1 1.414 0l1.586 1.586a1 1 0 0 1 0 1.414z"/><path d="m18 13-1.375-6.874a1 1 0 0 0-.746-.776L3.235 2.028a1 1 0 0 0-1.207 1.207L5.35 15.879a1 1 0 0 0 .776.746L13 18"/><path d="m2.3 2.3 7.286 7.286"/><circle cx="11" cy="11" r="2"/></svg>`,
    ooc: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>`,
    prompt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>`,
    council: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/><path d="M8 21v-1a2 2 0 0 1 2 -2h4a2 2 0 0 1 2 2v1"/><path d="M15 5a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/><path d="M17 10h2a2 2 0 0 1 2 2v1"/><path d="M5 5a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/><path d="M3 13v-1a2 2 0 0 1 2 -2h2"/></svg>`,
    summary: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15 12h-5"/><path d="M15 8h-5"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/></svg>`,
    feedback: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="m10 7-3 3 3 3"/><path d="M17 13v-1a2 2 0 0 0-2-2H7"/></svg>`,
    worldinfo: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>`,
    imagegen: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>`,
    wallpaper: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="9" r="2"/><path d="m9 17 6.1-6.1a2 2 0 0 1 2.81.01L22 15V5a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2"/><path d="M8 21h8"/><path d="M12 17v4"/></svg>`,
    regex: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4a2 2 0 0 1 2-2"/><path d="M16 10a2 2 0 0 1-2-2"/><path d="M20 2a2 2 0 0 1 2 2"/><path d="M22 8a2 2 0 0 1-2 2"/><path d="m3 7 3 3 3-3"/><path d="M6 10V5a3 3 0 0 1 3-3h1"/><rect x="2" y="14" width="8" height="8" rx="2"/></svg>`,
    branches: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>`,
    theme: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>`,
    spindle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z"/></svg>`
  };
});

// src/tabs/canvas-hidden.ts
function normalizeHiddenIds(ids) {
  if (!Array.isArray(ids))
    return [];
  const out = [];
  const seen = new Set;
  for (const id of ids) {
    if (typeof id !== "string" || !id.length)
      continue;
    if (seen.has(id))
      continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}
function getCanvasHiddenTabIds() {
  return _canvasHiddenTabIds.slice();
}
function setCanvasHiddenTabIds(ids) {
  _canvasHiddenTabIds = normalizeHiddenIds(ids);
}
function hydrateCanvasHiddenFromLayout(layout) {
  if (!layout || typeof layout !== "object")
    return;
  const raw = layout.hiddenTabIds;
  if (!Array.isArray(raw))
    return;
  _canvasHiddenTabIds = normalizeHiddenIds(raw);
}
function mergeHiddenTabIdLists(hostIds, canvasIds) {
  const out = [];
  const seen = new Set;
  for (const id of [...normalizeHiddenIds(hostIds), ...normalizeHiddenIds(canvasIds)]) {
    if (seen.has(id))
      continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}
function resetCanvasHiddenTabIds() {
  _canvasHiddenTabIds = [];
}
var _canvasHiddenTabIds;
var init_canvas_hidden = __esm(() => {
  _canvasHiddenTabIds = [];
});

// src/persist/tab-id-heal.ts
function stripTabIdSuffix(id) {
  return id.replace(/:\d+$/, "");
}
function pairStoredToLiveIds(storedIds, liveIds) {
  const result = new Map;
  const available = new Set(liveIds);
  for (const stored of storedIds) {
    if (available.has(stored)) {
      result.set(stored, stored);
      available.delete(stored);
    }
  }
  const groups = new Map;
  for (const stored of storedIds.filter((id) => !result.has(id))) {
    const key = stripTabIdSuffix(stored);
    const group = groups.get(key) ?? { stored: [], live: [] };
    group.stored.push(stored);
    groups.set(key, group);
  }
  for (const live of available)
    groups.get(stripTabIdSuffix(live))?.live.push(live);
  for (const group of groups.values()) {
    group.stored.sort();
    group.live.sort();
    const count = Math.min(group.stored.length, group.live.length);
    for (let i = 0;i < count; i++) {
      result.set(group.stored[i], group.live[i]);
      available.delete(group.live[i]);
    }
    for (let i = count;i < group.stored.length; i++)
      result.set(group.stored[i], null);
  }
  for (const stored of storedIds)
    if (!result.has(stored))
      result.set(stored, null);
  return result;
}
function isTabIdHidden(tabId, hiddenIds, liveIds) {
  const stored = [...hiddenIds];
  if (stored.includes(tabId))
    return true;
  if (!liveIds?.length)
    return false;
  return [...pairStoredToLiveIds(stored, [...liveIds]).values()].includes(tabId);
}
function healHiddenTabIds(storedHidden, liveIds, opts) {
  const pairing = pairStoredToLiveIds([...storedHidden], [...liveIds]);
  const out = [];
  const seen = new Set;
  for (const stored of storedHidden) {
    const live = pairing.get(stored);
    const id = live ?? (opts?.keepUnmatched ? stored : null);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

// src/tabs/hidden-tabs.ts
function collectLiveTabIdsForHiddenHeal() {
  const ids = new Set;
  for (const id of BUILTIN_TAB_IDS)
    ids.add(id);
  for (const t of getDrawerTabs()) {
    if (t?.id)
      ids.add(t.id);
  }
  try {
    const list = getSecondaryTabList();
    if (list) {
      for (const btn of Array.from(list.querySelectorAll("button[data-tab-id]"))) {
        const tid = btn.getAttribute("data-tab-id");
        if (tid)
          ids.add(tid);
      }
    }
  } catch {}
  if (typeof document !== "undefined") {
    for (const btn of Array.from(document.querySelectorAll('.sidebar button[data-tab-id], [class*="tabList"] button[data-tab-id]'))) {
      const tid = btn.getAttribute("data-tab-id");
      if (tid)
        ids.add(tid);
    }
  }
  return [...ids];
}
function cancelScheduledHiddenTabsSync() {
  if (_debouncedSyncTimer !== null) {
    clearTimeout(_debouncedSyncTimer);
    _debouncedSyncTimer = null;
  }
}
function scheduleSyncHiddenTabsFromHost(opts) {
  const delayMs = opts?.delayMs ?? 50;
  if (_debouncedSyncTimer !== null)
    clearTimeout(_debouncedSyncTimer);
  const armedGeneration = currentLifecycleGeneration();
  _debouncedSyncTimer = setTimeout(() => {
    _debouncedSyncTimer = null;
    if (!isLifecycleCurrent(armedGeneration))
      return;
    try {
      syncHiddenTabsFromHost({ unhideHostTabs: opts?.unhideHostTabs });
    } catch {}
  }, delayMs);
}
function syncHiddenTabsFromHost(opts) {
  if (!isInstanceActive())
    return { hiddenIds: getCanvasHiddenTabIds() };
  const host = getHostDrawerSettings();
  const rawHostStored = normalizeHiddenIds(host?.hiddenTabIds);
  const unhideHostIds = opts?.unhideHostTabs ? new Set(rawHostStored) : null;
  const hostStored = unhideHostIds ? [] : rawHostStored;
  const canvasStored = unhideHostIds ? getCanvasHiddenTabIds().filter((id) => !unhideHostIds.has(id)) : getCanvasHiddenTabIds();
  const stored = mergeHiddenTabIdLists(hostStored, canvasStored);
  const liveIds = collectLiveTabIdsForHiddenHeal();
  const forCanvas = healHiddenTabIds(stored, liveIds, { keepUnmatched: true });
  const forDom = healHiddenTabIds(stored, liveIds, { keepUnmatched: false });
  setCanvasHiddenTabIds(forCanvas);
  const closedOnlyLiveIds = new Set;
  const armedGeneration = currentLifecycleGeneration();
  try {
    Promise.resolve().then(() => (init_dispatch(), {})).then((m) => {
      if (!isLifecycleCurrent(armedGeneration))
        return;
      const model = getModel();
      if (!model || model.closed.length === 0)
        return applySets(forDom, stored, liveIds);
      const hiddenKeys = new Set(model.hidden);
      const resolved = new Set;
      const hostMod = getHost();
      for (const key of model.closed) {
        if (hiddenKeys.has(key))
          continue;
        const liveId = hostMod?.resolve(key);
        if (liveId)
          resolved.add(liveId);
      }
      applySets(forDom, stored, liveIds, resolved);
    }).catch(() => {});
  } catch {}
  function applySets(dom, all, live, extra) {
    const applySet = new Set([
      ...dom,
      ...all.filter((id) => live.includes(id)),
      ...extra ?? []
    ]);
    applyHiddenTabIdsToSecondary(applySet);
    applyHiddenTabIdsToMirror(applySet);
    applyHiddenTabIdsToHostMain(applySet);
  }
  applySets(forDom, stored, liveIds);
  return { hiddenIds: forCanvas };
}
function resolveHiddenTabIdsForDraft(storedHidden, liveCatalogIds) {
  const stored = normalizeHiddenIds(storedHidden);
  if (!stored.length)
    return [];
  return healHiddenTabIds(stored, liveCatalogIds, { keepUnmatched: true });
}
var _debouncedSyncTimer = null;
var init_hidden_tabs = __esm(() => {
  init_host_settings();
  init_store();
  init_configure_catalog();
  init_buttons();
  init_secondary();
  init_canvas_hidden();
  init_canvas_hidden();
});

// src/settings/mode-transition.ts
function beginModeSwitchBarrier() {
  _modeSwitchBarrierDepth++;
}
function endModeSwitchBarrier() {
  if (_modeSwitchBarrierDepth > 0)
    _modeSwitchBarrierDepth--;
}
function isModeSwitchBarrierActive() {
  return _modeSwitchBarrierDepth > 0;
}
async function withModeSwitchBarrier(fn) {
  const nested = isModeSwitchBarrierActive();
  if (!nested) {
    try {
      const m = await Promise.resolve().then(() => (init_configure_modal(), {}));
      if (isConfigureTabsModalOpen()) {
        await flushConfigureCommits();
      }
    } catch {}
  }
  beginModeSwitchBarrier();
  try {
    return await fn();
  } finally {
    endModeSwitchBarrier();
  }
}
function runOsTransition(fn) {
  const result = _osChain.then(() => runDrawerTransition(fn));
  _osChain = result.then(noop, noop);
  return result;
}
function runDrawerTransition(fn) {
  const result = _drawerChain.then(fn);
  _drawerChain = result.then(noop, noop);
  return result;
}
function runNestedDrawerTransition(fn) {
  try {
    return Promise.resolve(fn());
  } catch (err) {
    return Promise.reject(err);
  }
}
var noop = () => {}, _osChain, _drawerChain, _modeSwitchBarrierDepth = 0;
var init_mode_transition = __esm(() => {
  _osChain = Promise.resolve();
  _drawerChain = Promise.resolve();
});

// src/os/start-strip-top-gate.ts
function isStartAtStripTopGate() {
  try {
    if (!getSettings().startButtonAtStripTop)
      return false;
    if (isHorizontalStrip())
      return false;
    return !isMobileViewport();
  } catch {
    return !!getSettings().startButtonAtStripTop && getSettings().drawerLocation === "sides";
  }
}
var init_start_strip_top_gate = __esm(() => {
  init_state();
  init_mobile_exclusion();
});

// src/os/drawer-command.ts
function setDrawerCommandHandler(handler) {
  _handler = handler;
}
function commandDrawerOpen(side, open) {
  if (!_handler)
    return false;
  try {
    return _handler(side, open);
  } catch {
    return false;
  }
}
var _handler = null;

// src/os/actions.ts
function shouldHideOnClose(key) {
  if (!getSettings().coreTabsHidden)
    return false;
  const coreId = parseBuiltinKey(key);
  return !!coreId && isCoreTabId(coreId);
}
function getDisplayedLiveId(side) {
  const host = getHost();
  const model = getModel();
  const key = model?.active[side] ?? null;
  if (!host || !key)
    return null;
  return host.resolve(key);
}
function closeWindowByLiveId(liveId) {
  if (!isOsModeEnabled())
    return Promise.resolve();
  const host = getHost();
  const model = getModel();
  const key = host?.findKey(liveId);
  if (!host || !model || !key) {
    dlog("[os] closeWindow: unresolved key", { liveId });
    return Promise.resolve();
  }
  const livesInPrimary = model.primary.includes(key);
  const side = livesInPrimary ? "primary" : "secondary";
  const wasDisplayed = model.active[side] === key;
  const hideOnClose = shouldHideOnClose(key);
  if (!wasDisplayed) {
    return dispatchBatch([
      { t: "setClosed", key, closed: true },
      ...hideOnClose ? [{ t: "setHidden", key, hidden: true }] : []
    ]);
  }
  if (model.drawers[side].open)
    suppressNextCloseAnchor(side);
  const result = dispatchBatch([
    { t: "setClosed", key, closed: true },
    { t: "setDrawer", side, open: false },
    ...hideOnClose ? [{ t: "setHidden", key, hidden: true }] : []
  ]);
  commandDrawerOpen(side, false);
  return result;
}
function minimizeWindowByLiveId(liveId, side) {
  if (!isOsModeEnabled())
    return Promise.resolve();
  const host = getHost();
  const model = getModel();
  const key = host?.findKey(liveId);
  if (!host || !model || !key) {
    dlog("[os] minimizeWindow: unresolved key", { liveId, side });
    return Promise.resolve();
  }
  if (model.active[side] !== key) {
    dlog("[os] minimizeWindow: not the drawer active — no-op", { liveId, side });
    return Promise.resolve();
  }
  const result = dispatchBatch([
    { t: "deactivate", side },
    { t: "setDrawer", side, open: false }
  ]);
  commandDrawerOpen(side, false);
  return result;
}
function launchEndVisibleIndex(side, mainDrawerSide, horizontal) {
  if (!horizontal)
    return -1;
  const physical = side === "primary" ? mainDrawerSide : mainDrawerSide === "left" ? "right" : "left";
  return physical === "right" ? 0 : -1;
}
function openWindowInDrawerByLiveId(liveId, side) {
  if (!isOsModeEnabled())
    return Promise.resolve();
  const host = getHost();
  const model = getModel();
  const key = host?.findKey(liveId);
  if (!host || !model || !key) {
    dlog("[os] openWindow: unresolved key", { liveId, side });
    return Promise.resolve();
  }
  const isClosed = model.closed.includes(key);
  const isHidden = model.hidden.includes(key);
  const livesInTarget = side === "primary" ? model.primary.includes(key) : model.secondary.includes(key);
  const placeAtEnd = !livesInTarget || isClosed || isHidden;
  const launchIndex = placeAtEnd ? launchEndVisibleIndex(side, model.side, isHorizontalStrip()) : -1;
  const movingOutOfSecondary = !livesInTarget && side === "primary";
  const secondaryCapture = movingOutOfSecondary ? Promise.resolve().then(() => (init_dispatch(), {})).then((m) => captureSecondaryNeighborForMove(liveId)) : Promise.resolve({ neighborBtn: null });
  const mainChrome = side === "secondary" ? captureMainMirrorMoveChrome(liveId, side) : Promise.resolve(null);
  const unhide = isHidden ? dispatchBatch([
    { t: "setHidden", key, hidden: false },
    ...livesInTarget ? [{ t: "reorder", key, side, index: launchIndex }] : []
  ]) : Promise.resolve();
  const drawerClosed = !model.drawers[side].open;
  const openDrawer = drawerClosed ? dispatch({ t: "setDrawer", side, open: true }) : Promise.resolve();
  if (drawerClosed)
    commandDrawerOpen(side, true);
  return Promise.all([secondaryCapture, mainChrome]).then(([secondaryChrome, mainMoveChrome]) => unhide.then(() => openDrawer).then(async () => {
    if (side === "secondary") {
      const drawer = await Promise.resolve().then(() => (init_secondary_drawer(), {}));
      await assignToSecondary(liveId, {
        openOnClosed: false,
        setActiveWhenReady: false
      });
    }
    if (!livesInTarget) {
      await dispatchMoveByLiveId(liveId, false, launchIndex);
    }
    if (mainMoveChrome) {
      await applyMainMirrorMoveChrome(mainMoveChrome, liveId);
    }
  }).then(() => dispatchBatch([
    { t: "setClosed", key, closed: false },
    ...isClosed && !isHidden && livesInTarget ? [{ t: "reorder", key, side, index: launchIndex }] : [],
    { t: "activate", key, side }
  ])).then(() => {
    if (!movingOutOfSecondary)
      return;
    return releaseSecondarySource(liveId, secondaryChrome);
  }).then(() => {
    return host.activate(side, liveId).then(() => {});
  }));
}
async function releaseSecondarySource(liveId, chrome) {
  try {
    const drawer = await Promise.resolve().then(() => (init_secondary_drawer(), {}));
    await unassignFromSecondary(liveId);
  } catch (err) {
    dwarn("[os] openWindow: secondary source cleanup failed:", err instanceof Error ? err.message : err);
  }
  const dispatchMod = await Promise.resolve().then(() => (init_dispatch(), {}));
  await applySecondaryNeighborHandoff(chrome, liveId);
}
function toggleWindowByLiveId(liveId, side) {
  if (!isOsModeEnabled())
    return Promise.resolve();
  const host = getHost();
  const model = getModel();
  const key = host?.findKey(liveId);
  if (!host || !model || !key) {
    dlog("[os] toggleWindow: unresolved key", { liveId, side });
    return Promise.resolve();
  }
  const displayed = model.drawers[side].open && model.active[side] === key;
  return displayed ? minimizeWindowByLiveId(liveId, side) : openWindowInDrawerByLiveId(liveId, side);
}
var init_actions = __esm(() => {
  init_dispatch();
  init_state();
  init_core_tabs();
  init_panel_motion();
  init_log();
});

// src/tabs/ghost-presentation.ts
function isGhostPresentationPending(key) {
  return _pendingKeys.has(key);
}
function getGhostPresentationPendingKeys() {
  return Array.from(_pendingKeys);
}
function onGhostPresentationChanged(listener) {
  _listeners.add(listener);
  return () => _listeners.delete(listener);
}
function setGhostPresentationPending(key, pending) {
  const changed = pending ? !_pendingKeys.has(key) : _pendingKeys.has(key);
  if (!changed)
    return;
  if (pending)
    _pendingKeys.add(key);
  else
    _pendingKeys.delete(key);
  for (const listener of Array.from(_listeners)) {
    try {
      listener(key, pending);
    } catch {}
  }
}
function clearGhostPresentationPending() {
  for (const key of Array.from(_pendingKeys)) {
    setGhostPresentationPending(key, false);
  }
}
var _pendingKeys, _listeners;
var init_ghost_presentation = __esm(() => {
  _pendingKeys = new Set;
  _listeners = new Set;
});

// src/sidebar/chrome-sides.ts
function resolveChromeSides(value, mainSide, secondEnabled) {
  const secondSide = mainSide === "left" ? "right" : "left";
  if (value === "both") {
    return {
      sides: secondEnabled ? [mainSide, secondSide] : [mainSide],
      main: true,
      second: secondEnabled
    };
  }
  if (value === "left" || value === "right") {
    if (value === mainSide)
      return { sides: [mainSide], main: true, second: false };
    if (secondEnabled)
      return { sides: [secondSide], main: false, second: true };
    return { sides: [mainSide], main: true, second: false };
  }
  return { sides: [mainSide], main: true, second: false };
}
function displayChromeSide(value, mainSide) {
  if (value === "both")
    return "both";
  if (value === "left" || value === "right")
    return value;
  return mainSide;
}

// src/tabs/secondary-start-dock.ts
function getSecondaryStartDock(list) {
  return list.querySelector(`:scope > .${SECONDARY_START_DOCK_CLASS}`);
}
function appendSecondaryTabNode(list, node) {
  const dock = getSecondaryStartDock(list);
  if (dock)
    list.insertBefore(node, dock);
  else
    list.appendChild(node);
}
var SECONDARY_START_DOCK_CLASS = "sidebar-ux-secondary-start-dock";

// src/sidebar/settings-dock.ts
function getMainGears() {
  try {
    if (typeof document === "undefined" || typeof document.querySelectorAll !== "function")
      return [];
    return Array.from(document.querySelectorAll(`button[data-mirror-key="${SETTINGS_MIRROR_KEY}"], button[${GEAR_ATTR}="main"]`));
  } catch {
    return [];
  }
}
function refreshMainDockEmptyState() {
  try {
    const wrapper = getMainMirrorWrapper();
    const list = getMainMirrorTabList() ?? wrapper?.querySelector(".sidebar-ux-tab-list");
    if (!list && !wrapper)
      return;
    const gearHidden = getMainGears().some((g) => g.classList.contains(GEAR_HIDDEN_CLASS));
    const dock = list?.querySelector(`.${TAB_LIST_BOTTOM_CLASS}`) ?? wrapper?.querySelector(`.${TAB_LIST_BOTTOM_CLASS}`);
    if (!dock)
      return;
    const hasStart = typeof dock.querySelector === "function" && !!dock.querySelector(`button[${START_ATTR}]`);
    dock.classList.toggle(DOCK_EMPTY_CLASS, gearHidden && !hasStart);
  } catch {}
}
function applyMainGear(include) {
  for (const gear of getMainGears()) {
    if (!gear.hasAttribute(GEAR_ATTR))
      gear.setAttribute(GEAR_ATTR, "main");
    gear.classList.toggle(GEAR_HIDDEN_CLASS, !include);
  }
  refreshMainDockEmptyState();
}
function buildSecondaryGear() {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "tabBtnSettings";
  btn.setAttribute(GEAR_ATTR, "secondary");
  btn.setAttribute("title", "Settings");
  btn.setAttribute("aria-label", "Settings");
  const svg = findSettingsTwin()?.querySelector("svg")?.outerHTML;
  btn.innerHTML = svg || FALLBACK_GEAR_SVG;
  btn.addEventListener("click", () => {
    const twin = findSettingsTwin();
    if (twin && typeof twin.click === "function") {
      twin.click();
      return;
    }
    try {
      callHostStoreAction("openSettings");
    } catch (err) {
      dwarn("[settings-dock] openSettings fallback failed:", err);
    }
  });
  return btn;
}
function applySecondaryGear(include) {
  const list = getSecondaryTabList();
  if (!list) {
    if (!include) {
      for (const gear of Array.from(document.querySelectorAll(`button[${GEAR_ATTR}="secondary"]`))) {
        gear.remove();
      }
      removeEmptySecondaryDocks();
      return true;
    }
    return false;
  }
  let dock = list.querySelector(`:scope > .${SECONDARY_START_DOCK_CLASS}`);
  if (include && !dock) {
    dock = document.createElement("div");
    dock.className = `${TAB_LIST_BOTTOM_CLASS} ${SECONDARY_START_DOCK_CLASS}`;
    list.appendChild(dock);
  }
  if (dock) {
    let gear = dock.querySelector(`button[${GEAR_ATTR}="secondary"]`);
    if (include && !gear) {
      gear = buildSecondaryGear();
      dock.appendChild(gear);
    } else if (!include && gear) {
      gear.remove();
    }
    if (dock.nextElementSibling)
      list.appendChild(dock);
  }
  if (!include)
    removeEmptySecondaryDocks();
  return true;
}
function removeEmptySecondaryDocks() {
  for (const dock of Array.from(document.querySelectorAll(`.${SECONDARY_START_DOCK_CLASS}`))) {
    if (!dock.firstElementChild)
      dock.remove();
  }
}
function applyOptionsButtonLocation(resolved) {
  try {
    injectStyles(STYLE_ID2, SETTINGS_DOCK_CSS);
  } catch (err) {
    dwarn("[settings-dock] style injection failed:", err);
  }
  try {
    const secondaryReady = !resolved.second || getSecondaryTabList() !== null;
    applyMainGear(resolved.main || !secondaryReady);
    applySecondaryGear(resolved.second);
    return { pendingSecond: resolved.second && !secondaryReady };
  } catch (err) {
    dwarn("[settings-dock] apply failed:", err);
    return { pendingSecond: false };
  }
}
function teardownSettingsDock() {
  for (const gear of Array.from(document.querySelectorAll(`button[${GEAR_ATTR}="secondary"]`))) {
    gear.remove();
  }
  removeEmptySecondaryDocks();
  for (const gear of getMainGears()) {
    gear.classList.remove(GEAR_HIDDEN_CLASS);
  }
  refreshMainDockEmptyState();
  try {
    document.getElementById(STYLE_ID2)?.remove();
  } catch {}
}
var STYLE_ID2 = "sidebar-ux-settings-dock-styles", TAB_LIST_BOTTOM_CLASS = "sidebar-ux-tab-list-bottom", GEAR_ATTR = "data-canvas-settings-gear", GEAR_HIDDEN_CLASS = "sidebar-ux-options-hidden", DOCK_EMPTY_CLASS = "sidebar-ux-dock-empty", START_ATTR = "data-canvas-os-start", FALLBACK_GEAR_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>', SETTINGS_DOCK_CSS;
var init_settings_dock = __esm(() => {
  init_log();
  init_main_mirror_drawer();
  init_secondary();
  init_main_renderer();
  init_store();
  SETTINGS_DOCK_CSS = `
  .sidebar-ux-tab-list button[data-canvas-settings-gear] {
    width: 100%;
    height: 48px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    padding: 0;
    box-sizing: border-box;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--lumiverse-text-muted);
    cursor: pointer;
    transition: all 0.2s ease;
  }
  .sidebar-ux-tab-list button[data-canvas-settings-gear]:hover {
    background: var(--lumiverse-primary-015);
    color: var(--lumiverse-text);
  }
  .sidebar-ux-tab-list button[data-canvas-settings-gear]:focus-visible {
    outline: 2px solid var(--lumiverse-primary);
    outline-offset: -2px;
    border-radius: 8px;
  }
  .sidebar-ux-tab-list button[data-canvas-settings-gear] > svg {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
  }
  /* Horizontal strips: square, same size as tab buttons (the base width:100%
     would stretch the flex row). */
  [data-strip-axis="horizontal"] .sidebar-ux-tab-list button[data-canvas-settings-gear] {
    width: 48px !important;
    height: 48px !important;
    min-width: 48px !important;
  }
  /* Literal-side exclusion (main drawer gear is renderer-owned). */
  button[${GEAR_ATTR}].sidebar-ux-options-hidden,
  button[data-mirror-key="${SETTINGS_MIRROR_KEY}"].sidebar-ux-options-hidden {
    display: none !important;
  }
  /* A bottom dock whose only children are hidden must not paint its divider. */
  .sidebar-ux-tab-list-bottom.sidebar-ux-dock-empty {
    display: none !important;
  }
`;
});

// src/os/start-menu-styles.ts
function injectStartMenuStyles() {
  injectStyles(START_MENU_STYLE_ID, START_MENU_CSS);
}
var START_MENU_STYLE_ID = "canvas-os-start-menu-styles", START_MENU_CSS;
var init_start_menu_styles = __esm(() => {
  init_styles();
  START_MENU_CSS = `
  .canvas-os-start-menu {
    --csm-row-h: 40px;
    --csm-tile: 28px;
    --csm-status-w: calc(58px * var(--lumiverse-font-scale, 1));

    position: fixed; /* left/top/visibility inline (layout px, /uiScale contract) */
    z-index: 2147483600;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    width: min(320px, calc((100vw - 16px) / var(--lumiverse-ui-scale, 1)));
    max-height: calc(min(60vh, 420px) / var(--lumiverse-ui-scale, 1));
    overflow: hidden;
    padding: 4px;
    background: ${TAB_STRIP_BACKGROUND};
    border: 1px solid var(--lumiverse-border);
    border-radius: 10px;
    /* Softened, contained cast (user report 2026-09-16: "too intense,
       elongated at one vertical end"). The negative spread keeps the blur
       from smearing along the anchored edge; the direction mirror below is
       preserved. Deliberate deviation from the context-menu chassis stack
       (which has no spread). */
    box-shadow: 0 8px 24px -6px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.04);
    color: var(--lumiverse-text);
    font-family: inherit;
    font-size: calc(12.5px * var(--lumiverse-font-scale, 1));
  }

  /* Upward menus (bottom taskbar / Start dock): mirror the shadow's Y offset.
     The base down-cast shadow paints over the strip the menu opens from; the
     upward variant throws it away from the anchor instead (live report
     2026-09-16). Direction is stamped in JS (data-open-upward); the values
     mirror the base rule (same softened/contained stack). */
  .canvas-os-start-menu[data-open-upward] {
    box-shadow: 0 -8px 24px -6px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.04);
  }

  /* Glass — the context-menu recipe, coarse-pointer gated; derives from the
     same surface token as the base. */
  @media not (pointer: coarse) {
    body[data-glass] .canvas-os-start-menu {
      background: color-mix(in srgb, ${TAB_STRIP_BACKGROUND} 80%, transparent);
      backdrop-filter: blur(var(--lcs-glass-blur, 8px));
    }
  }

  /* ── Header ──────────────────────────────────────────────────────────── */
  .canvas-os-start-menu__header {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-shrink: 0;
    height: 30px;
    padding: 0 9px;
  }
  /* Decorative chrome (brand + title) wrapped so the manage toggle stays a
     reachable control: the wrapper carries the aria-hidden, not the row. */
  .canvas-os-start-menu__header-chrome {
    display: flex;
    align-items: center;
    gap: 7px;
    flex: 1;
    min-width: 0;
  }
  .canvas-os-start-menu__brand {
    display: flex;
    width: 14px;
    height: 14px;
    color: var(--lumiverse-text-muted);
  }
  .canvas-os-start-menu__brand svg { width: 14px; height: 14px; display: block; }
  .canvas-os-start-menu__title {
    flex: 1;
    min-width: 0;
    font-size: calc(12.5px * var(--lumiverse-font-scale, 1));
    font-weight: 600;
    color: var(--lumiverse-text-muted);
  }
  /* Manage (eye) toggle — left of the count. A real button (the header is
     no longer wholesale aria-hidden): visible hover/focus, pressed state. */
  .canvas-os-start-menu__manage {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--lumiverse-text-muted);
    cursor: pointer;
  }
  .canvas-os-start-menu__manage:hover {
    color: var(--lumiverse-text);
    background: var(--lumiverse-bg-hover);
  }
  .canvas-os-start-menu__manage.manage-on {
    color: var(--lumiverse-primary);
    background: var(--lumiverse-primary-015, rgba(74, 158, 255, 0.15));
  }
  .canvas-os-start-menu__count {
    flex-shrink: 0;
    font-size: calc(11px * var(--lumiverse-font-scale, 1));
    color: var(--lumiverse-text-muted);
    font-variant-numeric: tabular-nums;
  }

  /* ── Manage mode rows (LUMI-16a) ─────────────────────────────── */
  .canvas-os-start-menu__item--manage {
    /* Checkbox rows read as form controls, not launch targets: drop the
       hover verb (the checkbox carries the action) and keep the row at its
       natural height so the checkbox column lines up. */
    padding-right: 8px;
  }
  /* Eye-hidden row: dimmed — the Configure Tabs .row-hidden precedent
     (blend into the surface, keep the cue). */
  .canvas-os-start-menu__item.row-hidden {
    opacity: 0.55;
  }
  /* Visibility checkbox — checked = visible (Configure semantics). */
  .canvas-os-start-menu__check {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    margin: 0 2px 0 6px;
    accent-color: var(--lumiverse-primary);
    cursor: pointer;
  }
  .canvas-os-start-menu__check:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  /* ── Divider — context-menu token parity ─────────────────────────────── */
  .canvas-os-start-menu__divider {
    flex-shrink: 0;
    height: 1px;
    margin: 4px 8px;
    background: var(--lumiverse-border);
  }

  /* ── List ────────────────────────────────────────────────────────────── */
  .canvas-os-start-menu__list {
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  /* ── Item — context-menu geometry (vertical padding 6px fits the tile) ── */
  button.canvas-os-start-menu__item {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: var(--csm-row-h);
    padding: 6px 12px;
    border: none;
    border-radius: 6px;
    background: none;
    color: var(--lumiverse-text);
    font-family: inherit;
    font-size: calc(12.5px * var(--lumiverse-font-scale, 1));
    text-align: left;
    cursor: pointer;
    transition: background 120ms ease, color 120ms ease;
  }
  button.canvas-os-start-menu__item:hover {
    background: var(--lumiverse-bg-hover, rgba(255, 255, 255, 0.06));
  }
  button.canvas-os-start-menu__item:active {
    background: var(--lumiverse-primary-020);
  }
  button.canvas-os-start-menu__item:focus-visible {
    outline: 2px solid var(--lumiverse-primary);
    outline-offset: -2px;
    background: var(--lumiverse-bg-hover, rgba(255, 255, 255, 0.06));
  }

  /* State rail — running windows pin to the rail. */
  .canvas-os-start-menu__rail {
    flex-shrink: 0;
    width: 3px;
    height: 16px;
    border-radius: 999px;
    background: transparent;
    transition: background 120ms ease;
  }
  .canvas-os-start-menu__item[data-os-state='open'] .canvas-os-start-menu__rail {
    background: var(--lumiverse-primary);
  }
  .canvas-os-start-menu__item[data-os-state='minimized'] .canvas-os-start-menu__rail {
    background: var(--lumiverse-text-muted);
  }

  /* Icon tile — a container, never a state channel at rest. */
  .canvas-os-start-menu__tile {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    width: var(--csm-tile);
    height: var(--csm-tile);
    overflow: hidden;
    border-radius: 6px;
    background: transparent;
    color: var(--lumiverse-text-muted);
    transition: background 120ms ease, color 120ms ease, box-shadow 120ms ease;
  }
  .canvas-os-start-menu__tile > svg,
  .canvas-os-start-menu__tile > img {
    width: 16px;
    height: 16px;
    display: block;
  }
  .canvas-os-start-menu__tile > img { border-radius: 3px; object-fit: contain; }
  .canvas-os-start-menu__item[data-os-state='open'] .canvas-os-start-menu__tile {
    background: var(--lumiverse-primary-010, var(--lumiverse-primary-015));
    color: var(--lumiverse-primary);
  }
  .canvas-os-start-menu__item[data-os-state='closed'] .canvas-os-start-menu__tile {
    box-shadow: inset 0 0 0 1px var(--lumiverse-border-hover);
    color: var(--lumiverse-text-dim, var(--lumiverse-text-muted));
  }
  .canvas-os-start-menu__item:hover .canvas-os-start-menu__tile {
    background: var(--lumiverse-bg-hover, rgba(255, 255, 255, 0.06));
    color: var(--lumiverse-text);
  }
  .canvas-os-start-menu__tile--monogram {
    font-size: calc(12px * var(--lumiverse-font-scale, 1));
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  /* Label */
  .canvas-os-start-menu__label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Status slot — mark at rest, action verb on hover/focus (opacity only).
     Closed entries have no mark node at all; the slot is just the verb's home. */
  .canvas-os-start-menu__status {
    position: relative;
    flex-shrink: 0;
    width: var(--csm-status-w);
    height: 18px;
    overflow: hidden;
  }
  .canvas-os-start-menu__mark,
  .canvas-os-start-menu__verb {
    position: absolute;
    right: 4px;
    top: 50%;
    transform: translateY(-50%);
    transition: opacity 150ms ease;
  }
  .canvas-os-start-menu__mark {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    color: var(--lumiverse-text-muted);
  }
  .canvas-os-start-menu__mark > svg { width: 18px; height: 18px; display: block; }
  .canvas-os-start-menu__item[data-os-state='open'] .canvas-os-start-menu__mark {
    color: var(--lumiverse-primary);
  }
  .canvas-os-start-menu__item[data-os-state='minimized'] .canvas-os-start-menu__mark {
    color: var(--lumiverse-text-muted);
  }
  .canvas-os-start-menu__verb {
    opacity: 0;
    color: var(--lumiverse-text-muted);
    font-size: calc(10.5px * var(--lumiverse-font-scale, 1));
    font-weight: 600;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }
  .canvas-os-start-menu__item[data-os-state='open'] .canvas-os-start-menu__verb {
    color: var(--lumiverse-primary-text, var(--lumiverse-primary));
  }
  .canvas-os-start-menu__item:hover .canvas-os-start-menu__mark,
  .canvas-os-start-menu__item:focus-visible .canvas-os-start-menu__mark {
    opacity: 0;
  }
  .canvas-os-start-menu__item:hover .canvas-os-start-menu__verb,
  .canvas-os-start-menu__item:focus-visible .canvas-os-start-menu__verb {
    opacity: 1;
  }

  /* ── Empty state ─────────────────────────────────────────────────────── */
  .canvas-os-start-menu__empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 20px 12px 22px;
    text-align: center;
  }
  .canvas-os-start-menu__empty-glyph {
    display: flex;
    width: 24px;
    height: 24px;
    color: var(--lumiverse-text-dim, var(--lumiverse-text-muted));
  }
  .canvas-os-start-menu__empty-glyph svg { width: 24px; height: 24px; }
  .canvas-os-start-menu__empty-title {
    font-size: calc(12.5px * var(--lumiverse-font-scale, 1));
    font-weight: 600;
    color: var(--lumiverse-text);
  }
  .canvas-os-start-menu__empty-hint {
    font-size: calc(11px * var(--lumiverse-font-scale, 1));
    color: var(--lumiverse-text-muted);
  }

  /* ── Touch ───────────────────────────────────────────────────────────── */
  @media (pointer: coarse) {
    .canvas-os-start-menu { --csm-row-h: 46px; --csm-status-w: 18px; }
    .canvas-os-start-menu__verb { display: none; }
  }

  /* Reduced motion — WAAPI handles open/close in JS. */
  @media (prefers-reduced-motion: reduce) {
    .canvas-os-start-menu__item,
    .canvas-os-start-menu__rail,
    .canvas-os-start-menu__tile,
    .canvas-os-start-menu__mark,
    .canvas-os-start-menu__verb { transition: none; }
  }

  /* Forced colors — outline focus survives; the closed tile's inset shadow does not. */
  @media (forced-colors: active) {
    button.canvas-os-start-menu__item:focus-visible {
      outline: 2px solid ButtonBorder;
      outline-offset: -2px;
    }
    .canvas-os-start-menu__item[data-os-state='closed'] .canvas-os-start-menu__tile {
      box-shadow: none;
      border: 1px solid ButtonBorder;
    }
  }
`;
});

// src/os/start-menu-motion.ts
function getUiScale() {
  if (typeof document === "undefined" || !document.documentElement)
    return 1;
  if (typeof getComputedStyle !== "function")
    return 1;
  try {
    const raw = getComputedStyle(document.documentElement).getPropertyValue("--lumiverse-ui-scale");
    const n = parseFloat(raw);
    return Number.isFinite(n) && n > 0 ? n : 1;
  } catch {
    return 1;
  }
}
function computeGrowthOrigin(button, menu, uiScale = 1) {
  const s = Number.isFinite(uiScale) && uiScale > 0 ? uiScale : 1;
  return {
    x: (button.left + button.width / 2 - menu.left) / s,
    y: (button.top + button.height / 2 - menu.top) / s
  };
}
function canAnimateMenu(menu) {
  return typeof menu.animate === "function";
}
function captureMenuVisualState(menu) {
  const settled = { opacity: "1", transform: "scale(1)" };
  if (typeof getComputedStyle !== "function")
    return settled;
  try {
    const cs = getComputedStyle(menu);
    return {
      opacity: cs.opacity || "1",
      transform: cs.transform && cs.transform !== "none" ? cs.transform : "scale(1)"
    };
  } catch {
    return settled;
  }
}
function playMenuIn(menu, origin) {
  if (!canAnimateMenu(menu) || prefersReducedMotion())
    return null;
  menu.style.transformOrigin = `${origin.x}px ${origin.y}px`;
  return menu.animate([
    { opacity: 0, transform: `scale(${START_MENU_SCALE})` },
    { opacity: 1, transform: "scale(1)" }
  ], { duration: START_MENU_OPEN_MS, easing: START_MENU_EASE_OUT, fill: "both" });
}
function playMenuOut(menu, origin, from, onDone) {
  if (!canAnimateMenu(menu) || prefersReducedMotion()) {
    onDone();
    return null;
  }
  menu.style.transformOrigin = `${origin.x}px ${origin.y}px`;
  let finished = false;
  let timer = null;
  let anim = null;
  const finish = () => {
    if (finished)
      return;
    finished = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    onDone();
  };
  timer = setTimeout(finish, CLOSE_FALLBACK_MS);
  anim = menu.animate([
    { opacity: from.opacity, transform: from.transform },
    { opacity: 0, transform: `scale(${START_MENU_SCALE})` }
  ], { duration: START_MENU_CLOSE_MS, easing: START_MENU_EASE_IN, fill: "both" });
  anim.onfinish = () => {
    anim.onfinish = null;
    finish();
  };
  anim.oncancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  return anim;
}
var START_MENU_OPEN_MS = 150, START_MENU_CLOSE_MS = 120, START_MENU_SCALE = 0.92, START_MENU_EASE_OUT = "cubic-bezier(0.215, 0.61, 0.355, 1)", START_MENU_EASE_IN = "cubic-bezier(0.4, 0, 1, 1)", CLOSE_FALLBACK_MS;
var init_start_menu_motion = __esm(() => {
  CLOSE_FALLBACK_MS = START_MENU_CLOSE_MS + 100;
});

// src/os/start-menu.ts
function isPlaceholderIcon(svg) {
  return svg.classList.contains("lucide-puzzle") || svg.classList.contains("canvas-puzzle");
}
function extractButtonIcon(root) {
  if (!root || typeof root.querySelector !== "function")
    return {};
  const svg = root.querySelector("svg");
  if (svg && !isPlaceholderIcon(svg))
    return { svg: svg.outerHTML };
  const url = root.querySelector("img")?.getAttribute("src") ?? undefined;
  return url ? { url } : {};
}
function builtinBaseId(liveId) {
  return liveId.replace(/:\d+$/, "");
}
function entryMonogram(title) {
  const first = Array.from(title.trim())[0];
  return first ? first.toUpperCase() : "?";
}
function resolveEntryIcon(tab, liveId) {
  const dom = extractButtonIcon(tab?.root);
  if (dom.svg)
    return { svg: dom.svg };
  if (dom.url)
    return { url: dom.url };
  if (tab?.iconSvg)
    return { svg: tab.iconSvg };
  if (tab?.iconUrl)
    return { url: tab.iconUrl };
  const builtin = BUILTIN_ICON_SVGS[builtinBaseId(liveId)];
  return builtin ? { svg: builtin } : {};
}
function deriveStartMenuEntries(model, resolve, tabs = getDrawerTabs(), opts = {}) {
  const manageMode = opts.manageMode ?? false;
  const tabsById = new Map(tabs.map((t) => [t.id, t]));
  const seen = new Set;
  const out = [];
  for (const side of ["primary", "secondary"]) {
    const keys = side === "primary" ? model.primary : model.secondary;
    const activeKey = model.active[side];
    for (const key of keys) {
      const liveId = resolve(key);
      if (!liveId || seen.has(liveId))
        continue;
      seen.add(liveId);
      const isMenuHidden = model.menuHidden.includes(key);
      if (isMenuHidden && !manageMode)
        continue;
      const state = model.closed.includes(key) ? "closed" : key === activeKey ? "open" : "minimized";
      const tab = tabsById.get(liveId);
      const icon = resolveEntryIcon(tab, liveId);
      const coreId = parseBuiltinKey(key);
      out.push({
        liveId,
        side,
        title: tab?.title ?? key,
        iconSvg: icon.svg,
        iconUrl: icon.url,
        state,
        menuHidden: isMenuHidden,
        key,
        locked: coreId !== null && isCoreTabId(coreId)
      });
    }
  }
  out.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) || a.liveId.localeCompare(b.liveId));
  return out;
}
function createMenuEntry(entry, targetSide) {
  const item = document.createElement("button");
  item.type = "button";
  item.className = "canvas-os-start-menu__item";
  item.setAttribute("role", "menuitem");
  item.setAttribute("data-os-state", entry.state);
  item.setAttribute("aria-label", `${entry.title} — ${STATE_LABEL[entry.state]}`);
  const rail = document.createElement("span");
  rail.className = "canvas-os-start-menu__rail";
  rail.setAttribute("aria-hidden", "true");
  const tile = document.createElement("span");
  tile.className = "canvas-os-start-menu__tile";
  tile.setAttribute("aria-hidden", "true");
  renderEntryIcon(tile, entry);
  const label = document.createElement("span");
  label.className = "canvas-os-start-menu__label";
  label.textContent = entry.title;
  const status = document.createElement("span");
  status.className = "canvas-os-start-menu__status";
  status.setAttribute("aria-hidden", "true");
  const markSvg = STATE_MARK_SVG[entry.state];
  if (markSvg) {
    const mark = document.createElement("span");
    mark.className = "canvas-os-start-menu__mark";
    mark.innerHTML = markSvg;
    status.appendChild(mark);
  }
  const verb = document.createElement("span");
  verb.className = "canvas-os-start-menu__verb";
  verb.textContent = STATE_VERB[entry.state];
  status.appendChild(verb);
  item.append(rail, tile, label, status);
  item.addEventListener("click", () => {
    hideStartMenu();
    openWindowInDrawerByLiveId(entry.liveId, targetSide);
  });
  return item;
}
function createManageRow(entry, targetSide, onMenuHiddenChange) {
  const row = createMenuEntry(entry, targetSide);
  row.classList.add("canvas-os-start-menu__item--manage");
  if (entry.menuHidden)
    row.classList.add("row-hidden");
  const coreUnlocked = !!getSettings().coreTabsHidden;
  const isLocked = entry.locked && !coreUnlocked;
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = "canvas-os-start-menu__check";
  checkbox.checked = !entry.menuHidden;
  checkbox.disabled = isLocked;
  checkbox.title = isLocked ? "Cannot hide this panel" : entry.menuHidden ? "Show panel" : "Hide panel";
  checkbox.setAttribute("aria-label", `${entry.title} — ${checkbox.title}`);
  checkbox.addEventListener("click", (ev) => ev.stopPropagation());
  checkbox.addEventListener("change", () => {
    dispatchBatch([{ t: "setMenuHidden", key: entry.key, hidden: !checkbox.checked }]);
    const nowMenuHidden = !checkbox.checked;
    entry.menuHidden = nowMenuHidden;
    row.classList.toggle("row-hidden", nowMenuHidden);
    onMenuHiddenChange?.(nowMenuHidden);
  });
  row.appendChild(checkbox);
  return row;
}
function renderEntryIcon(tile, entry) {
  if (entry.iconSvg) {
    tile.innerHTML = entry.iconSvg;
    return;
  }
  if (entry.iconUrl) {
    const img = document.createElement("img");
    img.src = entry.iconUrl;
    img.alt = "";
    img.width = 16;
    img.height = 16;
    tile.appendChild(img);
    return;
  }
  tile.textContent = entryMonogram(entry.title);
  tile.classList.add("canvas-os-start-menu__tile--monogram");
}
function countLine(count, hiddenCount, manageMode) {
  const panels = count === 1 ? "1 panel" : `${count} panels`;
  return manageMode ? `${panels} · ${hiddenCount === 1 ? "1 hidden" : `${hiddenCount} hidden`}` : panels;
}
function createHeader(count, hiddenCount, manageMode) {
  const header = document.createElement("div");
  header.className = "canvas-os-start-menu__header";
  header.setAttribute("role", "presentation");
  const chrome = document.createElement("span");
  chrome.className = "canvas-os-start-menu__header-chrome";
  chrome.setAttribute("aria-hidden", "true");
  const brand = document.createElement("span");
  brand.className = "canvas-os-start-menu__brand";
  brand.innerHTML = START_GLYPH_SVG;
  const title = document.createElement("span");
  title.className = "canvas-os-start-menu__title";
  title.textContent = "Start";
  chrome.append(brand, title);
  const manageBtn = document.createElement("button");
  manageBtn.type = "button";
  manageBtn.className = `canvas-os-start-menu__manage${manageMode ? " manage-on" : ""}`;
  manageBtn.innerHTML = MANAGE_EYE_SVG;
  manageBtn.setAttribute("aria-pressed", manageMode ? "true" : "false");
  const manageLabel = manageMode ? "Done managing panels" : "Manage panels";
  manageBtn.setAttribute("aria-label", manageLabel);
  manageBtn.title = manageLabel;
  const countEl = document.createElement("span");
  countEl.className = "canvas-os-start-menu__count";
  countEl.setAttribute("aria-hidden", "true");
  countEl.textContent = countLine(count, hiddenCount, manageMode);
  header.append(chrome, manageBtn, countEl);
  return header;
}
function createEmptyState() {
  const empty = document.createElement("div");
  empty.className = "canvas-os-start-menu__empty";
  empty.setAttribute("role", "presentation");
  const glyph = document.createElement("span");
  glyph.className = "canvas-os-start-menu__empty-glyph";
  glyph.setAttribute("aria-hidden", "true");
  glyph.innerHTML = START_GLYPH_SVG;
  const title = document.createElement("span");
  title.className = "canvas-os-start-menu__empty-title";
  title.textContent = "No windows";
  const hint = document.createElement("span");
  hint.className = "canvas-os-start-menu__empty-hint";
  hint.textContent = "Open a tab to add a window here";
  empty.append(glyph, title, hint);
  return empty;
}
function buildMenu(targetSide) {
  const host = getHost();
  const model = getModel();
  if (!host || !model)
    return null;
  const resolve = (key) => host.resolve(key);
  const entries = deriveStartMenuEntries(model, resolve, getDrawerTabs(), {
    manageMode: _manageMode
  });
  injectStartMenuStyles();
  const menu = document.createElement("div");
  menu.id = MENU_ID;
  menu.className = "canvas-os-start-menu";
  if (_manageMode)
    menu.setAttribute("data-manage-mode", "true");
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Start menu");
  if (entries.length === 0) {
    menu.appendChild(createEmptyState());
    return menu;
  }
  const header = createHeader(entries.length, entries.filter((e) => e.menuHidden).length, _manageMode);
  const manageBtn = header.querySelector("button.canvas-os-start-menu__manage");
  manageBtn?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    toggleManageMode(targetSide);
  });
  const countEl = header.querySelector("span.canvas-os-start-menu__count");
  const refreshCount = () => {
    if (!countEl)
      return;
    countEl.textContent = countLine(entries.length, entries.filter((e) => e.menuHidden).length, _manageMode);
  };
  menu.appendChild(header);
  const divider = document.createElement("div");
  divider.className = "canvas-os-start-menu__divider";
  divider.setAttribute("role", "separator");
  menu.appendChild(divider);
  const list = document.createElement("div");
  list.className = "canvas-os-start-menu__list";
  list.setAttribute("role", "presentation");
  for (const entry of entries) {
    list.appendChild(_manageMode ? createManageRow(entry, targetSide, refreshCount) : createMenuEntry(entry, targetSide));
  }
  menu.appendChild(list);
  return menu;
}
function toggleManageMode(targetSide) {
  _manageMode = !_manageMode;
  const menu = _menu;
  if (!menu || !_menuButton?.isConnected)
    return;
  const next = buildMenu(targetSide);
  if (!next)
    return;
  menu.className = next.className;
  for (const attr of ["data-manage-mode"]) {
    const v = next.getAttribute(attr);
    if (v === null)
      menu.removeAttribute(attr);
    else
      menu.setAttribute(attr, v);
  }
  for (const child of Array.from(menu.children))
    child.remove();
  for (const child of Array.from(next.children))
    menu.appendChild(child);
  dlog("[os] start menu manage toggle", { manage: _manageMode });
}
function cancelMenuRaf() {
  if (_menuRaf) {
    cancelAnimationFrame(_menuRaf);
    _menuRaf = 0;
  }
}
function cancelClosing() {
  if (!_closing)
    return;
  const { menu, anim } = _closing;
  _closing = null;
  if (anim) {
    anim.onfinish = null;
    anim.cancel();
  }
  menu.remove();
}
function isVerticalSidesStrip(button) {
  const anyBtn = button;
  const pinHost = anyBtn.closest?.(".sidebar-ux-tab-list-pin-host");
  if (pinHost) {
    return pinHost.getAttribute("data-strip-axis") !== "horizontal";
  }
  const wrapper = anyBtn.closest?.(".sidebar-ux-secondary-wrapper");
  if (wrapper) {
    if (wrapper === getSecondaryWrapper())
      return true;
  }
  const main = getMainWrapper();
  if (!main)
    return false;
  if (main.contains(button)) {
    const axis = main.querySelector("[data-strip-axis]")?.getAttribute("data-strip-axis");
    return axis !== "horizontal";
  }
  return false;
}
function drawerScreenSide(side) {
  if (side === "secondary") {
    if (!isSecondarySidebarOpen() || !getSecondaryWrapper())
      return null;
    return getMainDrawerSide() === "left" ? "right" : "left";
  }
  return getMainDrawerSide();
}
function reconcileStartMenuPresence() {
  if (_menu && (!_menuButton || !_menuButton.isConnected)) {
    hideStartMenu({ immediate: true });
  }
}
function openStartMenu(side, button) {
  if (_menuOpenFor === side && _menuButton?.isConnected) {
    hideStartMenu();
    return;
  }
  hideStartMenu({ immediate: true });
  _manageMode = false;
  const menu = buildMenu(side);
  if (!menu)
    return;
  document.body.appendChild(menu);
  _menu = menu;
  _menuOpenFor = side;
  _menuButton = button;
  _menuRevealed = false;
  button.setAttribute("aria-expanded", "true");
  const rect = button.getBoundingClientRect();
  menu.style.visibility = "hidden";
  cancelMenuRaf();
  _menuRaf = requestAnimationFrame(() => {
    _menuRaf = 0;
    if (_menu !== menu)
      return;
    const mRect = menu.getBoundingClientRect();
    const uiScale = getUiScale();
    const openUpward = rect.bottom > window.innerHeight / 2;
    menu.toggleAttribute("data-open-upward", openUpward);
    const screenSide = drawerScreenSide(side);
    const inSides = isStartAtStripTop() || isVerticalSidesStrip(button);
    const preferredLeft = inSides ? screenSide === "right" ? rect.left - mRect.width - 8 : rect.right + 8 : rect.left;
    const renderedLeft = Math.max(8, Math.min(preferredLeft, window.innerWidth - mRect.width - 8));
    const renderedTop = inSides ? isStartAtStripTop() ? 8 : Math.max(8, window.innerHeight - mRect.height - 8) : Math.max(8, Math.min(openUpward ? rect.top - mRect.height - 8 : rect.bottom + 8, window.innerHeight - mRect.height - 8));
    menu.style.left = `${renderedLeft / uiScale}px`;
    menu.style.top = `${renderedTop / uiScale}px`;
    const placedRect = menu.getBoundingClientRect();
    menu.style.visibility = "";
    _menuRevealed = true;
    _menuAnim = playMenuIn(menu, computeGrowthOrigin(rect, placedRect, uiScale));
    menu.querySelector('[role="menuitem"]')?.focus();
  });
  attachMenuDismiss();
  dlog("[os] start menu open", { side });
}
function hideStartMenu(opts) {
  _unsubDocListeners?.();
  _unsubDocListeners = null;
  for (const btn of document.querySelectorAll(`button[${START_ATTR2}]`)) {
    btn.setAttribute("aria-expanded", "false");
  }
  const menu = _menu;
  const button = _menuButton;
  const revealed = _menuRevealed;
  const side = _menuOpenFor;
  _menu = null;
  _menuOpenFor = null;
  _menuButton = null;
  _menuRevealed = false;
  _manageMode = false;
  cancelMenuRaf();
  const active = document.activeElement;
  if (menu && active && menu.contains(active)) {
    if (button?.isConnected)
      button.focus();
    else
      active.blur();
  }
  const animatable = menu !== null && canAnimateMenu(menu) && !prefersReducedMotion();
  if (!menu || opts?.immediate || !animatable || !revealed || !button || !button.isConnected) {
    _menuAnim?.cancel();
    _menuAnim = null;
    menu?.remove();
    cancelClosing();
    if (menu)
      dlog("[os] start menu close", { side, immediate: true });
    return;
  }
  const from = captureMenuVisualState(menu);
  _menuAnim?.cancel();
  _menuAnim = null;
  const origin = computeGrowthOrigin(button.getBoundingClientRect(), menu.getBoundingClientRect(), getUiScale());
  menu.style.pointerEvents = "none";
  const anim = playMenuOut(menu, origin, from, () => {
    menu.remove();
    if (_closing?.menu === menu)
      _closing = null;
  });
  if (anim)
    _closing = { menu, anim };
  dlog("[os] start menu close", { side, immediate: false });
}
function attachMenuDismiss() {
  const onDocMousedown = (ev) => {
    const target = ev.target;
    if (!(target instanceof Element))
      return;
    if (_menu?.contains(target))
      return;
    if (target.closest(`button[${START_ATTR2}]`))
      return;
    hideStartMenu();
  };
  const onKey = (ev) => {
    if (ev.key === "Tab") {
      hideStartMenu();
      return;
    }
    if (ev.key === "Escape") {
      ev.preventDefault();
      hideStartMenu();
      return;
    }
    if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp")
      return;
    if (!_menu)
      return;
    const items = Array.from(_menu.querySelectorAll('[role="menuitem"]'));
    if (items.length === 0)
      return;
    const idx = items.indexOf(document.activeElement);
    ev.preventDefault();
    const dir = ev.key === "ArrowDown" ? 1 : -1;
    const next = idx === -1 ? items[0] : items[(idx + dir + items.length) % items.length];
    next.focus();
  };
  const onViewportResize = () => {
    hideStartMenu({ immediate: true });
  };
  document.addEventListener("mousedown", onDocMousedown, true);
  document.addEventListener("keydown", onKey, true);
  window.addEventListener("resize", onViewportResize);
  window.visualViewport?.addEventListener("resize", onViewportResize);
  _unsubDocListeners = () => {
    document.removeEventListener("mousedown", onDocMousedown, true);
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", onViewportResize);
    window.visualViewport?.removeEventListener("resize", onViewportResize);
  };
}
function startButtonHtml() {
  return `<button type="button" ${START_ATTR2}="1" aria-label="Start" title="Start" aria-haspopup="menu" aria-expanded="false">${START_GLYPH_SVG}</button>`;
}
function isStartAtStripTop() {
  return isStartAtStripTopGate();
}
async function ensureStartButtonForSide(side) {
  const list = side === "primary" ? await getMainMirrorList() : getSecondaryTabList();
  if (!list)
    return;
  let btn = list.querySelector(`button[${START_ATTR2}]`);
  if (btn && !btn.isConnected)
    btn = null;
  if (!btn) {
    const template = document.createElement("template");
    template.innerHTML = startButtonHtml().trim();
    btn = template.content.firstElementChild;
  }
  btn.setAttribute(START_SIDE_ATTR, side);
  const atStripTop = isStartAtStripTop();
  if (!atStripTop) {
    list.querySelector(`:scope > .${START_STRIP_TOP_DIVIDER_CLASS}`)?.remove();
  }
  if (atStripTop) {
    let divider = list.querySelector(`:scope > .${START_STRIP_TOP_DIVIDER_CLASS}`);
    if (!divider) {
      divider = document.createElement("div");
      divider.className = START_STRIP_TOP_DIVIDER_CLASS;
    }
    if (btn.parentElement !== list || btn.previousElementSibling !== null) {
      list.insertBefore(btn, list.firstElementChild);
    }
    if (divider.parentElement !== list || divider.previousElementSibling !== btn) {
      list.insertBefore(divider, btn.nextElementSibling);
    }
    if (side === "secondary") {
      const dock = list.querySelector(`:scope > .${SECONDARY_START_DOCK_CLASS}`);
      if (dock && !dock.firstElementChild)
        dock.remove();
    }
  } else if (side === "primary") {
    const dock = list.querySelector(`.${TAB_LIST_BOTTOM_CLASS2}`);
    if (dock) {
      if (btn.parentElement !== dock)
        dock.appendChild(btn);
    } else if (!btn.parentElement) {
      list.appendChild(btn);
    }
  } else {
    let dock = list.querySelector(`:scope > .${SECONDARY_START_DOCK_CLASS}`);
    if (!dock) {
      dock = document.createElement("div");
      dock.className = `${TAB_LIST_BOTTOM_CLASS2} ${SECONDARY_START_DOCK_CLASS}`;
      list.appendChild(dock);
    }
    if (btn.parentElement !== dock)
      dock.appendChild(btn);
    if (dock.nextElementSibling)
      list.appendChild(dock);
  }
  btn.style.removeProperty("order");
  if (!btn.dataset.wired) {
    btn.dataset.wired = "1";
    btn.addEventListener("click", () => openStartMenu(side, btn));
  }
}
async function getMainMirrorList() {
  const m = await Promise.resolve().then(() => (init_main_mirror_drawer(), {}));
  return getMainMirrorTabList();
}
function removeStartChromeForSide(side) {
  for (const btn of Array.from(document.querySelectorAll(`button[${START_ATTR2}][${START_SIDE_ATTR}="${side}"]`))) {
    btn.remove();
  }
  if (side === "secondary") {
    for (const dock of Array.from(document.querySelectorAll(`.${SECONDARY_START_DOCK_CLASS}`))) {
      if (!dock.firstElementChild)
        dock.remove();
    }
  }
  for (const divider of Array.from(document.querySelectorAll(`.${START_STRIP_TOP_DIVIDER_CLASS}`))) {
    const list = divider.parentElement;
    if (!list)
      continue;
    if (!list.querySelector(`button[${START_ATTR2}][${START_SIDE_ATTR}="${side}"]`)) {
      divider.remove();
    }
  }
  if (_menuOpenFor === side)
    hideStartMenu({ immediate: true });
}
function reconcileStartChrome() {
  scheduleEnsureButtons();
}
function scheduleEnsureButtons() {
  if (_buttonRaf)
    return;
  _buttonRaf = requestAnimationFrame(async () => {
    _buttonRaf = 0;
    reconcileStartMenuPresence();
    if (!isOsModeEnabled())
      return;
    const resolved = resolveChromeSides(getSettings().startButtonLocation, getMainDrawerSide(), !!getSettings().secondSidebarEnabled);
    if (resolved.main)
      await ensureStartButtonForSide("primary");
    else
      removeStartChromeForSide("primary");
    if (resolved.second)
      await ensureStartButtonForSide("secondary");
    else
      removeStartChromeForSide("secondary");
    Promise.resolve().then(() => (init_settings_dock(), {})).then((m) => refreshMainDockEmptyState()).catch(() => {});
  });
}
function installShellCreatedListener() {
  if (typeof window === "undefined" || _onShellCreated !== null)
    return;
  _onShellCreated = () => scheduleEnsureButtons();
  window.addEventListener(DRAWER_SHELL_CREATED_EVENT, _onShellCreated);
}
function removeShellCreatedListener() {
  if (_onShellCreated && typeof window !== "undefined") {
    window.removeEventListener(DRAWER_SHELL_CREATED_EVENT, _onShellCreated);
  }
  _onShellCreated = null;
}
function mountStartMenu() {
  if (!isOsModeEnabled())
    return;
  installShellCreatedListener();
  scheduleEnsureButtons();
  Promise.resolve().then(() => (init_cleanup(), {})).then((m) => registerCleanup(teardownStartMenu));
  dlog("[os] start menu chrome mounted");
}
function applyStartButtonLocationChange() {
  if (!isOsModeEnabled())
    return;
  scheduleEnsureButtons();
}
function teardownStartMenu() {
  removeShellCreatedListener();
  if (_buttonRaf) {
    cancelAnimationFrame(_buttonRaf);
    _buttonRaf = 0;
  }
  hideStartMenu({ immediate: true });
  for (const btn of Array.from(document.querySelectorAll(`button[${START_ATTR2}]`))) {
    btn.remove();
  }
  for (const dock of Array.from(document.querySelectorAll(`.${SECONDARY_START_DOCK_CLASS}`))) {
    if (!dock.firstElementChild)
      dock.remove();
  }
  document.getElementById(START_MENU_STYLE_ID)?.remove();
  dlog("[os] start menu chrome unmounted");
}
var START_ATTR2 = "data-canvas-os-start", START_SIDE_ATTR = "data-canvas-start-side", MENU_ID = "canvas-os-start-menu", TAB_LIST_BOTTOM_CLASS2 = "sidebar-ux-tab-list-bottom", _menu = null, _menuOpenFor = null, _menuButton = null, _menuRaf = 0, _menuAnim = null, _menuRevealed = false, _closing = null, _buttonRaf = 0, _unsubDocListeners = null, _manageMode = false, STATE_LABEL, STATE_VERB, STATE_MARK_SVG, MANAGE_EYE_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.8"/></svg>', START_GLYPH_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="5" r="1.8"/><circle cx="12" cy="5" r="1.8"/><circle cx="19" cy="5" r="1.8"/><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/><circle cx="5" cy="19" r="1.8"/><circle cx="12" cy="19" r="1.8"/><circle cx="19" cy="19" r="1.8"/></svg>', _onShellCreated = null;
var init_start_menu = __esm(() => {
  init_dispatch();
  init_store();
  init_state();
  init_start_strip_top_gate();
  init_actions();
  init_secondary();
  init_drawer_shell();
  init_styles();
  init_builtin_icons();
  init_core_tabs();
  init_start_menu_styles();
  init_log();
  init_start_menu_motion();
  STATE_LABEL = {
    open: "open",
    minimized: "minimized",
    closed: "closed"
  };
  STATE_VERB = {
    open: "Focus",
    minimized: "Restore",
    closed: "Launch"
  };
  STATE_MARK_SVG = {
    open: '<svg viewBox="0 0 18 18" width="18" height="18" fill="none"><circle cx="9" cy="9" r="4" fill="currentColor"/><circle cx="9" cy="9" r="7" stroke="currentColor" stroke-opacity=".25" stroke-width="1.5"/></svg>',
    minimized: '<svg viewBox="0 0 18 18" width="18" height="18" fill="none"><circle cx="9" cy="9" r="5.25" stroke="currentColor" stroke-width="1.5"/></svg>',
    closed: ""
  };
});

// src/os/chrome-locations.ts
function ensureShellCreatedListener() {
  if (_onShellCreated2 !== null)
    return;
  try {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function")
      return;
    _onShellCreated2 = () => reconcileChromeLocations();
    window.addEventListener(DRAWER_SHELL_CREATED_EVENT, _onShellCreated2);
    Promise.resolve().then(() => (init_cleanup(), {})).then((m) => registerCleanup(() => removeShellCreatedListener2())).catch(() => {});
    dlog("[chrome-locations] shell-created listener installed");
  } catch {}
}
function ensureModelListener() {
  if (_unsubModelChanged !== null)
    return;
  Promise.resolve().then(() => (init_dispatch(), {})).then((m) => {
    if (_disposed || _unsubModelChanged !== null)
      return;
    _unsubModelChanged = onModelChanged(() => scheduleChromeReconcile());
  }).catch(() => {});
}
function removeShellCreatedListener2() {
  try {
    if (_onShellCreated2 && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener(DRAWER_SHELL_CREATED_EVENT, _onShellCreated2);
    }
  } catch {}
  _onShellCreated2 = null;
  try {
    _unsubModelChanged?.();
  } catch {}
  _unsubModelChanged = null;
}
function scheduleChromeReconcile() {
  if (_disposed || _scheduledCancel !== null)
    return;
  try {
    if (typeof requestAnimationFrame === "function") {
      const id = requestAnimationFrame(() => {
        _scheduledCancel = null;
        reconcileChromeLocations();
      });
      _scheduledCancel = () => cancelAnimationFrame(id);
      return;
    }
    if (typeof setTimeout === "function") {
      const id = setTimeout(() => {
        _scheduledCancel = null;
        reconcileChromeLocations();
      }, 0);
      _scheduledCancel = () => clearTimeout(id);
      return;
    }
  } catch {}
  reconcileChromeLocations();
}
function applyStartEdgeClass() {
  try {
    const el = document.documentElement;
    if (!el || typeof el.classList?.toggle !== "function")
      return;
    const inner = !getSettings().startButtonAlwaysOnScreenEdge;
    el.classList.toggle(START_EDGE_INNER_CLASS, inner);
  } catch {}
}
function clearStartEdgeClass() {
  try {
    document.documentElement?.classList?.remove(START_EDGE_INNER_CLASS);
  } catch {}
}
function applyStartStripTopClass() {
  try {
    const el = document.documentElement;
    if (!el || typeof el.classList?.toggle !== "function")
      return;
    injectStartStripTopStyles();
    el.classList.toggle(START_STRIP_TOP_CLASS, !!getSettings().startButtonAtStripTop);
  } catch {}
}
function clearStartStripTopClass() {
  try {
    document.documentElement?.classList?.remove(START_STRIP_TOP_CLASS);
  } catch {}
}
function reconcileChromeLocations() {
  if (_disposed)
    return;
  ensureShellCreatedListener();
  ensureModelListener();
  const s = getSettings();
  const mainSide = getMainDrawerSide();
  if (_lastMainSide !== null && _lastMainSide !== mainSide) {
    hideStartMenu({ immediate: true });
  }
  _lastMainSide = mainSide;
  const secondEnabled = !!s.secondSidebarEnabled;
  const applied = applyOptionsButtonLocation(resolveChromeSides(s.optionsButtonLocation, mainSide, secondEnabled));
  applyStartEdgeClass();
  applyStartStripTopClass();
  reconcileStartChrome();
  if (applied?.pendingSecond) {
    if (_pendingSecondRetries < MAX_PENDING_SECOND_RETRIES) {
      _pendingSecondRetries++;
      scheduleChromeReconcile();
    }
  } else {
    _pendingSecondRetries = 0;
  }
}
function activateChromeLocations() {
  _disposed = false;
  _pendingSecondRetries = 0;
  reconcileChromeLocations();
}
function teardownChromeLocations() {
  _disposed = true;
  if (_scheduledCancel) {
    try {
      _scheduledCancel();
    } catch {}
    _scheduledCancel = null;
  }
  removeShellCreatedListener2();
  teardownSettingsDock();
  clearStartEdgeClass();
  clearStartStripTopClass();
  _lastMainSide = null;
  _pendingSecondRetries = 0;
}
var _onShellCreated2 = null, _unsubModelChanged = null, _scheduledCancel = null, _disposed = false, _pendingSecondRetries = 0, MAX_PENDING_SECOND_RETRIES = 5, _lastMainSide = null, START_EDGE_INNER_CLASS = "sidebar-ux-start-edge-inner", START_STRIP_TOP_CLASS = "sidebar-ux-start-at-strip-top";
var init_chrome_locations = __esm(() => {
  init_state();
  init_store();
  init_styles();
  init_settings_dock();
  init_start_menu();
  init_drawer_shell();
  init_log();
});

// src/sidebar/main-renderer.ts
function directChildByClass(parent, className) {
  for (const child of Array.from(parent.children)) {
    const el = child;
    if (el.classList?.contains?.(className) || String(el.className || "").includes(className)) {
      return el;
    }
  }
  return null;
}
function ensureMirrorListStructure(list) {
  let main = directChildByClass(list, MAIN_MIRROR_LIST_MAIN_CLASS);
  let bottom = directChildByClass(list, MAIN_MIRROR_LIST_BOTTOM_CLASS);
  if (!main) {
    main = document.createElement("div");
    main.className = MAIN_MIRROR_LIST_MAIN_CLASS;
    list.insertBefore(main, list.firstChild);
  }
  if (!bottom) {
    bottom = document.createElement("div");
    bottom.className = MAIN_MIRROR_LIST_BOTTOM_CLASS;
    list.appendChild(bottom);
  }
  for (const child of Array.from(list.children)) {
    if (child !== main && child !== bottom && child.classList?.contains(MAIN_MIRROR_BTN_CLASS)) {
      main.appendChild(child);
    }
  }
  let startBtn = null;
  for (const child of Array.from(list.children)) {
    const el = child;
    if (el.getAttribute("data-canvas-os-start") !== null) {
      startBtn = el;
      break;
    }
  }
  if (startBtn && isStartAtStripTopGate() && startBtn.parentElement === list) {
    const firstEl = list.firstElementChild ?? list.firstChild;
    if (firstEl !== startBtn)
      list.insertBefore(startBtn, firstEl);
    const headEnd = startBtn.nextElementSibling?.classList?.contains(START_STRIP_TOP_DIVIDER_CLASS) ? startBtn.nextElementSibling : startBtn;
    if (headEnd.nextSibling !== main)
      list.insertBefore(main, headEnd.nextSibling);
  } else {
    if (list.firstChild !== main)
      list.insertBefore(main, list.firstChild);
  }
  if (main.nextSibling !== bottom)
    list.appendChild(bottom);
  if (list.style.overflowY !== "hidden")
    list.style.overflowY = "hidden";
  if (list.style.minHeight !== "0")
    list.style.minHeight = "0";
  if (main.style.flex !== "1 1 auto")
    main.style.flex = "1 1 auto";
  if (main.style.minHeight !== "0")
    main.style.minHeight = "0";
  if (main.style.display !== "flex")
    main.style.display = "flex";
  if (main.style.flexDirection !== "column")
    main.style.flexDirection = "column";
  if (main.style.gap !== "2px")
    main.style.gap = "2px";
  if (main.style.overflowY !== "auto")
    main.style.overflowY = "auto";
  if (main.style.overflowX !== "hidden")
    main.style.overflowX = "hidden";
  if (main.style.scrollbarWidth !== "none")
    main.style.scrollbarWidth = "none";
  if (bottom.style.flexShrink !== "0")
    bottom.style.flexShrink = "0";
  if (bottom.style.flexDirection !== "column")
    bottom.style.flexDirection = "column";
  if (bottom.style.gap !== "2px")
    bottom.style.gap = "2px";
  if (bottom.style.marginTop !== "auto")
    bottom.style.marginTop = "auto";
  if (bottom.style.paddingTop !== "8px")
    bottom.style.paddingTop = "8px";
  if (bottom.style.borderTop !== "1px solid var(--lumiverse-primary-020)") {
    bottom.style.borderTop = "1px solid var(--lumiverse-primary-020)";
  }
  return { main, bottom };
}
function keyTitle(key) {
  const builtin = parseBuiltinKey(key);
  if (builtin)
    return builtin;
  const ext = parseExtensionKey(key);
  if (ext)
    return ext.tabName;
  return null;
}
function twinForKey(key) {
  const host = getHost();
  const liveId = host ? host.resolve(key) : null;
  if (liveId) {
    const btn = findMainTabButton(liveId);
    if (btn)
      return { liveId, btn };
  }
  const title = keyTitle(key);
  if (title) {
    const btn = findMainTabButton(title);
    return { liveId, btn };
  }
  return { liveId, btn: null };
}
function twinForMirror(mirror) {
  const liveId = mirror.getAttribute("data-tab-id");
  if (liveId) {
    const btn = findMainTabButton(liveId);
    if (btn)
      return { liveId, btn };
  }
  const key = mirror.getAttribute("data-mirror-key");
  if (key && !key.startsWith("__")) {
    return twinForKey(key);
  }
  if (key === SETTINGS_MIRROR_KEY) {
    const btn = findSettingsTwin();
    return { liveId: btn?.getAttribute("data-tab-id") ?? null, btn };
  }
  return { liveId: liveId ?? null, btn: null };
}
function resolveMirrorLabeled(twin, isSettings) {
  if (isSettings)
    return false;
  return isShowTabLabels();
}
function applyMirrorButtonChrome(btn, labeled) {
  const height = labeled ? "56px" : "48px";
  if (btn.style.height === height && btn.style.gap === "1px") {
    btn.style.background = "";
    btn.style.boxShadow = "";
    btn.style.color = "";
    btn.style.borderRadius = "";
    return;
  }
  btn.style.width = "100%";
  btn.style.height = height;
  btn.style.flexShrink = "0";
  btn.style.display = "flex";
  btn.style.flexDirection = "column";
  btn.style.alignItems = "center";
  btn.style.justifyContent = "center";
  btn.style.gap = "1px";
  btn.style.border = "none";
  btn.style.cursor = "pointer";
  btn.style.transition = "all 0.2s ease";
  btn.style.padding = "0";
  btn.style.boxSizing = "border-box";
  btn.style.background = "";
  btn.style.boxShadow = "";
  btn.style.color = "";
  btn.style.borderRadius = "";
}
function buildMirrorInnerHtml(twin, labeled, isSettings, fallbackTitle) {
  const parts = [];
  const svg = twin?.querySelector("svg") ?? null;
  if (svg) {
    parts.push(`<span>${svg.outerHTML}</span>`);
  }
  if (labeled && !isSettings) {
    const hostLabel = twin?.querySelector('span[class*="tabLabel"]');
    const fromHost = hostLabel ? (hostLabel.textContent || "").trim() : "";
    const text = fromHost || (fallbackTitle ? deriveShortName(fallbackTitle) : "");
    if (text) {
      parts.push(`<span class="sidebar-ux-tab-label" style="opacity:1;height:auto;margin-top:1px;transition:opacity 0.2s ease, height 0.2s ease, margin 0.2s ease">${escapeHtml(text)}</span>`);
    }
  }
  const badge = twin?.querySelector('span[class*="tabBadge"]');
  if (badge) {
    parts.push(badge.outerHTML);
  }
  return parts.join("");
}
function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function cssAttrEscape(value) {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/(["\\])/g, "\\$1");
}
function findSettingsTwin() {
  const sidebar = getMainSidebar();
  if (!sidebar)
    return null;
  const buttons = Array.from(sidebar.querySelectorAll('button[class*="tabBtn"]'));
  for (const btn of buttons) {
    if (isSettingsButton(btn))
      return btn;
  }
  return null;
}
function ensureMirrorButton(container, listRoot, mirrorKey, insertBefore) {
  let mirror = listRoot.querySelector(`button.${MAIN_MIRROR_BTN_CLASS}[data-mirror-key="${cssAttrEscape(mirrorKey)}"]`);
  if (!mirror) {
    mirror = document.createElement("button");
    mirror.type = "button";
    mirror.classList.add(MAIN_MIRROR_BTN_CLASS);
    mirror.setAttribute("data-mirror-key", mirrorKey);
    mirror.addEventListener("click", onMirrorClick);
    mirror.addEventListener("contextmenu", onMirrorContextMenu);
    container.insertBefore(mirror, insertBefore);
  } else if (mirror.parentElement !== container || mirror !== insertBefore) {
    container.insertBefore(mirror, insertBefore);
  }
  return mirror;
}
function renderMainMirrorTabs() {
  const list = getMainMirrorTabList();
  if (!list)
    return;
  if (!list.classList.contains(MAIN_MIRROR_LIST_CLASS)) {
    list.classList.add(MAIN_MIRROR_LIST_CLASS);
  }
  const { main: mainSection, bottom: bottomSection } = ensureMirrorListStructure(list);
  const model = getModel();
  if (!model) {
    return;
  }
  const open = isCanvasMainOpen();
  const activeKey = model.active.primary;
  const regularKeys = model.primary;
  const presentationKeys = regularKeys.filter((key) => !isGhostPresentationPending(key));
  const hiddenCount = presentationKeys.filter((k) => isHidden(model, k)).length;
  const forceVisibleKey = presentationKeys.length > 0 && hiddenCount >= presentationKeys.length && !isOsModeEnabled() ? presentationKeys[0] : null;
  const renderableKeys = new Set(presentationKeys.filter((key) => !isHidden(model, key) && !model.closed.includes(key) || key === forceVisibleKey));
  let insertBefore = mainSection.firstChild;
  for (const key of regularKeys) {
    const twin = twinForKey(key);
    const mirror = ensureMirrorButton(mainSection, list, key, insertBefore);
    insertBefore = mirror.nextSibling;
    if (twin.liveId)
      mirror.setAttribute("data-tab-id", twin.liveId);
    else
      mirror.removeAttribute("data-tab-id");
    const fallbackTitle = keyTitle(key) ?? twin.btn?.getAttribute("title") ?? "";
    const title = twin.btn?.getAttribute("title") || twin.btn?.getAttribute("aria-label") || fallbackTitle;
    if (title) {
      mirror.setAttribute("title", title);
      mirror.setAttribute("aria-label", title);
    }
    const hidden = !renderableKeys.has(key);
    mirror.style.display = hidden ? "none" : "";
    const showActive = open && activeKey === key && !hidden;
    mirror.classList.toggle("sidebar-ux-tab-active", showActive);
    const labeled = resolveMirrorLabeled(twin.btn, false);
    mirror.classList.toggle("sidebar-ux-tab-labeled", labeled);
    const nextHtml = buildMirrorInnerHtml(twin.btn, labeled, false, title);
    if (mirror.getAttribute("data-mirror-html") !== nextHtml) {
      mirror.setAttribute("data-mirror-html", nextHtml);
      mirror.innerHTML = nextHtml;
    }
    applyMirrorButtonChrome(mirror, labeled);
  }
  const wantedKeys = new Set(regularKeys);
  for (const btn of Array.from(list.querySelectorAll(`button.${MAIN_MIRROR_BTN_CLASS}`))) {
    const key = btn.getAttribute("data-mirror-key") || "";
    if (!wantedKeys.has(key) && key !== SETTINGS_MIRROR_KEY) {
      btn.remove();
    }
  }
  for (const child of Array.from(mainSection.children)) {
    const el = child;
    if (!el.classList.contains(MAIN_MIRROR_BTN_CLASS) && !(el.getAttribute?.("data-canvas-os-start") !== null && isStartAtStripTopGate())) {
      mainSection.removeChild(el);
    }
  }
  const settingsTwin = findSettingsTwin();
  if (settingsTwin) {
    bottomSection.style.display = "flex";
    const settingsMirror = ensureMirrorButton(bottomSection, list, SETTINGS_MIRROR_KEY, bottomSection.firstChild);
    const title = settingsTwin.getAttribute("title") || settingsTwin.getAttribute("aria-label") || "Settings";
    const settingsTwinId = settingsTwin.getAttribute("data-tab-id") || "";
    if (settingsTwinId)
      settingsMirror.setAttribute("data-tab-id", settingsTwinId);
    else
      settingsMirror.removeAttribute("data-tab-id");
    settingsMirror.setAttribute("title", title);
    settingsMirror.setAttribute("aria-label", title);
    settingsMirror.classList.remove("sidebar-ux-tab-active");
    settingsMirror.classList.remove("sidebar-ux-tab-labeled");
    const settingsHtml = buildMirrorInnerHtml(settingsTwin, false, true, title);
    if (settingsMirror.getAttribute("data-mirror-html") !== settingsHtml) {
      settingsMirror.setAttribute("data-mirror-html", settingsHtml);
      settingsMirror.innerHTML = settingsHtml;
    }
    applyMirrorButtonChrome(settingsMirror, false);
  } else {
    bottomSection.style.display = "none";
    while (bottomSection.firstChild)
      bottomSection.removeChild(bottomSection.firstChild);
  }
  const titleKey = activeKey !== null && renderableKeys.has(activeKey) ? activeKey : activeKey !== null && forceVisibleKey !== null && renderableKeys.has(forceVisibleKey) ? forceVisibleKey : null;
  if (open && titleKey !== null) {
    const twin = twinForKey(titleKey);
    const title = twin.btn?.getAttribute("title") || twin.btn?.getAttribute("aria-label") || keyTitle(titleKey) || "";
    if (title)
      setCanvasMainTitle(title);
  }
  dlog("[main-renderer] render tabs", {
    order: Array.from(list.querySelectorAll(`button.${MAIN_MIRROR_BTN_CLASS}`)).map((b) => b.getAttribute("data-mirror-key") || "?"),
    activeKey,
    open,
    hidden: model.hidden.length
  });
  const s = getSettings();
  if (s.osMode || s.optionsButtonLocation !== null || !s.startButtonAlwaysOnScreenEdge || s.startButtonAtStripTop) {
    Promise.resolve().then(() => (init_chrome_locations(), {})).then((m) => scheduleChromeReconcile()).catch(() => {});
  }
}
function _isMobileRenderer() {
  if (typeof window === "undefined" || !window.matchMedia)
    return false;
  return window.matchMedia("(max-width: 600px)").matches;
}
function onMirrorClick(ev) {
  ev.preventDefault();
  ev.stopPropagation();
  const mirror = ev.currentTarget;
  const key = mirror.getAttribute("data-mirror-key") || "";
  const title = mirror.getAttribute("title") || mirror.getAttribute("aria-label") || undefined;
  const twin = twinForMirror(mirror);
  const isSettings = key === SETTINGS_MIRROR_KEY || isSettingsButton(mirror) || twin.btn != null && isSettingsButton(twin.btn);
  if (isSettings) {
    dlog("[main-renderer] click → settings (host only, no canvas tab)", { key });
    let target = twin.btn && twin.btn.isConnected ? twin.btn : null;
    if (!target) {
      renderMainMirrorTabs();
      target = twinForMirror(mirror).btn;
    }
    if (target && target.isConnected) {
      try {
        target.click();
      } catch {}
    }
    return;
  }
  if (isOsModeEnabled() && key && !key.startsWith("__")) {
    const osLiveId = twin.liveId ?? mirror.getAttribute("data-tab-id") ?? null;
    if (osLiveId) {
      dlog("[main-renderer] click → OS window toggle", { title, key });
      toggleWindowByLiveId(osLiveId, "primary").catch(() => {});
      return;
    }
  }
  const model = getModel();
  const activeTabClose = !_isMobileRenderer() || isTaskbarModeEnabled();
  if (isCanvasMainOpen() && activeTabClose && model != null && model.active.primary === key) {
    dlog("[main-renderer] click → close (active tab)", { title, key });
    closeCanvasMainDrawer();
    return;
  }
  if (twin.btn && twin.btn.isConnected) {
    try {
      twin.btn.click();
    } catch {}
  }
  const liveId = twin.liveId ?? mirror.getAttribute("data-tab-id") ?? null;
  if (liveId) {
    dispatchActivateByLiveId(liveId, "primary").catch(() => {});
  } else if (key && !key.startsWith("__")) {
    dispatch({ t: "activate", key, side: "primary" }).catch(() => {});
  }
  onMainMirrorTabActivated(title);
}
function onMirrorContextMenu(ev) {
  const e = ev;
  e.preventDefault();
  e.stopPropagation();
  const mirror = e.currentTarget;
  const key = mirror.getAttribute("data-mirror-key") || "";
  const isSettings = key === SETTINGS_MIRROR_KEY || isSettingsButton(mirror);
  if (isSettings) {
    dlog("[main-renderer] contextmenu → settings (no host forward)");
    return;
  }
  let twin = twinForMirror(mirror);
  if ((!twin.btn || !twin.btn.isConnected) && !key.startsWith("__")) {
    renderMainMirrorTabs();
    twin = twinForMirror(mirror);
  }
  if (!twin.btn || !twin.btn.isConnected) {
    dwarn("[main-renderer] contextmenu: no connected host twin", {
      title: mirror.getAttribute("title")
    });
    return;
  }
  dlog("[main-renderer] contextmenu → host forward", {
    title: twin.btn.getAttribute("title") || mirror.getAttribute("title"),
    x: e.clientX,
    y: e.clientY
  });
  try {
    twin.btn.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: e.clientX,
      clientY: e.clientY,
      button: 2,
      buttons: 2
    }));
  } catch (err) {
    dwarn("[main-renderer] contextmenu: host dispatch failed", err);
  }
}
function scheduleMainMirrorRender() {
  if (_renderRaf !== null)
    return;
  if (typeof requestAnimationFrame !== "function") {
    renderMainMirrorTabs();
    return;
  }
  _renderRaf = requestAnimationFrame(() => {
    _renderRaf = null;
    try {
      renderMainMirrorTabs();
    } catch {}
  });
}
function initMainRenderer() {
  if (!_unsubModelChanged2) {
    _unsubModelChanged2 = onModelChanged(() => scheduleMainMirrorRender());
  }
  if (!_unsubGhostPresentation) {
    _unsubGhostPresentation = onGhostPresentationChanged(() => scheduleMainMirrorRender());
  }
  renderMainMirrorTabs();
}
function teardownMainRenderer() {
  if (_unsubModelChanged2) {
    _unsubModelChanged2();
    _unsubModelChanged2 = null;
  }
  if (_unsubGhostPresentation) {
    _unsubGhostPresentation();
    _unsubGhostPresentation = null;
  }
  if (_renderRaf !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(_renderRaf);
  }
  _renderRaf = null;
}
var MAIN_MIRROR_LIST_CLASS = "sidebar-ux-main-tab-list-mirror", MAIN_MIRROR_BTN_CLASS = "sidebar-ux-main-tab-mirror-btn", MAIN_MIRROR_LIST_MAIN_CLASS = "sidebar-ux-tab-list-main", MAIN_MIRROR_LIST_BOTTOM_CLASS = "sidebar-ux-tab-list-bottom", SETTINGS_MIRROR_KEY = "__canvas-settings__", _unsubModelChanged2 = null, _unsubGhostPresentation = null, _renderRaf = null;
var init_main_renderer = __esm(() => {
  init_dispatch();
  init_state();
  init_start_strip_top_gate();
  init_actions();
  init_drawer_sync();
  init_main_mirror_drawer();
  init_buttons();
  init_log();
  init_styles();
  init_ghost_presentation();
});

// src/sidebar/main-tab-pin.ts
function commitState(updater) {
  Object.assign(_state, updater(_state));
}
function applyMainTabListPin(enabled, opts) {
  if (isMobileViewport() && !isHorizontalStrip()) {
    applyMainMirrorDrawer(true, { force: false });
    initMainRenderer();
    if (_state.enabled) {
      commitState(() => ({ enabled: false }));
      unpinMainMirrorForChromeOff();
    }
    reconcileMainMirror();
    return;
  }
  if (enabled) {
    applyMainMirrorDrawer(true, { force: !!opts?.force });
  } else {
    applyMainMirrorDrawer(true, { force: false });
  }
  initMainRenderer();
  if (_state.enabled === enabled && !opts?.force) {
    scheduleReconcile();
    return;
  }
  commitState(() => ({ enabled }));
  ensureObservers();
  if (enabled) {
    reconcileMainMirror();
  } else {
    unpinMainMirrorShellTabList();
    reconcileMainMirror();
    Promise.resolve().then(() => (init_strip_gutter(), {})).then((m) => clearStripGutters()).catch(() => {});
  }
}
function unpinMainMirrorForChromeOff() {
  try {
    unpinMainMirrorShellTabList();
  } catch {}
  const host = getMainPinHost();
  if (host) {
    const pinnedLists = host.querySelectorAll(`.${TAB_LIST_PINNED_CLASS}`);
    for (const el of Array.from(pinnedLists))
      clearPinnedTabListChrome(el);
  }
  destroyMainPinHost();
}
function reconcileMainTabListPin() {
  if (!isInstanceActive())
    return;
  if (isMobileViewport() && !isHorizontalStrip()) {
    applyMainTabListPin(false);
    Promise.resolve().then(() => (init_strip_gutter(), {})).then((m) => updateStripGutters());
    return;
  }
  reconcileMainMirrorDrawer();
  initMainRenderer();
  const shouldPin = isTaskbarModeEnabled();
  if (shouldPin) {
    commitState(() => ({ enabled: true }));
    ensureObservers();
    reconcileMainMirror();
  } else {
    if (_state.enabled) {
      commitState(() => ({ enabled: false }));
      unpinMainMirrorForChromeOff();
    }
    ensureObservers();
    reconcileMainMirror();
  }
  applyTabListPosition(getSettings().moveControlsToOuterEdge, {
    mainDrawer: getMainMirrorDrawer(),
    mainTabList: getMainMirrorTabList(),
    mainPanel: getMainMirrorPanel()
  });
  Promise.resolve().then(() => (init_strip_gutter(), {})).then((m) => updateStripGutters());
}
function isMainTabListPinActive() {
  return _state.enabled && isMainMirrorActive();
}
function teardownMainPin() {
  commitState(() => ({ enabled: false }));
  stopObservers();
  teardownMainRenderer();
  applyMainMirrorDrawer(false, { force: true });
  destroyMainPinHost();
}
function effectivePinGate() {
  return isTaskbarModeEnabled() && (!isMobileViewport() || isHorizontalStrip());
}
function scheduleReconcile() {
  if (_state.reconcileRaf !== null)
    return;
  const wantPinAtSchedule = effectivePinGate();
  commitState(() => ({
    reconcileRaf: requestAnimationFrame(() => {
      commitState(() => ({ reconcileRaf: null }));
      const wantPinNow = effectivePinGate();
      if (wantPinNow !== wantPinAtSchedule) {
        reconcileMainTabListPin();
        return;
      }
      if (isMainMirrorActive())
        reconcileMainMirror();
    })
  }));
}
function reconcileMainMirror() {
  if (!isInstanceActive())
    return;
  if (!isMainMirrorActive())
    return;
  const side = getMainDrawerSide();
  const pinned = _state.enabled;
  let host = null;
  if (pinned) {
    host = pinMainMirrorShellTabList(side);
  }
  const list = resolveMirrorList();
  if (!list)
    return;
  if (pinned) {
    if (!list.classList.contains(TAB_LIST_PINNED_CLASS)) {
      list.classList.add(TAB_LIST_PINNED_CLASS);
    }
    if (host && host.style.display === "none") {
      host.style.display = "";
    }
  } else if (list.classList.contains(TAB_LIST_PINNED_CLASS)) {
    list.classList.remove(TAB_LIST_PINNED_CLASS);
  }
  const sidebar = getMainSidebar();
  if (sidebar && sidebar !== _state.sidebar) {
    attachSidebarObserver(sidebar);
  }
  renderMainMirrorTabs();
}
function resolveMirrorList() {
  const fromShell = getMainMirrorTabList();
  if (fromShell)
    return fromShell;
  if (!_state.enabled)
    return null;
  const side = getMainDrawerSide();
  const host = ensureMainPinHost(side);
  if (!host)
    return null;
  let list = host.querySelector(".sidebar-ux-tab-list");
  if (!list) {
    list = document.createElement("div");
    list.classList.add("sidebar-ux-tab-list");
    host.appendChild(list);
  }
  return list;
}
function activateMainMirrorFromRestore(hostBtn, title, opts) {
  const resolvedTitle = title || hostBtn?.getAttribute("title") || hostBtn?.getAttribute("aria-label") || undefined;
  if (hostBtn && hostBtn.isConnected) {
    try {
      hostBtn.click();
    } catch {}
  }
  onMainMirrorTabActivated(resolvedTitle, opts);
}
function ensureObservers() {
  const sidebar = getMainSidebar();
  if (sidebar)
    attachSidebarObserver(sidebar);
}
function attachSidebarObserver(sidebar) {
  if (_state.observer && _state.sidebar === sidebar)
    return;
  if (_state.observer) {
    _state.observer.disconnect();
    commitState(() => ({ observer: null }));
  }
  commitState(() => ({ sidebar }));
  if (typeof MutationObserver === "undefined")
    return;
  const observer = new MutationObserver(() => scheduleReconcile());
  observer.observe(sidebar, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "data-tab-id", "title", "aria-label"]
  });
  commitState(() => ({ observer }));
}
function stopObservers() {
  if (_state.observer) {
    _state.observer.disconnect();
    commitState(() => ({ observer: null, sidebar: null }));
  }
  if (_state.reconcileRaf !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(_state.reconcileRaf);
    commitState(() => ({ reconcileRaf: null }));
  }
}
var initialState, _state;
var init_main_tab_pin = __esm(() => {
  init_store();
  init_state();
  init_mobile_exclusion();
  init_main_mirror_drawer();
  init_tab_position();
  init_main_renderer();
  initialState = {
    enabled: false,
    sidebar: null,
    observer: null,
    reconcileRaf: null
  };
  _state = { ...initialState };
});

// src/tabs/dom-placed-builtin.ts
function isDomPlacedBuiltIn(tabId) {
  if (_domPlacedIds.has(tabId))
    return true;
  if (typeof document === "undefined")
    return false;
  try {
    return !!document.querySelector(`[data-canvas-moved="${CSS.escape(tabId)}"][${CANVAS_DOM_PLACED_ATTR}]`);
  } catch {
    return false;
  }
}
function markDomPlacedBuiltIn(tabId) {
  _domPlacedIds.add(tabId);
}
function clearDomPlacedBuiltIn(tabId) {
  _domPlacedIds.delete(tabId);
}
function restoreDomPlacedBuiltInToMain(tabId, root) {
  let el = root ?? null;
  if (!el && typeof document !== "undefined") {
    try {
      el = document.querySelector(`[data-canvas-moved="${CSS.escape(tabId)}"][${CANVAS_DOM_PLACED_ATTR}]`);
      if (!el) {
        el = document.querySelector(`[data-canvas-moved="${CSS.escape(tabId)}"]:not([data-canvas-secondary])`);
      }
    } catch {
      el = null;
    }
  }
  if (el) {
    if (el.parentElement) {
      try {
        el.parentElement.removeChild(el);
      } catch {}
    }
    el.removeAttribute("data-canvas-moved");
    el.removeAttribute("data-canvas-active");
    el.removeAttribute(CANVAS_DOM_PLACED_ATTR);
    el.style.removeProperty("position");
    el.style.removeProperty("inset");
    el.style.removeProperty("display");
  }
  _domPlacedIds.delete(tabId);
  dlog(`[tabmove] restoreDomPlacedBuiltInToMain tab=${tabId} restored=${!!el} (detached — host re-attaches on activation)`);
  return !!el;
}
var CANVAS_DOM_PLACED_ATTR = "data-canvas-dom-placed", _domPlacedIds;
var init_dom_placed_builtin = __esm(() => {
  init_log();
  _domPlacedIds = new Set;
});

// src/tabs/host-tab-location.ts
function readActiveTabStoreSnapshot() {
  let snap = getStoreSnapshot();
  const usable = !!snap && (typeof snap.clearPendingActiveTabReset === "function" || typeof snap.drawerTab === "string");
  if (!usable) {
    findStoreData(true);
    snap = getStoreSnapshot();
  }
  return snap;
}
function clearSpuriousActiveTabReset(movedTabId) {
  let activeId = "";
  let snap = null;
  if (_testHostActiveTabId !== undefined) {
    activeId = _testHostActiveTabId ?? "";
  } else {
    try {
      const activeBtn = getMainSidebar()?.querySelector('button.tabBtnActive, button[class*="tabBtnActive"]');
      activeId = activeBtn?.getAttribute("data-tab-id") || activeBtn?.getAttribute("title") || "";
    } catch {}
    if (!activeId) {
      snap = readActiveTabStoreSnapshot();
      if (typeof snap?.drawerTab === "string")
        activeId = snap.drawerTab;
    }
  }
  if (!activeId) {
    dlog(`[tabmove] spurious-reset guard skipped: host active unknown (moved "${movedTabId}")`);
    return false;
  }
  const movedIsActive = !!activeId && (activeId === movedTabId || movedTabId.endsWith(`:${activeId}`) || movedTabId.includes(`:tab:${activeId}`));
  if (movedIsActive)
    return false;
  let clear = _testClearPendingActiveTabReset;
  if (!clear) {
    snap = snap ?? readActiveTabStoreSnapshot();
    if (snap && typeof snap.clearPendingActiveTabReset === "function") {
      clear = snap.clearPendingActiveTabReset;
    }
  }
  if (!clear) {
    dlog(`[tabmove] spurious-reset guard: clearPendingActiveTabReset unavailable (moved "${movedTabId}")`);
    return false;
  }
  try {
    clear();
    dlog(`[tabmove] cleared spurious pendingActiveTabReset (moved non-active "${movedTabId}", host active "${activeId}")`);
    return true;
  } catch (err) {
    dwarn("[tabmove] clearPendingActiveTabReset threw:", err);
    return false;
  }
}
function locationMatches(actual, expected) {
  const effective = actual ?? { kind: "main-drawer" };
  if (effective.kind !== expected.kind)
    return false;
  if (expected.kind === "container") {
    return effective.containerId === expected.containerId;
  }
  return true;
}
function readLocation(tabId) {
  const ui = getHostBridge()?.ui;
  if (ui?.getTabLocation) {
    try {
      return ui.getTabLocation(tabId) ?? null;
    } catch {}
  }
  findStoreData(true);
  const snap = getStoreSnapshot();
  const loc = snap?.tabLocations?.[tabId];
  return loc ?? null;
}
function scanFiberForMoveTabTo(fiber, depth, maxDepth, visited) {
  if (!fiber || depth > maxDepth || visited.has(fiber))
    return null;
  visited.add(fiber);
  let hook = fiber.memoizedState;
  let hookIdx = 0;
  while (hook && hookIdx < 40) {
    const state = hook.memoizedState;
    if (state && typeof state === "object" && !Array.isArray(state)) {
      const move = state.moveTabTo;
      if (typeof move === "function") {
        return move;
      }
    }
    hook = hook.next;
    hookIdx++;
  }
  const child = scanFiberForMoveTabTo(fiber.child, depth + 1, maxDepth, visited);
  if (child)
    return child;
  return scanFiberForMoveTabTo(fiber.sibling, depth, maxDepth, visited);
}
function walkElementForMoveTabTo(el, visited) {
  if (!el)
    return null;
  const rootFiber = getFiberFromElement(el);
  if (!rootFiber)
    return null;
  let fiber = rootFiber;
  const ancestors = [];
  while (fiber) {
    ancestors.push(fiber);
    fiber = fiber.return;
  }
  for (let i = ancestors.length - 1;i >= Math.max(0, ancestors.length - 8); i--) {
    const found = scanFiberForMoveTabTo(ancestors[i], 0, 40, visited);
    if (found)
      return found;
  }
  return null;
}
function getHostMoveTabTo(force = false) {
  if (_testMoveTabTo)
    return _testMoveTabTo;
  const now = Date.now();
  if (!force && _cachedMoveTabTo && now - _moveTabToCacheTs < MOVE_TAB_TO_TTL_MS) {
    return _cachedMoveTabTo;
  }
  findStoreData(force);
  const snap = getStoreSnapshot();
  if (snap && typeof snap.moveTabTo === "function") {
    _cachedMoveTabTo = snap.moveTabTo;
    _moveTabToCacheTs = now;
    return _cachedMoveTabTo;
  }
  if (typeof document === "undefined")
    return null;
  const visited = new Set;
  const anchors = [
    getMainSidebar(),
    getMainPanel(),
    getMainWrapper()
  ];
  if (typeof document.getElementById === "function") {
    anchors.push(document.getElementById("root"), document.getElementById("app"), document.body);
  }
  for (const el of anchors) {
    const found = walkElementForMoveTabTo(el, visited);
    if (found) {
      _cachedMoveTabTo = found;
      _moveTabToCacheTs = now;
      return found;
    }
  }
  _cachedMoveTabTo = null;
  _moveTabToCacheTs = now;
  return null;
}
function requestHostTabLocation(tabId, location) {
  const ui = getHostBridge()?.ui;
  if (ui?.requestTabLocation) {
    try {
      ui.requestTabLocation(tabId, location);
    } catch (err) {
      dwarn(`[tabmove] requestTabLocation threw for "${tabId}":`, err);
    }
    const after = readLocation(tabId);
    if (locationMatches(after, location)) {
      dlog(`[tabmove] requestHostTabLocation ok via=bridge tab=${tabId} loc=${JSON.stringify(location)}`);
      return { ok: true, via: "bridge" };
    }
    dlog(`[tabmove] requestTabLocation did not stick for "${tabId}" ` + `(got ${JSON.stringify(after)}; often non-CORE allowlist silent no-op). Trying store.moveTabTo.`);
  }
  const moveTabTo = getHostMoveTabTo(true);
  if (!moveTabTo) {
    dlog(`[tabmove] bridge+store unavailable for "${tabId}" ` + `(allowlist no-op and moveTabTo missing) — caller may DOM-place.`);
    return { ok: false, via: "none" };
  }
  try {
    moveTabTo(tabId, location);
  } catch (err) {
    dwarn(`[tabmove] store.moveTabTo threw for "${tabId}":`, err);
    return { ok: false, via: "none" };
  }
  const afterStore = readLocation(tabId);
  if (locationMatches(afterStore, location)) {
    dlog(`[tabmove] requestHostTabLocation ok via=store tab=${tabId} loc=${JSON.stringify(location)}`);
    return { ok: true, via: "store" };
  }
  dwarn(`[tabmove] store.moveTabTo for "${tabId}" did not stick (loc=${JSON.stringify(afterStore)}).`);
  return { ok: false, via: "none" };
}
function requestHostTabToSecondary(tabId) {
  const res = requestHostTabLocation(tabId, {
    kind: "container",
    containerId: CANVAS_SECONDARY_CONTAINER_ID
  });
  clearSpuriousActiveTabReset(tabId);
  return res;
}
function requestHostTabToMain(tabId) {
  return requestHostTabLocation(tabId, { kind: "main-drawer" });
}
var CANVAS_SECONDARY_CONTAINER_ID = "canvas-secondary-drawer", _cachedMoveTabTo = null, _moveTabToCacheTs = 0, MOVE_TAB_TO_TTL_MS = 3000, _testMoveTabTo = null, _testHostActiveTabId, _testClearPendingActiveTabReset = null;
var init_host_tab_location = __esm(() => {
  init_fiber();
  init_store();
  init_log();
});

// src/tabs/builtin-move.ts
function findMainDrawerToggle(wrapper) {
  for (const btn of Array.from(wrapper.querySelectorAll(":scope > button"))) {
    if (/drawerTab/i.test(btn.className)) {
      return btn;
    }
  }
  return null;
}
function hostMainDrawerDomState() {
  try {
    const wrapper = getMainWrapper();
    const open = wrapper ? /wrapperOpen/.test(wrapper.className) : false;
    const sidebar = getMainSidebar();
    const activeBtn = sidebar?.querySelector('button.tabBtnActive, button[class*="tabBtnActive"]');
    const tab = activeBtn?.getAttribute("data-tab-id") ?? activeBtn?.getAttribute("title") ?? null;
    return { open, tab };
  } catch {
    return null;
  }
}
function tryDomPlaceRoot(tabId, root) {
  const secondaryContent = _testSecondaryContent ?? getSecondaryWrapper()?.querySelector(".sidebar-ux-panel-content");
  if (!secondaryContent) {
    dwarn(`[tabmove] cannot DOM-place "${tabId}" — secondary .sidebar-ux-panel-content missing`);
    return false;
  }
  try {
    if (root.parentElement !== secondaryContent) {
      secondaryContent.appendChild(root);
    }
  } catch (err) {
    dwarn(`[tabmove] DOM appendChild failed for "${tabId}":`, err);
    return false;
  }
  const inSecondary = root.parentElement === secondaryContent || typeof secondaryContent.contains === "function" && secondaryContent.contains(root);
  if (!inSecondary) {
    dwarn(`[tabmove] DOM place for "${tabId}" did not stick (parent not secondary content)`);
    return false;
  }
  root.setAttribute("data-canvas-moved", tabId);
  root.setAttribute(CANVAS_DOM_PLACED_ATTR, "");
  markDomPlacedBuiltIn(tabId);
  dlog(`[tabmove] place built-in "${tabId}" ok via=dom ` + `(bridge+store unavailable; registry root reparented into secondary)`);
  return true;
}
async function moveBuiltInTabToSecondaryContainer(opts) {
  const { tabId, deferActivation = false } = opts;
  const bridge = getHostBridge();
  const ui = bridge?.ui;
  if (!ui?.getBuiltInTabRoot) {
    dlog(`[canvas-debug] ASSIGN_SEC_BUILTIN_LAZY_MOUNT tab=${tabId} branch=BRIDGE_MISSING ` + `hasGetBuiltInTabRoot=${!!ui?.getBuiltInTabRoot} hasRequestTabLocation=${!!ui?.requestTabLocation}`);
    return;
  }
  let root = opts.root;
  if (!root) {
    const prevMainOpen = isMainDrawerOpen();
    const prevActiveTabId = hostMainDrawerDomState()?.tab ?? null;
    dlog(`[canvas-debug] ASSIGN_SEC_BUILTIN_PRE_ACTIVATE tab=${tabId} ` + `hostDrawer=${JSON.stringify(hostMainDrawerDomState())} prevMainOpen=${prevMainOpen}`);
    await Promise.resolve().then(() => init_assignment());
    await ensureBuiltInTabActiveInMain(tabId, {
      isTabActiveInMainDrawer: () => {
        const st = hostMainDrawerDomState();
        return st != null && st.open && st.tab === tabId;
      },
      getBuiltInTabRoot: (id) => {
        try {
          return ui.getBuiltInTabRoot?.(id);
        } catch {
          return;
        }
      },
      dlog
    });
    if (prevActiveTabId && prevActiveTabId !== tabId) {
      try {
        await Promise.resolve().then(() => init_buttons());
        const prevBtn = findMainTabButton(prevActiveTabId);
        if (prevBtn && prevBtn.isConnected && prevBtn.style.display !== "none") {
          prevBtn.click();
        } else {
          dlog(`[tabmove] pre-activation restore skipped for "${prevActiveTabId}" (button ${prevBtn ? "hidden" : "missing"})`);
        }
      } catch (err) {
        dlog(`[tabmove] pre-activation restore failed for "${prevActiveTabId}": ${String(err)}`);
      }
    }
    await new Promise((r) => requestAnimationFrame(() => r()));
    dlog(`[canvas-debug] ASSIGN_SEC_BUILTIN_POST_ACTIVATE tab=${tabId} hostDrawer=${JSON.stringify(hostMainDrawerDomState())}`);
    if (!prevMainOpen && isMainDrawerOpen()) {
      const wrapper = getMainWrapper();
      const toggle = wrapper ? findMainDrawerToggle(wrapper) : null;
      toggle?.click();
    }
    try {
      root = ui.getBuiltInTabRoot(tabId);
    } catch {
      root = undefined;
    }
    if (!root) {
      dlog(`[canvas-debug] ASSIGN_SEC_BUILTIN_LAZY_MOUNT tab=${tabId} branch=EARLY_RETURN getBuiltInTabRootReturned=undefined`);
      dwarn("[SecondaryDrawer] assignToSecondary: built-in tabId not registered (stale or renamed). Skipping restore.", { tabId });
      return;
    }
    dlog(`[canvas-debug] ASSIGN_SEC_BUILTIN_LAZY_MOUNT tab=${tabId} branch=LAZY_MOUNT_OK getBuiltInTabRootReturned=element`);
  } else {
    dlog(`[canvas-debug] ASSIGN_SEC_BUILTIN_BRIDGE_ROOT tab=${tabId} branch=ROOT_READY via=opts-or-getBuiltInTabRoot`);
  }
  root.setAttribute("data-canvas-moved", tabId);
  if (!deferActivation) {
    root.setAttribute("data-canvas-active", "");
  }
  await new Promise((r) => requestAnimationFrame(() => r()));
  dlog(`[canvas-debug] ASSIGN_SEC_BUILTIN_HOST_MOVE tab=${tabId} branch=REQUEST_TAB_LOCATION`);
  const placed = requestHostTabToSecondary(tabId);
  if (placed.ok) {
    root.removeAttribute(CANVAS_DOM_PLACED_ATTR);
    clearDomPlacedBuiltIn(tabId);
    dlog(`[canvas-debug] ASSIGN_SEC_BUILTIN_HOST_MOVE tab=${tabId} via=${placed.via} container=${CANVAS_SECONDARY_CONTAINER_ID}`);
    const afterLoc = ui.getTabLocation?.(tabId) ?? {
      kind: "container",
      containerId: CANVAS_SECONDARY_CONTAINER_ID
    };
    watchForContainerPass3Reset(bridge, tabId, root, afterLoc);
    return root;
  }
  if (tryDomPlaceRoot(tabId, root)) {
    if (!deferActivation) {
      root.setAttribute("data-canvas-active", "");
    }
    dlog(`[canvas-debug] ASSIGN_SEC_BUILTIN_HOST_MOVE tab=${tabId} via=dom container=${CANVAS_SECONDARY_CONTAINER_ID}`);
    return root;
  }
  root.removeAttribute("data-canvas-moved");
  root.removeAttribute("data-canvas-active");
  root.removeAttribute(CANVAS_DOM_PLACED_ATTR);
  clearDomPlacedBuiltIn(tabId);
  dwarn(`[tabmove] built-in "${tabId}" not moved to secondary — host allowlist denied, ` + `store.moveTabTo unavailable/failed, and DOM reparent failed. Aborting assign.`);
  return;
}
function watchForContainerPass3Reset(bridge, tabId, builtInRoot, afterLoc) {
  queueMicrotask(() => {
    try {
      const microLoc = bridge.ui.getTabLocation?.(tabId) ?? null;
      const microContainer = getSecondaryWrapper()?.querySelector(".sidebar-ux-panel-content");
      const rootInContainer = typeof microContainer?.contains === "function" ? microContainer.contains(builtInRoot) : false;
      if (afterLoc?.kind === "container" && microLoc?.kind === "main-drawer") {
        dwarn(`[tabmove] PASS 3 RESET DETECTED: tabLocations["${tabId}"] was set to ${JSON.stringify(afterLoc)} but ContainerTabContent Pass 3 reset it to main-drawer because the target container is missing from Lumiverse's containers store. Fix: ensure the secondary drawer's panel content element is registered via bridge.containers.registerContainer BEFORE ` + `the move. (See secondary.tsx — the call exists but may be failing silently.)`);
      }
    } catch {}
  });
}
var _testSecondaryContent = null;
var init_builtin_move = __esm(() => {
  init_log();
  init_store();
  init_secondary();
  init_dom_placed_builtin();
  init_host_tab_location();
  init_dom_placed_builtin();
});

// src/sidebar/secondary-drawer.ts
function isRestoringFromLayout() {
  return _restoringFromLayout;
}
function setSuppressAutoActivation(value) {
  _suppressAutoActivation = value;
}
function isSuppressAutoActivation() {
  return _suppressAutoActivation;
}
function findStoreTab(tabIdOrTitle) {
  findStoreData(true);
  const tabs = getDrawerTabs();
  return tabs.find((t) => t.id === tabIdOrTitle) || tabs.find((t) => t.title === tabIdOrTitle) || null;
}
function initSecondaryDrawer(_ctx) {
  drawerObserver.onTabUnregistered((tabId) => {
    if (getTabAssignments().has(tabId)) {
      if (_restoringFromLayout)
        return;
      deleteTabAssignment(tabId);
      removeSecondaryTabButton(tabId);
      if (_activeTabId === tabId) {
        _activeTabId = null;
        _state2 = getTabAssignments().size > 0 ? "open" : "closed";
        if (_state2 === "closed") {
          closeSecondarySidebar();
          updateDrawerTabVisibility();
        }
      }
    }
  });
}
async function finalizeAssignToSecondary(opts) {
  const {
    resolvedId,
    title,
    root,
    iconSvg,
    shortName,
    deferActivation,
    wireAssignment = true,
    openOnClosed = true,
    setActiveWhenReady = true,
    showAndPersist = true,
    facadeKey
  } = opts;
  addSecondaryTabButton({
    id: resolvedId,
    title,
    root,
    iconSvg,
    shortName,
    facadeKey
  });
  updateDrawerTabVisibility();
  if (wireAssignment) {
    setTabAssignment(resolvedId, "secondary");
    hideMainTabButton(resolvedId);
  }
  dlog("[SecondaryDrawer] finalize open-gate", {
    resolvedId,
    openOnClosed,
    state: _state2,
    sidebarOpen: isSecondarySidebarOpen(),
    mobile: isMobileViewport(),
    restoring: isRestoringFromLayout(),
    deferActivation,
    setActiveWhenReady
  });
  if (openOnClosed && _state2 === "closed" && !isSecondarySidebarOpen() && !isMobileViewport() && !isRestoringFromLayout()) {
    await openSecondarySidebar();
    dlog("[SecondaryDrawer] finalize open-gate:BRANCH open+tab_active", { resolvedId });
    if (!deferActivation) {
      _state2 = "tab_active";
      _activeTabId = resolvedId;
      setActiveSecondaryTabId(resolvedId);
    }
  } else if (setActiveWhenReady && !isMobileViewport() && !deferActivation) {
    dlog("[SecondaryDrawer] finalize open-gate:BRANCH tab_active-only", { resolvedId });
    _activeTabId = resolvedId;
    _state2 = "tab_active";
    setActiveSecondaryTabId(resolvedId);
  } else {
    dlog("[SecondaryDrawer] finalize open-gate:BRANCH none", { resolvedId });
  }
  const headerTitle = getSecondaryWrapper()?.querySelector(".sidebar-ux-panel-title");
  if (headerTitle && !deferActivation) {
    headerTitle.textContent = title;
  }
  if (showAndPersist) {
    if (!isMobileViewport() && !deferActivation) {
      showSecondaryTab(resolvedId);
    }
  }
  if (wireAssignment) {
    try {
      const m = await Promise.resolve().then(() => (init_main_tab_pin(), {}));
      reconcileMainTabListPin();
    } catch {}
  }
}
function readHostMainDrawerState() {
  const wrapper = getMainWrapper();
  const sidebar = getMainSidebar();
  const activeButton = sidebar?.querySelector('button.tabBtnActive, button[class*="tabBtnActive"]');
  return {
    open: wrapper ? /wrapperOpen/.test(wrapper.className) : isMainDrawerOpen(),
    tabId: activeButton?.getAttribute("data-tab-id") || activeButton?.getAttribute("title") || null
  };
}
function findMainDrawerToggle2() {
  const wrapper = getMainWrapper();
  if (!wrapper)
    return null;
  for (const button of Array.from(wrapper.querySelectorAll(":scope > button"))) {
    if (/drawerTab/i.test(button.className)) {
      return button;
    }
  }
  return null;
}
function findMainExtensionButton(resolvedId, title) {
  const sidebar = getMainSidebar();
  return sidebar?.querySelector(`button[data-tab-id="${CSS.escape(resolvedId)}"]`) || sidebar?.querySelector(`button[title="${CSS.escape(title)}"]`);
}
function isExtensionButton(button, resolvedId, title) {
  const id = button.getAttribute("data-tab-id") || "";
  const buttonTitle = button.getAttribute("title") || "";
  return id === resolvedId || id === title || buttonTitle === title;
}
function usableMainButton(button) {
  return !!button && button.isConnected && button.style.display !== "none" && !isSettingsButton(button);
}
function findPrimaryRestoreButton(preferredId, resolvedId, title) {
  const sidebar = getMainSidebar();
  if (!sidebar)
    return null;
  if (preferredId) {
    const preferred = findMainTabButton(preferredId);
    if (usableMainButton(preferred) && !isExtensionButton(preferred, resolvedId, title))
      return preferred;
  }
  return Array.from(sidebar.querySelectorAll("button[data-tab-id], button[title]")).map((button) => button).find((button) => usableMainButton(button) && !isExtensionButton(button, resolvedId, title)) ?? null;
}
function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}
async function mountExtensionRootFromMain(args) {
  const { resolvedId, title, findRoot } = args;
  if (isMobileViewport()) {
    dlog("[SecondaryDrawer] extension mount activation skipped on mobile", { resolvedId });
    return null;
  }
  const sidebar = getMainSidebar();
  const targetButton = findMainExtensionButton(resolvedId, title);
  if (!sidebar || !targetButton || !targetButton.isConnected) {
    dwarn("[SecondaryDrawer] cannot mount extension root: main button unavailable", {
      resolvedId,
      title,
      hasSidebar: !!sidebar,
      hasButton: !!targetButton
    });
    return null;
  }
  const before = readHostMainDrawerState();
  const beforeExtensionRoots = new Set(Array.from(document.querySelectorAll("[data-spindle-drawer-tab][data-spindle-ext-id]")));
  const capturedRoots = new Set;
  const hostTab = getHostStoreTabs().find((item) => item.id === resolvedId || item.id === title || item.title === title);
  const expectedTabId = hostTab?.id.startsWith("spindle:") ? hostTab.id : null;
  const expectedExtensionId = hostTab?.extensionId && hostTab.extensionId !== "unknown" ? hostTab.extensionId : null;
  const captureAddedRoots = (records) => {
    for (const record of records) {
      if (record.type === "attributes" && record.target instanceof HTMLElement && record.target.matches("[data-spindle-drawer-tab][data-spindle-ext-id]") && !beforeExtensionRoots.has(record.target) && !capturedRoots.has(record.target)) {
        capturedRoots.add(record.target);
        dlog("[SecondaryDrawer] captured extension root during main activation", JSON.stringify({
          tabId: record.target.getAttribute("data-spindle-drawer-tab"),
          extensionId: record.target.getAttribute("data-spindle-ext-id"),
          connected: record.target.isConnected
        }));
      }
      for (const node of Array.from(record.addedNodes)) {
        if (!(node instanceof HTMLElement))
          continue;
        const roots = [
          ...node.matches("[data-spindle-drawer-tab][data-spindle-ext-id]") ? [node] : [],
          ...Array.from(node.querySelectorAll("[data-spindle-drawer-tab][data-spindle-ext-id]"))
        ];
        for (const root of roots) {
          if (!beforeExtensionRoots.has(root) && root.tagName !== "BUTTON" && !capturedRoots.has(root)) {
            capturedRoots.add(root);
            dlog("[SecondaryDrawer] captured extension root during main activation", JSON.stringify({
              tabId: root.getAttribute("data-spindle-drawer-tab"),
              extensionId: root.getAttribute("data-spindle-ext-id"),
              connected: root.isConnected
            }));
          }
        }
      }
    }
  };
  const rootObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver(captureAddedRoots);
  rootObserver?.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-spindle-drawer-tab", "data-spindle-ext-id"]
  });
  const findNewlyMountedRoot = () => {
    const candidates = new Set(capturedRoots);
    for (const element of Array.from(document.querySelectorAll("[data-spindle-drawer-tab][data-spindle-ext-id]"))) {
      if (!beforeExtensionRoots.has(element))
        candidates.add(element);
    }
    const all = Array.from(candidates);
    const matchingTab = expectedTabId ? all.filter((element) => element.getAttribute("data-spindle-drawer-tab") === expectedTabId) : [];
    if (matchingTab.length === 1)
      return matchingTab[0];
    const matchingExtension = expectedExtensionId ? all.filter((element) => element.getAttribute("data-spindle-ext-id") === expectedExtensionId) : [];
    if (matchingExtension.length === 1)
      return matchingExtension[0];
    return all.length === 1 ? all[0] : null;
  };
  let capturedRoot = null;
  const findMountedRoot = () => {
    capturedRoot = capturedRoot || findRoot() || findNewlyMountedRoot();
    return capturedRoot;
  };
  const wasTargetHidden = targetButton.style.display === "none";
  if (wasTargetHidden)
    targetButton.style.display = "";
  const targetWasSelected = before.tabId === resolvedId || before.tabId === title;
  dlog("[SecondaryDrawer] mounting extension root via main activation", JSON.stringify({
    resolvedId,
    title,
    before,
    targetWasSelected,
    wasTargetHidden,
    expectedTabId,
    expectedExtensionId,
    storeEntry: hostTab ? { id: hostTab.id, extensionId: hostTab.extensionId, hasRoot: !!hostTab.root } : null
  }));
  let root = null;
  try {
    if (!before.open) {
      const toggle = findMainDrawerToggle2();
      if (toggle)
        toggle.click();
      else
        targetButton.click();
      await nextFrame();
    }
    const afterOpen = readHostMainDrawerState();
    dlog("[SecondaryDrawer] host state after opening for extension activation", JSON.stringify(afterOpen));
    if (afterOpen.tabId === resolvedId || afterOpen.tabId === title) {
      const handoffButton = findPrimaryRestoreButton(resolvePrimaryActiveTabId(), resolvedId, title);
      if (handoffButton) {
        const handoffId = handoffButton.getAttribute("data-tab-id") || handoffButton.getAttribute("title") || "";
        dlog("[SecondaryDrawer] deselecting rootless host extension before mount", JSON.stringify({
          resolvedId,
          handoffId,
          wasTargetHidden
        }));
        handoffButton.click();
        await nextFrame();
      } else {
        dwarn("[SecondaryDrawer] rootless selected extension has no main-tab handoff", {
          resolvedId
        });
      }
    }
    const beforeSelect = readHostMainDrawerState();
    if (beforeSelect.tabId !== resolvedId && beforeSelect.tabId !== title) {
      const liveTargetButton = findMainExtensionButton(resolvedId, title);
      dlog("[SecondaryDrawer] selecting host extension for mount", JSON.stringify({
        resolvedId,
        beforeSelect,
        originalButtonConnected: targetButton.isConnected,
        liveButtonFound: !!liveTargetButton,
        sameButton: liveTargetButton === targetButton,
        liveButtonDisplay: liveTargetButton?.style.display ?? null
      }));
      if (liveTargetButton) {
        if (liveTargetButton.style.display === "none")
          liveTargetButton.style.display = "";
        liveTargetButton.click();
      }
    }
    dlog("[SecondaryDrawer] host state after selecting extension", JSON.stringify(readHostMainDrawerState()));
    const deadline = Date.now() + 2500;
    let delayMs = 16;
    while (Date.now() < deadline) {
      root = findMountedRoot();
      if (root && root.tagName !== "BUTTON")
        break;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      delayMs = Math.min(125, delayMs * 2);
    }
    root = root && root.tagName !== "BUTTON" ? root : null;
    if (root)
      await nextFrame();
  } finally {
    if (rootObserver) {
      captureAddedRoots(rootObserver.takeRecords());
      rootObserver.disconnect();
    }
    root = root || findRoot() || findNewlyMountedRoot();
    if (before.tabId) {
      const desiredId = before.tabId === resolvedId || before.tabId === title ? resolvePrimaryActiveTabId() : before.tabId;
      const restoreButton = findPrimaryRestoreButton(desiredId, resolvedId, title);
      if (restoreButton) {
        const afterActivation = readHostMainDrawerState();
        const restoreId = restoreButton.getAttribute("data-tab-id") || restoreButton.getAttribute("title") || "";
        if (afterActivation.tabId !== restoreId)
          restoreButton.click();
      }
    }
    if (!before.open && isMainDrawerOpen()) {
      findMainDrawerToggle2()?.click();
    }
    await nextFrame();
    if (wasTargetHidden && !root)
      targetButton.style.display = "none";
  }
  if (root && root.tagName !== "BUTTON") {
    const currentRoot = findMountedRoot();
    return currentRoot && currentRoot.tagName !== "BUTTON" ? currentRoot : root;
  }
  dlog("[SecondaryDrawer] extension root did not mount after main activation", JSON.stringify({
    resolvedId,
    title,
    after: readHostMainDrawerState(),
    expectedTabId,
    expectedExtensionId,
    candidates: Array.from(capturedRoots).map((element) => ({
      tabId: element.getAttribute("data-spindle-drawer-tab"),
      extensionId: element.getAttribute("data-spindle-ext-id"),
      connected: element.isConnected
    }))
  }));
  return null;
}
function scheduleFailedExtensionPlacementRollback(resolvedId, facadeKey) {
  showMainTabButton(resolvedId);
  if (_restoringFromLayout) {
    dlog("[SecondaryDrawer] retaining rootless extension assignment during layout restore", {
      resolvedId
    });
    return;
  }
  setTimeout(() => {
    Promise.resolve().then(() => (init_dispatch(), {})).then(({}) => {
      if (!getModel()) {
        deleteTabAssignment(resolvedId);
        return;
      }
      if (getTabSidebar(facadeKey) !== "secondary")
        return;
      return dispatch({
        t: "move",
        key: facadeKey,
        to: "primary",
        index: -1,
        activateDest: false
      });
    }).catch((err) => {
      dwarn("[SecondaryDrawer] failed extension placement rollback threw:", err);
    });
  }, 0);
}
async function assignExtensionTabToSecondary(ctx) {
  const { tabId, tab, resolvedId, facadeKey, iconSvg, shortName, deferActivation } = ctx;
  const assignmentSideAtStart = getTabSidebar(facadeKey);
  setTabAssignment(resolvedId, "secondary");
  if (_state2 === "closed" && !isSecondarySidebarOpen() && !isMobileViewport() && !isRestoringFromLayout()) {
    await openSecondarySidebar();
    _state2 = "open";
  }
  const secondaryContent = getSecondaryWrapper()?.querySelector(".sidebar-ux-panel-content") ?? null;
  const bareId = resolvedId.includes(":") ? resolvedId.replace(/:\d+$/, "").split(":").pop() ?? resolvedId : resolvedId;
  const existingRoot = secondaryContent?.querySelector(`[data-canvas-moved="${CSS.escape(resolvedId)}"]`) ?? secondaryContent?.querySelector(`[data-canvas-moved="${CSS.escape(bareId)}"]`);
  if (existingRoot) {
    const storeTabForButton = findStoreTab(resolvedId) || findStoreTab(tabId) || findStoreTab(tab.title);
    hideMainTabButton(resolvedId);
    await finalizeAssignToSecondary({
      resolvedId,
      title: tab.title || storeTabForButton?.title || resolvedId,
      root: existingRoot,
      iconSvg: iconSvg || tab.button?.querySelector("svg")?.outerHTML || storeTabForButton?.iconSvg,
      shortName: shortName || readMainButtonShortName(tab.button) || storeTabForButton?.shortName,
      deferActivation,
      wireAssignment: false,
      openOnClosed: false,
      facadeKey,
      setActiveWhenReady: ctx.setActiveWhenReady ?? true
    });
    return;
  }
  const secondaryWrapper = getSecondaryWrapper();
  const secondaryContentMain = secondaryWrapper?.querySelector(".sidebar-ux-panel-content");
  const storeTab = findStoreTab(resolvedId) || findStoreTab(tabId) || findStoreTab(tab.title);
  if (!secondaryContentMain) {
    dwarn("[SecondaryDrawer] cannot place extension root: secondary content missing", {
      resolvedId,
      title: tab.title
    });
    scheduleFailedExtensionPlacementRollback(resolvedId, facadeKey);
    return;
  }
  const findHostStoreTab = () => {
    const hostStoreTabs = getHostStoreTabs();
    return hostStoreTabs.find((item) => item.id === resolvedId) || hostStoreTabs.find((item) => item.id === tabId) || hostStoreTabs.find((item) => item.title === tab.title) || null;
  };
  const findRealRoot = () => {
    const fiberTab = findHostStoreTab();
    const storeRoot = fiberTab?.root && fiberTab.root !== tab.button ? fiberTab.root : null;
    if (storeRoot?.isConnected && storeRoot.tagName !== "BUTTON")
      return storeRoot;
    const stampedIds = [fiberTab?.id, resolvedId, tabId].filter((id) => !!id);
    for (const id of stampedIds) {
      const stampedRoot = document.querySelector(`[data-spindle-drawer-tab="${CSS.escape(id)}"]`);
      if (stampedRoot?.isConnected && stampedRoot.tagName !== "BUTTON")
        return stampedRoot;
    }
    return null;
  };
  let realRoot = findRealRoot();
  if (!realRoot) {
    try {
      realRoot = await mountExtensionRootFromMain({
        resolvedId,
        title: tab.title || storeTab?.title || resolvedId,
        findRoot: findRealRoot
      });
    } catch (err) {
      dwarn("[SecondaryDrawer] extension main activation failed:", err);
      scheduleFailedExtensionPlacementRollback(resolvedId, facadeKey);
      return;
    }
  }
  const currentMainButton = findMainExtensionButton(resolvedId, tab.title || storeTab?.title || resolvedId);
  const currentSide = getTabSidebar(facadeKey);
  const movedBackDuringMount = assignmentSideAtStart === "secondary" && currentSide !== "secondary";
  if (movedBackDuringMount || !currentMainButton?.isConnected) {
    showMainTabButton(resolvedId);
    dlog("[SecondaryDrawer] extension mount placement cancelled after host activation", JSON.stringify({
      resolvedId,
      initialSide: assignmentSideAtStart,
      currentSide,
      mainButtonFound: !!currentMainButton,
      hostStoreEntryFound: !!findHostStoreTab()
    }));
    return;
  }
  if (!realRoot || realRoot.tagName === "BUTTON") {
    dwarn("[SecondaryDrawer] extension root unavailable after main activation; placement did not complete", JSON.stringify({
      resolvedId,
      title: tab.title || storeTab?.title || resolvedId,
      mainButtonFound: !!currentMainButton,
      hostStoreEntryFound: !!findHostStoreTab()
    }));
    scheduleFailedExtensionPlacementRollback(resolvedId, facadeKey);
    return;
  }
  const root = realRoot;
  root.setAttribute("data-canvas-moved", resolvedId);
  if (root.parentElement !== secondaryContentMain) {
    secondaryContentMain.appendChild(root);
  }
  await nextFrame();
  if (!secondaryContentMain.contains(root)) {
    dlog("[SecondaryDrawer] host reclaimed extension root during activation restore; retrying DOM placement", {
      resolvedId,
      parentTag: root.parentElement?.tagName || null
    });
    secondaryContentMain.appendChild(root);
    await nextFrame();
  }
  if (!secondaryContentMain.contains(root)) {
    root.removeAttribute("data-canvas-moved");
    root.removeAttribute("data-canvas-active");
    dwarn("[SecondaryDrawer] host reclaimed extension root after DOM placement; placement did not complete", {
      resolvedId,
      title: tab.title || storeTab?.title || resolvedId
    });
    scheduleFailedExtensionPlacementRollback(resolvedId, facadeKey);
    return;
  }
  if (!deferActivation) {
    for (const child of Array.from(secondaryContentMain.children)) {
      if (child instanceof HTMLElement) {
        if (child === root) {
          child.setAttribute("data-canvas-active", "");
        } else {
          child.removeAttribute("data-canvas-active");
        }
      }
    }
  }
  setTabAssignment(resolvedId, "secondary");
  hideMainTabButton(resolvedId);
  await finalizeAssignToSecondary({
    resolvedId,
    title: tab.title || storeTab?.title || resolvedId,
    root,
    iconSvg: tab.button?.querySelector("svg")?.outerHTML || storeTab?.iconSvg,
    shortName: readMainButtonShortName(tab.button) || storeTab?.shortName,
    deferActivation,
    wireAssignment: false,
    openOnClosed: false,
    facadeKey,
    setActiveWhenReady: ctx.setActiveWhenReady ?? true
  });
  return;
}
async function assignBuiltInTabToSecondary(ctx) {
  const { tabId, tab, resolvedId, facadeKey, deferActivation } = ctx;
  const secondaryWrapper = getSecondaryWrapper();
  const secondaryContent = secondaryWrapper?.querySelector(".sidebar-ux-panel-content");
  const storeTab = findStoreTab(resolvedId) || findStoreTab(tabId) || findStoreTab(tab.title);
  const wSpindle = getHostBridge();
  const wSpindleUi = wSpindle?.ui;
  dlog(`[canvas-debug] ASSIGN_SEC_BUILTIN_ENTER tab=${resolvedId} hasStoreTab=${!!storeTab} hasSecondaryContent=${!!secondaryContent}`);
  let alreadyInSecondary = null;
  if (secondaryContent) {
    const idsToTry = resolvedId !== tabId ? [resolvedId, tabId] : [resolvedId];
    for (const id of idsToTry) {
      alreadyInSecondary = secondaryContent.querySelector(`[data-canvas-moved="${CSS.escape(id)}"]`);
      if (alreadyInSecondary)
        break;
    }
  }
  if (alreadyInSecondary) {
    dlog(`[canvas-debug] ASSIGN_SEC_BUILTIN_EARLY_RETURN tab=${resolvedId} branch=ALREADY_IN_SECONDARY`);
    const title = wSpindleUi?.getBuiltInTabTitle?.(tabId) || tab.title || storeTab?.title || resolvedId;
    await finalizeAssignToSecondary({
      resolvedId,
      title,
      root: alreadyInSecondary,
      iconSvg: tab.button?.querySelector("svg")?.outerHTML || alreadyInSecondary.querySelector("svg")?.outerHTML,
      shortName: readMainButtonShortName(tab.button) || storeTab?.shortName,
      deferActivation,
      wireAssignment: true,
      openOnClosed: ctx.openOnClosed ?? true,
      facadeKey,
      setActiveWhenReady: ctx.setActiveWhenReady ?? false
    });
    return;
  }
  if (!secondaryContent) {
    dwarn("[SecondaryDrawer] assignToSecondary: secondary content missing; cannot place built-in.", {
      tabId,
      resolvedId
    });
    return;
  }
  let root;
  let placedViaHost = false;
  if (wSpindleUi?.getBuiltInTabRoot) {
    await Promise.resolve().then(() => init_builtin_move());
    root = await moveBuiltInTabToSecondaryContainer({
      tabId,
      deferActivation
    });
    placedViaHost = !!root;
  }
  if (!root && storeTab?.root && storeTab.extensionId) {
    root = storeTab.root;
    if (root.parentElement !== secondaryContent) {
      secondaryContent.appendChild(root);
    }
    root.setAttribute("data-canvas-moved", resolvedId);
    dlog(`[canvas-debug] ASSIGN_SEC_BUILTIN_STORE_REPARENT tab=${resolvedId} branch=STORE_ROOT`);
  }
  if (!root) {
    dwarn("[SecondaryDrawer] assignToSecondary: built-in tab not placed (host location write failed, DOM reparent failed, or root missing).", { tabId, resolvedId, hasGetRoot: !!wSpindleUi?.getBuiltInTabRoot });
    return;
  }
  if (!deferActivation) {
    for (const child of Array.from(secondaryContent.children)) {
      if (child instanceof HTMLElement) {
        if (child === root || child.getAttribute("data-canvas-moved") === resolvedId) {
          child.setAttribute("data-canvas-active", "");
        } else if (child.hasAttribute("data-canvas-moved")) {
          child.removeAttribute("data-canvas-active");
        }
      }
    }
  }
  const title = wSpindleUi?.getBuiltInTabTitle?.(tabId) || tab.title || storeTab?.title || resolvedId;
  const iconSvg = tab.button?.querySelector("svg")?.outerHTML || root.querySelector("svg")?.outerHTML;
  const shortName = readMainButtonShortName(tab.button) || storeTab?.shortName;
  if (placedViaHost) {
    try {
      const m = await Promise.resolve().then(() => (init_main_mirror_drawer(), {}));
      if (isMainMirrorActive())
        ensureHostContentParkedPublic();
    } catch {}
  }
  await finalizeAssignToSecondary({
    resolvedId,
    title,
    root,
    iconSvg,
    shortName,
    deferActivation,
    wireAssignment: true,
    openOnClosed: ctx.openOnClosed ?? true,
    facadeKey,
    setActiveWhenReady: ctx.setActiveWhenReady ?? false
  });
}
async function assignToSecondary(tabId, opts) {
  const deferActivation = isRestoringFromLayout() || isSuppressAutoActivation();
  if (!ensureSecondaryShellMounted({ initialOpen: false })) {
    dwarn(`[SecondaryDrawer] assignToSecondary: secondary shell unavailable; skip "${tabId}"`);
    return;
  }
  let tab = drawerObserver.getTab(tabId);
  let iconSvg;
  let shortName;
  if (!tab) {
    const storeTab = findStoreTab(tabId);
    if (!storeTab) {
      dwarn(`[SecondaryDrawer] assignToSecondary: tab ${tabId} not found in DrawerObserver or store`);
      return;
    }
    const button = findMainTabButton(storeTab.title);
    if (!button) {
      dwarn(`[SecondaryDrawer] assignToSecondary: tab ${tabId} found in store but no main sidebar button (title="${storeTab.title}")`);
      return;
    }
    tab = {
      tabId: storeTab.id,
      button,
      extensionId: storeTab.extensionId,
      title: storeTab.title,
      key: keyForTabShape(storeTab.id, storeTab.extensionId, storeTab.title),
      titles: new Set([storeTab.title])
    };
    iconSvg = storeTab.iconSvg;
    shortName = storeTab.shortName;
  } else {
    iconSvg = tab.button.querySelector("svg")?.outerHTML;
  }
  const resolvedId = tab.tabId;
  dlog(`[SecondaryDrawer] assigning ${resolvedId} to secondary (ext=${tab.extensionId})`);
  const facadeKey = opts?.facadeKey ?? tab.key;
  let isExtensionTab = isExtensionKey(facadeKey) || !!tab.extensionId && tab.extensionId !== "unknown";
  if (!isExtensionTab || !tab.extensionId || tab.extensionId === "unknown" || tab.tabId === tab.title) {
    if (!tab)
      return;
    const t = tab;
    const hostStoreTabs = getHostStoreTabs();
    const storeTab = hostStoreTabs.find((x) => x.id === tabId) || hostStoreTabs.find((x) => x.id === t.tabId) || hostStoreTabs.find((x) => x.title === t.title);
    if (storeTab?.extensionId && storeTab.extensionId !== "unknown") {
      dlog("[SecondaryDrawer] assignToSecondary: observer entry stale — upgraded from store", {
        fromId: t.tabId,
        toId: storeTab.id,
        extFrom: t.extensionId,
        extTo: storeTab.extensionId
      });
      tab = {
        ...tab,
        tabId: storeTab.id,
        extensionId: storeTab.extensionId,
        title: storeTab.title,
        titles: new Set([storeTab.title])
      };
      iconSvg = iconSvg ?? storeTab.iconSvg;
      shortName = shortName ?? storeTab.shortName;
      isExtensionTab = true;
    }
  }
  const ctx = {
    tabId,
    tab,
    resolvedId: tab.tabId,
    facadeKey,
    iconSvg,
    shortName,
    deferActivation,
    openOnClosed: opts?.openOnClosed,
    setActiveWhenReady: opts?.setActiveWhenReady
  };
  if (isExtensionTab) {
    await assignExtensionTabToSecondary(ctx);
  } else {
    await assignBuiltInTabToSecondary(ctx);
  }
}
async function unassignFromSecondary(tabId) {
  dlog(`[SecondaryDrawer] unassigning ${tabId} from secondary`);
  let resolvedShowId = tabId;
  let resolvedExtId;
  findStoreData(true);
  const _tabs = getDrawerTabs();
  const _bySegment = _tabs.find((t) => t.id.includes(`:tab:${tabId}:`) || t.id === tabId);
  if (_bySegment) {
    resolvedShowId = _bySegment.id;
    resolvedExtId = _bySegment.extensionId;
  } else {
    const storeTab = findStoreTab(tabId);
    if (storeTab) {
      resolvedShowId = storeTab.id;
      resolvedExtId = storeTab.extensionId;
    } else {
      dwarn(`[SecondaryDrawer] unassign: could not resolve bare id "${tabId}" to composite id; known tabs=`, _tabs.map((t) => ({ id: t.id, title: t.title })));
    }
  }
  const bridge = getHostBridge();
  const bridgeUi = bridge?.ui;
  let bridgeRoot;
  try {
    bridgeRoot = bridgeUi?.getBuiltInTabRoot?.(tabId) || (resolvedShowId !== tabId ? bridgeUi?.getBuiltInTabRoot?.(resolvedShowId) : undefined);
  } catch {
    bridgeRoot = undefined;
  }
  const isBuiltIn = bridgeRoot != null || !!(bridgeUi?.getBuiltInTabTitle?.(tabId) || (resolvedShowId !== tabId ? bridgeUi?.getBuiltInTabTitle?.(resolvedShowId) : undefined));
  const _secondaryContentForUnassign = getSecondaryWrapper()?.querySelector(".sidebar-ux-panel-content");
  let _movedRoot = null;
  if (_secondaryContentForUnassign) {
    const idsToTry = resolvedShowId !== tabId ? [resolvedShowId, tabId] : [resolvedShowId];
    for (const id of idsToTry) {
      _movedRoot = _secondaryContentForUnassign.querySelector(`[data-canvas-moved="${CSS.escape(id)}"]:not([data-canvas-secondary])`);
      if (_movedRoot)
        break;
    }
  }
  if (isBuiltIn) {
    const hostTabId = bridgeRoot?.getAttribute?.("data-tab-id") || tabId;
    let hostResetOk = false;
    try {
      await Promise.resolve().then(() => init_host_tab_location());
      const result = requestHostTabToMain(hostTabId);
      hostResetOk = result.ok;
      if (!result.ok) {
        dwarn(`[SecondaryDrawer] unassign: could not reset tabLocations for ${hostTabId} (via=${result.via})`);
      }
    } catch (err) {
      dwarn(`[SecondaryDrawer] unassign: requestHostTabToMain failed for ${hostTabId}:`, err);
    }
    await Promise.resolve().then(() => init_builtin_move());
    const domPlaced = isDomPlacedBuiltIn(hostTabId) || isDomPlacedBuiltIn(tabId) || !!_movedRoot?.hasAttribute?.(CANVAS_DOM_PLACED_ATTR) || !!bridgeRoot?.hasAttribute?.(CANVAS_DOM_PLACED_ATTR);
    if (domPlaced || !hostResetOk && _movedRoot) {
      restoreDomPlacedBuiltInToMain(hostTabId, _movedRoot || bridgeRoot);
      if (tabId !== hostTabId) {
        await Promise.resolve().then(() => init_builtin_move());
        clearDomPlacedBuiltIn(tabId);
      }
    } else {
      const clearAttrs = (el) => {
        if (!el)
          return;
        el.removeAttribute("data-canvas-moved");
        el.removeAttribute("data-canvas-active");
        el.removeAttribute(CANVAS_DOM_PLACED_ATTR);
      };
      clearAttrs(_movedRoot);
      clearAttrs(bridgeRoot);
      if (!_movedRoot && typeof document !== "undefined") {
        const idsToTry = resolvedShowId !== tabId ? [resolvedShowId, tabId] : [resolvedShowId];
        for (const id of idsToTry) {
          const residual = document.querySelector(`[data-canvas-moved="${CSS.escape(id)}"]:not([data-canvas-secondary])`);
          if (residual) {
            clearAttrs(residual);
            break;
          }
        }
      }
    }
  } else if (_movedRoot) {
    let hostResetOk = false;
    try {
      await Promise.resolve().then(() => init_host_tab_location());
      const result = requestHostTabToMain(resolvedShowId);
      hostResetOk = result.ok;
      dlog("[SecondaryDrawer] unassignExtensionTab: requestHostTabToMain", {
        tabId: resolvedShowId,
        ok: result.ok,
        via: result.via
      });
    } catch (err) {
      dwarn(`[SecondaryDrawer] unassignExtensionTab: requestHostTabToMain failed for ${resolvedShowId}:`, err);
    }
    if (!hostResetOk) {
      if (_movedRoot.parentElement) {
        try {
          _movedRoot.parentElement.removeChild(_movedRoot);
        } catch {}
      }
    }
    _movedRoot.removeAttribute("data-canvas-moved");
    _movedRoot.removeAttribute("data-canvas-active");
    _movedRoot.style?.removeProperty?.("position");
    _movedRoot.style?.removeProperty?.("inset");
    _movedRoot.style?.removeProperty?.("display");
  } else if (typeof document !== "undefined") {
    const idsToTry = resolvedShowId !== tabId ? [resolvedShowId, tabId] : [resolvedShowId];
    for (const id of idsToTry) {
      const residual = document.querySelector(`[data-canvas-moved="${CSS.escape(id)}"]:not([data-canvas-secondary])`);
      if (residual) {
        residual.removeAttribute("data-canvas-moved");
        residual.removeAttribute("data-canvas-active");
        break;
      }
    }
  }
  deleteTabAssignment(tabId);
  if (resolvedShowId !== tabId) {
    deleteTabAssignment(resolvedShowId);
  }
  removeSecondaryTabButton(tabId);
  const activeId = getActiveSecondaryTabId();
  if (activeId === tabId || activeId === resolvedShowId) {
    _activeTabId = null;
    setActiveSecondaryTabId(null);
    clearSecondaryTabButtonActive();
  }
  showMainTabButton(resolvedShowId);
  try {
    const m = await Promise.resolve().then(() => (init_main_tab_pin(), {}));
    reconcileMainTabListPin();
  } catch {}
  if (getTabAssignments().size === 0) {
    _state2 = "closed";
    _activeTabId = null;
    setActiveSecondaryTabId(null);
    closeSecondarySidebar();
    updateDrawerTabVisibility();
  }
}
function activateSecondaryTab(tabId) {
  _activeTabId = tabId;
  _state2 = "tab_active";
  showSecondaryTab(tabId);
}
function markDrawerOpenState(open) {
  if (open) {
    _state2 = _activeTabId ? "tab_active" : "open";
  } else {
    _state2 = "closed";
  }
}
function teardownSecondaryDrawer() {
  _state2 = "closed";
  _activeTabId = null;
  setActiveSecondaryTabId(null);
}
var _state2 = "closed", _activeTabId = null, _restoringFromLayout = false, _suppressAutoActivation = false;
var init_secondary_drawer = __esm(() => {
  init_drawer_observer();
  init_buttons();
  init_assignment();
  init_active_tab();
  init_secondary();
  init_store();
  init_log();
  init_mobile_exclusion();
});

// src/tabs/owned-commit.ts
function plannedMovesForCommit(model, desiredSide) {
  const moves = [];
  for (const [key, side] of desiredSide) {
    const current = sideOfKey(model, key);
    if (current && current !== side)
      moves.push({ key, to: side });
  }
  return moves;
}
function missingSecondaryButtonKeys(model, desiredSide, resolve, hasButton) {
  const missing = [];
  for (const [key, side] of desiredSide) {
    if (side !== "secondary")
      continue;
    if (sideOfKey(model, key) !== "secondary")
      continue;
    const liveId = resolve(key);
    if (liveId && !hasButton(liveId))
      missing.push({ key, to: "secondary" });
  }
  return missing;
}
async function commitDraftToOwnedModel(draft, activeAtGestureStart, opts) {
  if (isModeSwitchBarrierActive()) {
    return { ok: false, error: "mode-switch-in-progress", superseded: true };
  }
  const host = getHost();
  if (!host)
    return { ok: false, error: "Canvas tab model is not ready." };
  try {
    const commitBaseModel = getModel();
    const observedBeforeRebase = host.observe();
    await dispatchBatch([{ t: "syncFromHost", observed: host.observe() }]);
    const model = getModel();
    if (!model)
      return { ok: false, error: "Canvas tab model is not ready." };
    dlog("[owned-commit] rebased", {
      primary: model.primary,
      secondary: model.secondary
    });
    const keyFor = (id) => host.findKey(id);
    const primary = resolveKeys(draft.primaryIds, keyFor);
    const secondary = resolveKeys(draft.secondaryIds, keyFor);
    const hidden = new Set(resolveKeys([...draft.hiddenIds], keyFor));
    if (primary.length !== draft.primaryIds.length || secondary.length !== draft.secondaryIds.length) {
      dlog("[owned-commit] resolution failed — rolling back rebase", {
        expectedPrimary: draft.primaryIds.length,
        gotPrimary: primary.length,
        expectedSecondary: draft.secondaryIds.length,
        gotSecondary: secondary.length
      });
      await dispatchBatch([{ t: "syncFromHost", observed: observedBeforeRebase }]);
      return { ok: false, error: "A tab changed while Configure Tabs was open. Please retry." };
    }
    const intents = [];
    if (draft.drawerSide !== model.side) {
      dlog("[owned-commit] drawer side swap requested", {
        draftSide: draft.drawerSide,
        modelSide: model.side
      });
      intents.push({ t: "swapSides" });
    }
    const desiredSide = new Map;
    for (const key of primary)
      desiredSide.set(key, "primary");
    for (const key of secondary)
      desiredSide.set(key, "secondary");
    for (const [key, side] of desiredSide) {
      const current = sideOfKey(model, key);
      if (current && current !== side) {
        intents.push({
          t: "move",
          key,
          to: side,
          index: visibleKeys(model, side).length,
          activateDest: false
        });
      }
    }
    dlog("[owned-commit] reorder index context", {
      hiddenCount: hidden.size,
      hiddenKeys: [...hidden],
      primaryCount: primary.length,
      secondaryCount: secondary.length,
      visiblePrimary: model.primary.filter((k) => !hidden.has(k)).length,
      visibleSecondary: model.secondary.filter((k) => !hidden.has(k)).length
    });
    for (const [side, keys] of [["primary", primary], ["secondary", secondary]]) {
      for (let index = 0;index < keys.length; index++) {
        const key = keys[index];
        intents.push({ t: "reorder", key, side, index });
      }
    }
    for (const key of [...model.primary, ...model.secondary]) {
      intents.push({ t: "setHidden", key, hidden: hidden.has(key) });
    }
    for (const key of model.closed) {
      if (model.hidden.includes(key) && !hidden.has(key)) {
        intents.push({ t: "setClosed", key, closed: false });
      }
    }
    if (commitBaseModel) {
      const activeBeforeRebase = activeAtGestureStart ?? activeSelection(observedBeforeRebase);
      for (const source of ["primary", "secondary"]) {
        const active = activeBeforeRebase[source];
        if (!active || hidden.has(active))
          continue;
        const destination = desiredSide.get(active);
        if (destination === source) {
          intents.push({ t: "activate", key: active, side: source });
          continue;
        }
        if (destination) {
          const replacement = activeAfterRemoval(commitBaseModel, source, active);
          if (replacement && !hidden.has(replacement)) {
            intents.push({ t: "activate", key: replacement, side: source });
          }
          const destinationActive = activeBeforeRebase[destination];
          if (destinationActive && destinationActive !== active && !hidden.has(destinationActive)) {
            intents.push({ t: "activate", key: destinationActive, side: destination });
          }
        }
      }
    }
    if (isModeSwitchBarrierActive()) {
      return { ok: false, error: "mode-switch-in-progress", superseded: true };
    }
    dlog("[owned-commit] dispatching", {
      intents,
      primary,
      secondary
    });
    const plannedMoves = plannedMovesForCommit(commitBaseModel ?? model, desiredSide);
    if (typeof document !== "undefined") {
      try {
        await Promise.resolve().then(() => init_buttons());
        await Promise.resolve().then(() => init_secondary());
        const missing = missingSecondaryButtonKeys(model, desiredSide, (key) => host.resolve(key), (liveId) => {
          const content = getSecondaryWrapper()?.querySelector(".sidebar-ux-panel-content");
          return !!content?.querySelector(`[data-canvas-moved="${cssEscape2(liveId)}"]`);
        });
        if (missing.length > 0) {
          dlog("[owned-commit] placement pass: model-vs-DOM divergence healed", {
            missing: missing.map((m) => m.key)
          });
          plannedMoves.push(...missing);
        }
      } catch (err) {
        dwarn("[owned-commit] divergence heal failed:", err);
      }
    }
    const mirrorChrome = new Map;
    const secondaryChrome = new Map;
    if (!opts?.skipChrome) {
      for (const move of plannedMoves) {
        const liveId = host.resolve(move.key);
        if (!liveId)
          continue;
        if (move.to === "secondary") {
          mirrorChrome.set(move.key, await captureMainMirrorMoveChrome(liveId, "secondary"));
        } else {
          secondaryChrome.set(move.key, await captureSecondaryNeighborForMove(liveId));
        }
      }
    }
    await dispatchBatch(intents);
    const committed = getModel();
    dlog("[owned-commit] committed", {
      primary: committed?.primary,
      secondary: committed?.secondary
    });
    if (plannedMoves.length > 0 && typeof document !== "undefined") {
      try {
        const drawer = await Promise.resolve().then(() => (init_secondary_drawer(), {}));
        setSuppressAutoActivation(true);
        let placed = 0;
        const failed = [];
        try {
          for (const move of plannedMoves) {
            const liveId = host.resolve(move.key);
            if (!liveId) {
              dlog("[owned-commit] placement pass: host.resolve returned null", {
                key: move.key,
                to: move.to
              });
              continue;
            }
            try {
              if (move.to === "secondary") {
                await assignToSecondary(liveId, {
                  facadeKey: move.key,
                  openOnClosed: false,
                  setActiveWhenReady: false
                });
                if (isExtensionKey(move.key)) {
                  await Promise.resolve().then(() => init_secondary());
                  await Promise.resolve().then(() => init_buttons());
                  const content = getSecondaryWrapper()?.querySelector(".sidebar-ux-panel-content");
                  const rootPresent = !!content?.querySelector(`[data-canvas-moved="${cssEscape2(liveId)}"]`);
                  if (!rootPresent) {
                    failed.push(move.key);
                    dwarn("[owned-commit] placement returned without secondary root", {
                      key: move.key,
                      liveId,
                      secondaryContentFound: !!content
                    });
                    continue;
                  }
                }
              } else {
                await unassignFromSecondary(liveId);
              }
              placed++;
            } catch (err) {
              failed.push(move.key);
              dwarn("[owned-commit] placement failed for", move.key, String(err));
            }
          }
        } finally {
          setSuppressAutoActivation(false);
        }
        dlog("[owned-commit] placement pass", {
          moves: plannedMoves.length,
          placed,
          failed,
          toSecondary: plannedMoves.filter((m) => m.to === "secondary").map((m) => m.key),
          toPrimary: plannedMoves.filter((m) => m.to === "primary").map((m) => m.key)
        });
        const modelAfter = getModel();
        if (modelAfter && modelAfter.secondary.length > 0) {
          await Promise.resolve().then(() => init_buttons());
          const ids = modelAfter.secondary.map((k) => host.resolve(k)).filter((id) => !!id);
          if (secondaryTabButtonsReady(ids))
            reorderSecondaryTabButtons(ids);
        }
      } catch (err) {
        dwarn("[owned-commit] placement pass failed:", err);
      }
    }
    if (!opts?.skipChrome) {
      for (const move of plannedMoves) {
        const liveId = host.resolve(move.key);
        if (!liveId)
          continue;
        try {
          if (move.to === "secondary") {
            await applyMainMirrorMoveChrome(mirrorChrome.get(move.key) ?? { neighborBtn: null, reassertId: null }, liveId);
          } else {
            await applySecondaryNeighborHandoff(secondaryChrome.get(move.key) ?? { neighborBtn: null }, liveId);
          }
        } catch (err) {
          dwarn("[owned-commit] chrome handoff failed for", move.key, String(err));
        }
      }
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
function resolveKeys(ids, resolve) {
  const keys = [];
  for (const id of ids) {
    const key = resolve(id);
    if (key)
      keys.push(key);
  }
  return keys;
}
function activeSelection(world) {
  return {
    primary: world.tabs.find((tab) => tab.location === "primary" && tab.isActiveInPrimary)?.key ?? null,
    secondary: world.tabs.find((tab) => tab.location === "secondary" && tab.isActiveInSecondary)?.key ?? null
  };
}
var init_owned_commit = __esm(() => {
  init_dispatch();
  init_log();
  init_mode_transition();
});

// src/tabs/live-tab-order.ts
function readVisibleTabIdsFromList(list) {
  if (!list)
    return [];
  const out = [];
  for (const el of Array.from(list.querySelectorAll('button[data-tab-id], button.sidebar-ux-main-tab-mirror-btn, button[class*="tabBtnExtension"]'))) {
    if (isSettingsButton(el))
      continue;
    if (el.style?.display === "none")
      continue;
    const hasAttr = el.getAttribute("data-tab-id") !== null;
    const id = buttonTabId(el);
    if (id) {
      if (!hasAttr && !_titleResolvedLogged.has(id)) {
        _titleResolvedLogged.add(id);
        dlog("[live-order] no data-tab-id button counted via title fallback", {
          id,
          title: el.getAttribute("title") || el.getAttribute("aria-label") || null,
          cls: String(el.className || ""),
          parentCls: el.parentElement ? String(el.parentElement.className || "") : null
        });
      }
      out.push(id);
    }
  }
  return out;
}
function readLivePrimaryTabIds() {
  const mirrorMain = document.querySelector(".sidebar-ux-main-tab-list-mirror .sidebar-ux-tab-list-main");
  if (mirrorMain)
    return readVisibleTabIdsFromList(mirrorMain);
  const sidebar = getMainSidebar();
  if (!sidebar)
    return [];
  const tabList = sidebar.querySelector('[class*="tabListWrap"] > [class*="tabList"]') || sidebar.querySelector('[class*="tabList"]');
  return readVisibleTabIdsFromList(tabList);
}
function readLiveSecondaryTabIds() {
  return readVisibleTabIdsFromList(getSecondaryTabList());
}
var _titleResolvedLogged;
var init_live_tab_order = __esm(() => {
  init_buttons();
  init_secondary();
  init_log();
  _titleResolvedLogged = new Set;
});

// node_modules/preact/jsx-runtime/dist/jsxRuntime.module.js
function u3(e, t, n, o, i, u) {
  t || (t = {});
  var a, c, p = t;
  if ("ref" in p)
    for (c in p = {}, t)
      c == "ref" ? a = t[c] : p[c] = t[c];
  var l2 = { type: e, props: p, key: n, ref: a, __k: null, __: null, __b: 0, __e: null, __c: null, constructor: undefined, __v: --f3, __i: -1, __u: 0, __source: i, __self: u };
  if (typeof e == "function" && (a = e.defaultProps))
    for (c in a)
      p[c] === undefined && (p[c] = a[c]);
  return l.vnode && l.vnode(l2), l2;
}
var f3 = 0;
var init_jsxRuntime_module = __esm(() => {
  init_preact_module();
  init_preact_module();
});

// src/tabs/unhide-vanilla.ts
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function waitForPaint() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== "function") {
      setTimeout(resolve, 0);
      return;
    }
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}
async function ensureVanillaTabsUnhiddenBeforeConfigure() {
  await _ensureBeforeConfigure?.();
}
function startUnhideVanillaTabs() {
  if (_activeStop)
    return _activeStop;
  const generation = currentLifecycleGeneration();
  let stopped = false;
  let timer = null;
  let apiWrite = null;
  let apiWritePromise = null;
  let modelUnhideInFlight = false;
  const pendingModelUnhideIds = new Set;
  const reconcileOwnedHiddenTabs = async () => {
    if (stopped || !isLifecycleCurrent(generation) || modelUnhideInFlight || pendingModelUnhideIds.size === 0)
      return;
    modelUnhideInFlight = true;
    try {
      await Promise.resolve().then(() => init_dispatch());
      if (stopped || !isLifecycleCurrent(generation))
        return;
      const host = getHost();
      const model = getModel();
      if (!host || !model)
        return;
      const intents = [];
      const resolvedIds = [];
      for (const id of pendingModelUnhideIds) {
        const key = host.findKey(id);
        if (!key)
          continue;
        if (!model.hidden.includes(key)) {
          pendingModelUnhideIds.delete(id);
          continue;
        }
        intents.push({ t: "setHidden", key, hidden: false });
        resolvedIds.push(id);
      }
      if (intents.length === 0)
        return;
      await dispatchBatch(intents);
      for (const id of resolvedIds)
        pendingModelUnhideIds.delete(id);
    } catch (err) {
      dlog("[tabs] clearing host-originated model hides failed", String(err));
    } finally {
      modelUnhideInFlight = false;
    }
  };
  const check = () => {
    if (stopped || !isLifecycleCurrent(generation))
      return;
    let hostSettings;
    try {
      hostSettings = refreshHostDrawerSettings();
    } catch (err) {
      dlog("[tabs] refresh host settings for unhide failed", String(err));
      return;
    }
    const hostHidden = normalizeHiddenIds(hostSettings?.hiddenTabIds);
    for (const id of hostHidden)
      pendingModelUnhideIds.add(id);
    if (hostHidden.length > 0) {
      try {
        syncHiddenTabsFromHost({ unhideHostTabs: true });
      } catch (err) {
        dlog("[tabs] sync hidden tabs during unhide failed", String(err));
      }
      try {
        if (isHostDrawerSettingsWritable() && patchHostDrawerSettings({ hiddenTabIds: [] })) {
          dlog("[tabs] cleared Lumiverse hidden-tab list via store");
          reconcileOwnedHiddenTabs();
          return;
        }
      } catch (err) {
        dlog("[tabs] clearing Lumiverse hidden-tab list via store failed", String(err));
      }
      if (!apiWrite) {
        const controller = new AbortController;
        apiWrite = controller;
        const request = writeHostDrawerSettingsViaApi({ hiddenTabIds: [] }, controller.signal);
        apiWritePromise = request;
        request.then((ok) => {
          if (ok && !stopped && isLifecycleCurrent(generation)) {
            dlog("[tabs] cleared Lumiverse hidden-tab list via settings API");
          }
        }).finally(() => {
          if (apiWrite === controller) {
            apiWrite = null;
            if (apiWritePromise === request)
              apiWritePromise = null;
          }
        });
      }
    }
    reconcileOwnedHiddenTabs();
  };
  const ensureBeforeConfigure = async () => {
    if (stopped || !isLifecycleCurrent(generation))
      return;
    const deadline = Date.now() + CONFIGURE_READY_TIMEOUT_MS;
    while (!stopped && isLifecycleCurrent(generation)) {
      check();
      let latest;
      try {
        latest = refreshHostDrawerSettings();
      } catch (err) {
        dlog("[tabs] refresh host settings before Configure failed", String(err));
        return;
      }
      if (normalizeHiddenIds(latest?.hiddenTabIds).length === 0) {
        await waitForPaint();
        return;
      }
      if (Date.now() >= deadline)
        return;
      if (apiWritePromise) {
        await Promise.race([apiWritePromise.then(() => {
          return;
        }, () => {
          return;
        }), wait(100)]);
      } else {
        await wait(100);
      }
    }
  };
  _ensureBeforeConfigure = ensureBeforeConfigure;
  const stop = () => {
    if (stopped)
      return;
    stopped = true;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    apiWrite?.abort();
    apiWrite = null;
    apiWritePromise = null;
    pendingModelUnhideIds.clear();
    if (_ensureBeforeConfigure === ensureBeforeConfigure) {
      _ensureBeforeConfigure = null;
    }
    if (_activeStop === stop)
      _activeStop = null;
  };
  _activeStop = stop;
  check();
  timer = setInterval(check, CHECK_INTERVAL_MS);
  return stop;
}
var CHECK_INTERVAL_MS = 1000, CONFIGURE_READY_TIMEOUT_MS = 3500, _activeStop = null, _ensureBeforeConfigure = null;
var init_unhide_vanilla = __esm(() => {
  init_host_settings();
  init_log();
  init_canvas_hidden();
  init_hidden_tabs();
});

// src/persist/layout-repo.ts
function getBootLoadWindowMs() {
  return _windowMs;
}
function getBootLoadIntervalMs() {
  return _intervalMs;
}
function setLayoutRepoBackendCtx(ctx) {
  _ctx = ctx;
}
function isLayoutRepoArmed() {
  return _armed;
}
function armLayoutRepo() {
  _armed = true;
}
function disarmLayoutRepo() {
  _armed = false;
  for (const [id, { reject, timer }] of _pendingSaves) {
    clearTimeout(timer);
    _pendingSaves.delete(id);
    reject(new Error("layout repo disarmed"));
  }
}
function loadLayoutFromDisk() {
  const ctx = _ctx;
  if (!ctx)
    return Promise.resolve({ status: "error", reason: "no backend" });
  return new Promise((resolve) => {
    let settled = false;
    let unsub = null;
    let attempts = 0;
    const startedAt = Date.now();
    function attempt() {
      if (settled)
        return;
      const handler = (payload) => {
        if (payload.type !== "LAYOUT_DATA")
          return;
        if (settled)
          return;
        settled = true;
        if (typeof unsub === "function")
          unsub();
        const result = payload && typeof payload === "object" && "result" in payload ? payload.result : null;
        if (result && typeof result === "object" && (result.status === "ok" || result.status === "empty" || result.status === "error")) {
          bootStep(`layout-load-resolved`, `attempt ${attempts} after ${Date.now() - startedAt}ms (${result.status})`);
          resolve(result);
        } else {
          resolve({ status: "error", reason: "malformed response" });
        }
      };
      unsub = ctx.onBackendMessage(handler);
      attempts++;
      ctx.sendToBackend({ type: "LOAD_LAYOUT" });
      setTimeout(() => {
        if (settled)
          return;
        const elapsed = Date.now() - startedAt;
        if (elapsed < getBootLoadWindowMs()) {
          if (typeof unsub === "function")
            unsub();
          if (attempts > 1 && attempts % 5 === 1) {
            bootWarn(`layout-load-still-pending`, `attempt ${attempts} no response after ${elapsed}ms — transport not ready (WS connecting or worker spawning)`);
          }
          attempt();
        } else {
          settled = true;
          if (typeof unsub === "function")
            unsub();
          const reason = `load timed out after ${attempts} attempts (${elapsed}ms)`;
          bootWarn(`layout-load-timeout`, reason);
          resolve({ status: "error", reason });
        }
      }, getBootLoadIntervalMs());
    }
    attempt();
  });
}
function saveLayoutToDisk(layout) {
  const ctx = _ctx;
  if (!ctx)
    return Promise.resolve({ status: "error", reason: "no backend" });
  if (!_armed)
    return Promise.resolve({ status: "error", reason: "not armed" });
  const id = ++_saveCounter;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (_pendingSaves.has(id)) {
        _pendingSaves.delete(id);
        resolve({ status: "error", reason: "save timed out" });
      }
    }, 5000);
    _pendingSaves.set(id, { resolve, reject, timer });
    ctx.sendToBackend({ type: "SAVE_LAYOUT", layout, saveId: id });
  });
}
function __resolveLayoutSave(saveId, result) {
  const pending = _pendingSaves.get(saveId);
  if (!pending)
    return;
  _pendingSaves.delete(saveId);
  clearTimeout(pending.timer);
  pending.resolve(result);
}
function bindLayoutSaveResultBridge() {
  const ctx = _ctx;
  if (!ctx)
    return () => {};
  return ctx.onBackendMessage((payload) => {
    if (!payload || payload.type !== "SAVE_LAYOUT_RESULT")
      return;
    const saveId = typeof payload.saveId === "number" ? payload.saveId : 0;
    const result = payload.result;
    if (result && typeof result === "object" && (result.status === "ok" || result.status === "error")) {
      __resolveLayoutSave(saveId, result);
    }
  });
}
var BOOT_LOAD_WINDOW_MS = 15000, BOOT_LOAD_INTERVAL_MS = 1000, _windowMs, _intervalMs, _ctx = null, _armed = false, _saveCounter = 0, _pendingSaves;
var init_layout_repo = __esm(() => {
  init_boot_diag();
  _windowMs = BOOT_LOAD_WINDOW_MS;
  _intervalMs = BOOT_LOAD_INTERVAL_MS;
  _pendingSaves = new Map;
});

// src/persist/layout-load.ts
function isLoadInProgress() {
  return _loadInProgress;
}
function cancelLoadSavedLayout(options) {
  if (_loadCancel) {
    Promise.resolve().then(() => (init_persist_debug(), {})).then(({}) => {
      logPersistLoad("cancel", {
        reason: options?.preserveGuard ? "preserve-guard" : "cancel",
        loadInProgress: _loadInProgress
      });
    });
    _loadCancel();
  }
  _loadCancel = null;
  if (!options?.preserveGuard)
    _loadInProgress = false;
}
function cancelLayoutSave() {
  if (_saveLayoutTimer !== null) {
    clearTimeout(_saveLayoutTimer);
    _saveLayoutTimer = null;
  }
}
function flushPendingSaves() {
  flushSettingsSave();
  if (!isLayoutRepoArmed()) {
    logPersistSave("flush", null, { skipped: "not-armed", loadInProgress: _loadInProgress });
    return;
  }
  if (_loadInProgress) {
    logPersistSave("flush", null, { skipped: "load-in-progress", loadInProgress: _loadInProgress });
    return;
  }
  if (_saveLayoutTimer !== null) {
    clearTimeout(_saveLayoutTimer);
    _saveLayoutTimer = null;
  }
  syncPersistDebugToBackend((msg) => getBackendCtx()?.sendToBackend(msg));
  logPersistSave("flush", null, { loadInProgress: _loadInProgress });
  const layout = buildPersistedLayout();
  setLastLoadedLayout(layout);
}
var _loadInProgress = false, _loadCancel = null, _saveLayoutTimer = null;
var init_layout_load = __esm(() => {
  init_state();
  init_layout_repo();
  init_persist_debug();
  init_snapshot();
});

// src/layout/mode-profiles.ts
function buildSingleLayoutFromLiveHost() {
  try {
    const settings = getHostDrawerSettings() ?? {};
    const mainOpen = isMainDrawerOpen();
    let mainActiveTabId = null;
    if (mainOpen) {
      const active = getActiveTabId();
      if (active.state === "active")
        mainActiveTabId = active.id;
    }
    return {
      version: CANVAS_VERSION,
      primary: {
        open: mainOpen,
        width: readPrimaryWidthFallback(),
        tabId: mainActiveTabId ?? undefined
      },
      secondary: { open: false, width: 420, activeTabId: undefined },
      detachedTabs: [],
      tabOrder: Array.isArray(settings.tabOrder) ? settings.tabOrder.slice() : [],
      hiddenTabIds: Array.isArray(settings.hiddenTabIds) ? settings.hiddenTabIds.slice() : [],
      drawerSide: settings.side || getMainDrawerSide()
    };
  } catch {
    return {
      version: CANVAS_VERSION,
      primary: { open: false, width: 420, tabId: undefined },
      secondary: { open: false, width: 420, activeTabId: undefined },
      detachedTabs: [],
      tabOrder: [],
      hiddenTabIds: [],
      drawerSide: "left"
    };
  }
}
async function restoreSingleModeLayout(slot, host, opts) {
  try {
    bootstrapFromLayout(slot, host, CANVAS_VERSION, {
      persistWhilePending: opts?.persistWhilePending !== false,
      osActive: opts?.osActive
    });
    await flush();
  } catch (err) {
    return { ok: false, reason: `bootstrap: ${err instanceof Error ? err.message : String(err)}` };
  }
  try {
    const osActive = opts?.osActive ?? isOsModeEnabled();
    const restoreOpen = opts?.restoreOpen !== false;
    const restoreWidth = opts?.restoreWidth !== false;
    const open = !!slot.primary?.open;
    let tabId = slot.primary?.tabId ?? null;
    if (tabId && osActive && Array.isArray(slot.closedTabIds)) {
      const activeId = tabId;
      const closedActive = slot.closedTabIds.some((c) => typeof c === "string" && stripTabIdSuffix(c) === stripTabIdSuffix(activeId));
      if (closedActive)
        tabId = null;
    }
    if (tabId && !isTabKnownAndVisible(tabId)) {
      tabId = osActive ? null : pickSafeFallbackTabId();
    }
    if (open && !tabId && !osActive)
      tabId = pickSafeFallbackTabId();
    const width = getSettings().persistDrawerWidth && typeof slot.primary?.width === "number" ? slot.primary.width : undefined;
    restoreMainDrawerFromDom(open, tabId, restoreWidth ? width : undefined, {
      restoreOpen,
      restoreWidth
    });
  } catch (err) {
    return { ok: false, reason: `main drawer: ${err instanceof Error ? err.message : String(err)}` };
  }
  return { ok: true };
}
function readPrimaryWidthFallback() {
  if (typeof document === "undefined")
    return 420;
  try {
    const w = getMainDrawerWidth();
    return w > 0 ? w : 420;
  } catch {
    return 420;
  }
}
function isTabKnownAndVisible(tabId) {
  const tabs = getDrawerTabs();
  if (!tabs.some((t) => t.id === tabId)) {
    const bare = tabId.replace(/:\d+$/, "").split(":").pop() || tabId;
    if (!tabs.some((t) => t.id === bare))
      return false;
  }
  const settings = getHostDrawerSettings();
  const hidden = settings?.hiddenTabIds;
  if (Array.isArray(hidden) && hidden.includes(tabId))
    return false;
  if (typeof document !== "undefined") {
    const btn = findHostTabButton(tabId);
    if (btn && btn.style.display === "none")
      return false;
  }
  return true;
}
function pickSafeFallbackTabId() {
  const tabs = getDrawerTabs();
  if (tabs.length > 0) {
    const hidden = getHostDrawerSettings()?.hiddenTabIds;
    const hiddenArr = Array.isArray(hidden) ? hidden : [];
    for (const t of tabs) {
      if (!hiddenArr.includes(t.id))
        return t.id;
    }
  }
  if (typeof document === "undefined")
    return null;
  const sidebar = document.querySelector('[data-spindle-mount="sidebar"]');
  if (!sidebar)
    return null;
  for (const btn of Array.from(sidebar.querySelectorAll("button[data-tab-id], button[title]"))) {
    const el = btn;
    if (el.style.display === "none")
      continue;
    const id = el.getAttribute("data-tab-id") || el.getAttribute("title");
    if (id)
      return id;
  }
  return null;
}
function findHostTabButton(tabId) {
  if (typeof document === "undefined")
    return null;
  const sidebar = document.querySelector('[data-spindle-mount="sidebar"]');
  if (!sidebar)
    return null;
  const exact = sidebar.querySelector(`button[data-tab-id="${cssEscape(tabId)}"]`);
  if (exact)
    return exact;
  const title = sidebar.querySelector(`button[title="${cssEscape(tabId)}"]`);
  if (title)
    return title;
  if (tabId.includes(":")) {
    const bare = tabId.replace(/:\d+$/, "").split(":").pop();
    if (bare) {
      return sidebar.querySelector(`button[data-tab-id="${cssEscape(bare)}"]`);
    }
  }
  return null;
}
function cssEscape(s) {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(s);
  }
  return s.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}
var init_mode_profiles = __esm(() => {
  init_host_settings();
  init_store();
  init_active_tab();
  init_dispatch();
  init_main_persist();
  init_state();
});

// src/persist/layout-model.ts
function buildModelFromLayout(layout, findKey, side) {
  const model = createEmptyModel(side ?? "left");
  if (!layout)
    return model;
  const tabOrder = layout.tabOrder ?? [];
  const detached = layout.detachedTabs ?? [];
  const secondaryIds = new Set(detached.map((d) => d.tabId));
  const isSecondaryStoredId = (id) => {
    if (secondaryIds.has(id))
      return true;
    const base = stripTabIdSuffix(id);
    for (const secondaryId of secondaryIds) {
      if (stripTabIdSuffix(secondaryId) === base)
        return true;
    }
    return false;
  };
  const primary = [];
  const secondary = [];
  const unresolvedIds = [];
  const appendOnce = (list, key) => {
    if (!primary.includes(key) && !secondary.includes(key))
      list.push(key);
  };
  for (const storedId of tabOrder) {
    const key = resolveStoredId(storedId, findKey);
    if (!key) {
      unresolvedIds.push(storedId);
      continue;
    }
    appendOnce(isSecondaryStoredId(storedId) ? secondary : primary, key);
  }
  for (const d of detached) {
    const fromTitle = d.tabTitle ? resolveStoredId(d.tabTitle, findKey) : null;
    const key = fromTitle ?? resolveStoredId(d.tabId, findKey);
    if (key && !primary.includes(key) && !secondary.includes(key)) {
      appendOnce(secondary, key);
    }
  }
  const hidden = [];
  for (const storedId of layout.hiddenTabIds ?? []) {
    const key = resolveStoredId(storedId, findKey);
    if (key && (primary.includes(key) || secondary.includes(key)) && !hidden.includes(key)) {
      hidden.push(key);
    }
  }
  const menuHidden = [];
  for (const storedId of layout.menuHiddenTabIds ?? []) {
    const key = resolveStoredId(storedId, findKey);
    if (key && (primary.includes(key) || secondary.includes(key)) && !menuHidden.includes(key)) {
      menuHidden.push(key);
    }
  }
  const closed = [];
  for (const storedId of layout.closedTabIds ?? []) {
    const key = resolveStoredId(storedId, findKey);
    if (key && (primary.includes(key) || secondary.includes(key)) && !closed.includes(key)) {
      closed.push(key);
    }
  }
  const activePrimaryCandidate = layout.primary?.tabId ? resolveStoredId(layout.primary.tabId, findKey) : null;
  const activeSecondaryCandidate = layout.secondary?.activeTabId ? resolveStoredId(layout.secondary.activeTabId, findKey) : null;
  const activePrimary = activePrimaryCandidate && primary.includes(activePrimaryCandidate) && !hidden.includes(activePrimaryCandidate) && !closed.includes(activePrimaryCandidate) ? activePrimaryCandidate : null;
  const activeSecondary = activeSecondaryCandidate && secondary.includes(activeSecondaryCandidate) && !hidden.includes(activeSecondaryCandidate) && !closed.includes(activeSecondaryCandidate) ? activeSecondaryCandidate : null;
  const primaryOpen = layout.primary?.open ?? false;
  const primaryWidth = layout.primary?.width ?? 420;
  const secondaryOpen = layout.secondary?.open ?? false;
  const secondaryWidth = layout.secondary?.width ?? 420;
  return {
    version: 2,
    primary,
    secondary,
    hidden,
    menuHidden,
    closed,
    active: {
      primary: activePrimary ?? null,
      secondary: activeSecondary ?? null
    },
    drawers: {
      primary: { open: primaryOpen, width: primaryWidth },
      secondary: { open: secondaryOpen, width: secondaryWidth }
    },
    side: layout.drawerSide ?? side ?? "left"
  };
}
function serializeModelToSingleLayout(model, resolve, version) {
  return {
    version,
    primary: {
      open: model.drawers.primary.open,
      width: model.drawers.primary.width,
      tabId: model.active.primary ? resolve(model.active.primary) ?? undefined : undefined
    },
    secondary: { open: false, width: 420, activeTabId: undefined },
    detachedTabs: [],
    tabOrder: resolveList([...model.primary, ...model.secondary], resolve),
    hiddenTabIds: model.hidden.map((key) => resolve(key)).filter(Boolean),
    menuHiddenTabIds: model.menuHidden.map((key) => resolve(key)).filter(Boolean),
    closedTabIds: model.closed.map((key) => resolve(key)).filter(Boolean),
    drawerSide: model.side
  };
}
function foldLayoutToSingleShape(layout) {
  const detached = layout.detachedTabs ?? [];
  const order = Array.isArray(layout.tabOrder) ? [...layout.tabOrder] : [];
  for (const d of detached) {
    const id = d?.tabId;
    if (id && !order.includes(id))
      order.push(id);
  }
  return {
    ...layout,
    secondary: { open: false, width: 420, activeTabId: undefined },
    detachedTabs: [],
    tabOrder: order
  };
}
function layoutHasTabs(layout) {
  if (!layout)
    return false;
  return Array.isArray(layout.tabOrder) && layout.tabOrder.length > 0 || Array.isArray(layout.detachedTabs) && layout.detachedTabs.length > 0;
}
function slotResolves(slot, findKey) {
  if (!slot)
    return false;
  const ids = [];
  if (Array.isArray(slot.tabOrder)) {
    for (const id of slot.tabOrder)
      if (typeof id === "string")
        ids.push(id);
  }
  if (Array.isArray(slot.detachedTabs)) {
    for (const tab of slot.detachedTabs) {
      if (tab && typeof tab === "object") {
        const t = tab;
        if (typeof t.tabId === "string")
          ids.push(t.tabId);
        if (typeof t.tabTitle === "string")
          ids.push(t.tabTitle);
      }
    }
  }
  for (const id of ids) {
    if (findKey(id))
      return true;
  }
  return false;
}
function resolveStoredId(storedId, findKey) {
  const exact = findKey(storedId);
  if (exact)
    return exact;
  const stripped = stripTabIdSuffix(storedId);
  if (stripped === storedId)
    return null;
  return findKey(stripped) ?? null;
}
function serializeModelToLayout(model, resolve, version) {
  const primary = resolveList(model.primary, resolve);
  const secondary = resolveList(model.secondary, resolve);
  const tabOrder = [...primary, ...secondary];
  const detachedTabs = [
    ...model.secondary.map((key) => {
      const id = resolve(key);
      return id ? { tabId: id, tabTitle: key, sidebar: "secondary" } : null;
    })
  ].filter(Boolean);
  const hiddenTabIds = model.hidden.map((key) => resolve(key)).filter(Boolean);
  return {
    version,
    primary: {
      open: model.drawers.primary.open,
      width: model.drawers.primary.width,
      tabId: model.active.primary ? resolve(model.active.primary) ?? undefined : undefined
    },
    secondary: {
      open: model.drawers.secondary.open,
      width: model.drawers.secondary.width,
      activeTabId: model.active.secondary ? resolve(model.active.secondary) ?? undefined : undefined
    },
    detachedTabs,
    tabOrder,
    hiddenTabIds,
    menuHiddenTabIds: model.menuHidden.map((key) => resolve(key)).filter(Boolean),
    closedTabIds: model.closed.map((key) => resolve(key)).filter(Boolean),
    drawerSide: model.side
  };
}
function resolveList(keys, resolve) {
  return keys.map((key) => resolve(key)).filter(Boolean);
}
var init_layout_model = () => {};

// src/os/os-configure-gate.ts
function setOsConfigureWillRestore(value) {
  _osConfigureWillRestore = value;
}
function takeOsConfigureWillRestore() {
  const value = _osConfigureWillRestore;
  _osConfigureWillRestore = null;
  return value;
}
var _osConfigureWillRestore = null;

// src/os/os-mode.ts
function isMobileViewportLocal() {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 600px)").matches;
  } catch {
    return false;
  }
}
function syncOsMobileDrawerMode(opts) {
  if (!isInstanceActive())
    return Promise.resolve();
  const nested = !!opts?.nested;
  if (_mobileDrawerSync) {
    if (nested && !_mobileDrawerSyncNested) {
      _mobileDrawerSyncDirty = true;
      return runSyncOsMobileDrawerMode(true);
    }
    _mobileDrawerSyncDirty = true;
    return _mobileDrawerSync;
  }
  _mobileDrawerSyncNested = nested;
  _mobileDrawerSync = (async () => {
    let i = 0;
    do {
      _mobileDrawerSyncDirty = false;
      await runSyncOsMobileDrawerMode(nested);
    } while (_mobileDrawerSyncDirty && ++i < 5);
    while (_mobileDrawerSyncDirty && ++i < 5) {
      _mobileDrawerSyncDirty = false;
      await runSyncOsMobileDrawerMode(nested);
    }
  })().finally(() => {
    _mobileDrawerSync = null;
    if (_mobileDrawerSyncDirty) {
      _mobileDrawerSyncDirty = false;
      syncOsMobileDrawerMode({ nested: _mobileDrawerSyncNested });
    }
  });
  return _mobileDrawerSync;
}
async function runSyncOsMobileDrawerMode(nested = false) {
  const s = getSettings();
  const force = (!!s.osMode || !!s.taskbarMode && !!s.moveControlsToOuterEdge) && isMobileViewportLocal();
  if (force && s.secondSidebarEnabled) {
    if (!s.osForcedSingleDrawer)
      setSettings({ osForcedSingleDrawer: true });
    dlog("[os] mobile taskbar: forcing single-drawer mode");
    await Promise.resolve().then(() => init_second_drawer_mode());
    await requestSecondDrawerMode(false, nested ? { silent: true, nested: true } : { silent: true });
    return;
  }
  if (!force && s.osForcedSingleDrawer) {
    dlog("[os] mobile: restoring dual-drawer mode");
    await Promise.resolve().then(() => init_second_drawer_mode());
    await requestSecondDrawerMode(true, nested ? { nested: true } : undefined);
    if (getSettings().secondSidebarEnabled) {
      setSettings({ osForcedSingleDrawer: false });
    } else {
      dwarn("[os] mobile: dual restore did not land; keeping forced-single latch");
    }
  }
}
function getActiveSingleSlot() {
  return isOsModeEnabled() ? getOsSingleLayoutSlot() : getSingleLayoutSlot();
}
function getActiveDualSlot() {
  return isOsModeEnabled() ? getOsDualLayoutSlot() : getDualLayoutSlot();
}
function setActiveSingleSlot(layout) {
  if (isOsModeEnabled())
    setOsSingleLayoutSlot(layout);
  else
    setSingleLayoutSlot(layout);
}
function setActiveDualSlot(layout) {
  if (isOsModeEnabled())
    setOsDualLayoutSlot(layout);
  else
    setDualLayoutSlot(layout);
}
function activeModeIsDual() {
  const model = getModel();
  return !!model && model.secondary.length > 0;
}
function seedOsSlotFromLive(target) {
  const raw = snapshotOwnedModelLayout();
  if (!raw) {
    dlog("[os] enable seed: no live model serialization (boot/teardown) — slot stays empty");
    return;
  }
  const which = target ?? (activeModeIsDual() ? "dual" : "single");
  const layout = which === "single" ? foldLayoutToSingleShape(raw) : raw;
  if (which === "dual")
    setOsDualLayoutSlot(layout);
  else
    setOsSingleLayoutSlot(layout);
  dlog("[os] enable seed: OS slot written", {
    mode: which,
    tabs: Array.isArray(layout.detachedTabs) ? layout.detachedTabs.length : 0,
    tabOrder: Array.isArray(layout.tabOrder) ? layout.tabOrder.length : 0
  });
}
function snapshotOsSlotFromLive() {
  const layout = snapshotOwnedModelLayout();
  if (!layout)
    return;
  if (activeModeIsDual())
    setOsDualLayoutSlot(layout);
  else
    setOsSingleLayoutSlot(layout);
  dlog("[os] disable snapshot: OS slot written", {
    mode: activeModeIsDual() ? "dual" : "single",
    closed: Array.isArray(layout.closedTabIds) ? layout.closedTabIds.length : 0
  });
}
function entryOsSlot() {
  return isMobileViewportLocal() ? getOsSingleLayoutSlot() : activeModeIsDual() ? getOsDualLayoutSlot() : getOsSingleLayoutSlot();
}
function osEntrySlotHasTabs() {
  return layoutHasTabs(entryOsSlot());
}
function osExitSlotHasTabs() {
  const slot = getSettings().secondSidebarEnabled ? getDualLayoutSlot() : getSingleLayoutSlot();
  return layoutHasTabs(slot);
}
async function runOsEnable() {
  setPersistOsOverride(true);
  try {
    await withModeSwitchBarrier(async () => {
      const host = getHost();
      const mobile = isMobileViewportLocal();
      if (mobile && !getSettings().osForcedSingleDrawer) {
        setSettings({ osForcedSingleDrawer: true });
      }
      const slot = entryOsSlot();
      const canRestore = !!(slot && host && layoutHasTabs(slot) && slotResolves(slot, (id) => host.findKey(id)));
      holdMainDrawerReveal();
      try {
        if (canRestore) {
          const result = await restoreSingleModeLayout(slot, host, { osActive: true });
          if (!result.ok)
            dwarn(`[os] enable restore partial: ${result.reason ?? "unknown"}`);
          else
            dlog("[os] enable: OS slot restored", { mobile });
        } else {
          if (!host)
            dlog("[os] enable: no host — skipping restore (seed path)");
          seedOsSlotFromLive(mobile ? "single" : undefined);
        }
        try {
          await Promise.race([
            bootPlacementDone(),
            new Promise((r) => setTimeout(r, 5000))
          ]);
          await flush();
          await waitForMainContentSettled(1000);
        } catch {}
        try {
          const m = await Promise.resolve().then(() => (init_configure_modal(), {}));
          const willRestore = takeOsConfigureWillRestore();
          if (willRestore !== false && isConfigureTabsModalOpen()) {
            refreshConfigureDraftFromLive();
          }
        } catch {}
      } finally {
        releaseMainDrawerReveal();
      }
      await syncOsMobileDrawerMode({ nested: true });
    });
  } finally {
    setPersistOsOverride(null);
  }
}
async function runOsDisable() {
  setPersistOsOverride(false);
  try {
    await withModeSwitchBarrier(async () => {
      snapshotOsSlotFromLive();
      cancelLayoutSave();
      const dual = getSettings().secondSidebarEnabled;
      const slot = dual ? getDualLayoutSlot() : getSingleLayoutSlot();
      const host = getHost();
      const hasTabs = !!slot && ((slot.detachedTabs?.length ?? 0) > 0 || (slot.tabOrder?.length ?? 0) > 0);
      if (slot && host && hasTabs) {
        const result = await restoreSingleModeLayout(slot, host, { osActive: false });
        if (!result.ok) {
          dwarn(`[os] disable restore partial: ${result.reason ?? "unknown"}`);
        } else {
          dlog("[os] disable: non-OS slot restored", { mode: dual ? "dual" : "single" });
        }
      }
      const after = getModel();
      if (after && after.closed.length > 0) {
        dlog("[os] disable: clearing residual closed windows", { closed: after.closed.length });
        const reopen = after.closed.map((key) => ({ t: "setClosed", key, closed: false }));
        await dispatchBatch(reopen);
      }
      const afterHidden = getModel();
      if (afterHidden && afterHidden.menuHidden.length > 0) {
        dlog("[os] disable: clearing residual menu-hidden panels", { menuHidden: afterHidden.menuHidden.length });
        const unmenu = afterHidden.menuHidden.map((key) => ({ t: "setMenuHidden", key, hidden: false }));
        await dispatchBatch(unmenu);
      }
      await syncOsMobileDrawerMode({ nested: true });
      try {
        const m = await Promise.resolve().then(() => (init_configure_modal(), {}));
        const willRestore = takeOsConfigureWillRestore();
        if (willRestore !== false && isConfigureTabsModalOpen()) {
          refreshConfigureDraftFromLive();
        }
      } catch {}
    });
  } finally {
    setPersistOsOverride(null);
  }
}
function applyOsModeChange(prev, next) {
  if (prev.osMode === next.osMode)
    return Promise.resolve();
  if (_osDrain) {
    trackModeRevealWork(_osDrain);
    return _osDrain;
  }
  _osDrain = runOsTransition(async () => {
    try {
      let last = prev.osMode === true;
      while (last !== getSettings().osMode) {
        const target = getSettings().osMode;
        try {
          if (target)
            await runOsEnable();
          else
            await runOsDisable();
        } catch (e) {
          dwarn("[os] mode run failed", e);
        }
        last = target;
      }
    } finally {
      _osDrain = null;
    }
  });
  trackModeRevealWork(_osDrain);
  return _osDrain;
}
var _mobileDrawerSync = null, _mobileDrawerSyncDirty = false, _mobileDrawerSyncNested = false, _osDrain = null;
var init_os_mode = __esm(() => {
  init_dispatch();
  init_layout_load();
  init_mode_profiles();
  init_main_persist();
  init_layout_model();
  init_mode_transition();
  init_state();
  init_log();
  init_mode_reveal();
});

// src/tabs/tab-list-dnd.ts
function isLiveTabListDndAllowed() {
  return !isMobileViewport() && !isPointerResizeActive();
}
function shouldActivateDragFromDistance(dx, dy, threshold = DRAG_ACTIVATE_DISTANCE_PX) {
  return Math.sqrt(dx * dx + dy * dy) >= threshold;
}
function usesLongPressActivation(pointerType) {
  return pointerType === "touch" || pointerType === "pen";
}
function removeDragContextMenuSuppressor() {
  if (!_dragContextMenuSuppressor)
    return;
  document.removeEventListener("contextmenu", _dragContextMenuSuppressor, true);
  _dragContextMenuSuppressor = null;
}
function containerAxis(el) {
  if (!el)
    return "y";
  let cur = el;
  while (cur) {
    const axis = cur.getAttribute?.("data-strip-axis");
    if (axis === "horizontal")
      return "x";
    if (axis === "vertical")
      return "y";
    cur = cur.parentElement;
  }
  if (el.classList?.contains?.("sidebar-ux-tab-list--pinned") || el.classList?.contains?.(MIRROR_MAIN_CLASS) || el.classList?.contains?.(MIRROR_BOTTOM_CLASS)) {
    let p = el.parentElement;
    while (p) {
      if (p.getAttribute?.("data-strip-axis") === "horizontal")
        return "x";
      p = p.parentElement;
    }
  }
  try {
    if (typeof getComputedStyle === "function") {
      const fd = getComputedStyle(el).flexDirection;
      if (typeof fd === "string" && fd.includes("row"))
        return "x";
    }
  } catch {}
  return "y";
}
function axisMidpoint(rect, axis) {
  return axis === "x" ? rect.left + rect.width / 2 : rect.top + rect.height / 2;
}
function axisCoordinate(geom, axis) {
  return axis === "x" ? geom.centerX : geom.centerY;
}
function seamChoice(centerX, leftRect, rightRect) {
  const boundary = (leftRect.right + rightRect.left) / 2;
  return centerX < boundary ? "left" : "right";
}
function flipDelta(prev, curr) {
  return { dx: prev.left - curr.left, dy: prev.top - curr.top };
}
function invalidateDndGeometry() {
  _geometryCache = null;
  _geomDirty = true;
}
function isDndDragActive() {
  return _drag.phase === "dragging";
}
function dndOrderSnapshot() {
  return {
    primary: readLivePrimaryTabIds(),
    secondary: readLiveSecondaryTabIds()
  };
}
function logDndOrder(label, extra = {}) {
  dlog("[tab-list-dnd]", label, { ...extra, live: dndOrderSnapshot() });
}
function injectDndStyles() {
  if (typeof document === "undefined")
    return;
  if (document.getElementById(DND_STYLE_ID))
    return;
  const style = document.createElement("style");
  style.id = DND_STYLE_ID;
  style.textContent = `
    /* ── Floating overlay clone (wrapper) — matches configure-modal overlay-clone treatment.
         pointer-events:none so synthetic click targets the real tab under the
         cursor (document capture suppressor can stop activation). ── */
    .canvas-tab-list-dnd-overlay-clone {
      position: fixed;
      z-index: 13000;
      pointer-events: none !important;
      margin: 0;
      padding: 0;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--lumiverse-border, #333);
      border-radius: 10px;
      background: color-mix(in srgb, var(--lumiverse-primary, #4a9eff) 8%, var(--lumiverse-bg-panel, var(--lumiverse-bg, #1a1a2e)));
      box-shadow: 0 10px 30px -8px rgba(0, 0, 0, 0.45),
        0 0 0 1px var(--lumiverse-primary-040, var(--lumiverse-primary, #4a9eff));
      color: var(--lumiverse-text, #eee);
      font-family: var(--lumiverse-font-family, sans-serif);
      opacity: 1 !important;
      will-change: transform;
      cursor: grabbing;
    }
    /* Defense: never inherit invisible-placeholder opacity onto the float */
    .canvas-tab-list-dnd-overlay-clone .canvas-tab-list-dnd-placeholder,
    .canvas-tab-list-dnd-overlay-clone-btn.canvas-tab-list-dnd-placeholder {
      opacity: 1 !important;
      pointer-events: none !important;
    }

    /* ── Inner button clone — host CSS-module classes may not reflow the
         floating clone the same way; force tab-btn layout so icons stay
         centered (was left-biased after lift). ── */
    .canvas-tab-list-dnd-overlay-clone-btn {
      border: none !important;
      background: none !important;
      box-shadow: none !important;
      outline: none !important;
      width: 100% !important;
      height: 100% !important;
      flex-shrink: 0 !important;
      display: flex !important;
      flex-direction: column !important;
      align-items: center !important;
      justify-content: center !important;
      gap: 1px !important;
      padding: 0 !important;
      margin: 0 !important;
      box-sizing: border-box !important;
    }

    /* ── Override label font for overlay clone (lost .sidebar-ux-tab-list ancestry) ── */
    .canvas-tab-list-dnd-overlay-clone .sidebar-ux-tab-label,
    .canvas-tab-list-dnd-overlay-clone span[class*="tabLabel"] {
      font-size: calc(9px * var(--lumiverse-font-scale, 1)) !important;
      font-weight: 500 !important;
      line-height: 1 !important;
      text-align: center !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
      white-space: nowrap !important;
      max-width: 48px !important;
      flex-shrink: 0 !important;
    }

    /* ── Icon wrap + svg sizing (host builtins = button>svg; mirror/secondary = span>svg) ── */
    .canvas-tab-list-dnd-overlay-clone-btn > span:first-child {
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      flex-shrink: 0 !important;
      width: 20px !important;
      height: 20px !important;
    }
    .canvas-tab-list-dnd-overlay-clone-btn svg {
      width: 20px !important;
      height: 20px !important;
      flex-shrink: 0 !important;
      display: block !important;
    }
    .canvas-tab-list-dnd-overlay-clone-btn img {
      width: 20px !important;
      height: 20px !important;
      flex-shrink: 0 !important;
      display: block !important;
    }

    /* ── Source button while being dragged — invisible slot holder (keeps
         layout / mid-drag FLIP geometry; floating overlay is the visible tab).
         transition:none while hidden so removing the class does not fade
         opacity via strip transition:all 0.2s. ── */
    .canvas-tab-list-dnd-placeholder {
      opacity: 0 !important;
      pointer-events: none !important;
      transition: none !important;
    }

    /* ── While dragging: strip buttons do not receive pointer hits.
         Overlay is pointer-events:none so the cursor would otherwise
         :hover the tab underneath (host hover glow/background). Hit-test
         uses document pointer coords, not elementFromPoint. ── */
    body.canvas-tab-list-dnd-dragging button[data-tab-id],
    body.canvas-tab-list-dnd-dragging .sidebar-ux-main-tab-mirror-btn,
    body.canvas-tab-list-dnd-dragging .sidebar-ux-tab-list button,
    body.canvas-tab-list-dnd-dragging .sidebar-ux-main-tab-list-mirror button {
      pointer-events: none !important;
    }

    /* ── FLIP animation on Canvas-owned list buttons during mid-drag reorder ── */
    .canvas-tab-list-dnd-flipping {
      transition: transform 200ms cubic-bezier(0.25, 1, 0.5, 1) !important;
    }

    /* ── Drop settle: floating clone eases into its destination slot ── */
    .canvas-tab-list-dnd-overlay-clone.canvas-tab-list-dnd-overlay-settling {
      transition:
        transform ${SETTLE_DURATION_MS}ms cubic-bezier(0.25, 1, 0.5, 1),
        box-shadow ${SETTLE_DURATION_MS}ms ease,
        opacity ${SETTLE_DURATION_MS}ms ease !important;
      box-shadow: 0 2px 10px -4px rgba(0, 0, 0, 0.35),
        0 0 0 1px var(--lumiverse-border, #333);
      cursor: default;
      opacity: 0.92 !important;
    }
  `;
  document.head.appendChild(style);
}
function isSecondaryButton(btn) {
  if (btn.classList.contains(MIRROR_BTN_CLASS))
    return false;
  if (btn.closest(`.${MIRROR_LIST_CLASS}`))
    return false;
  return !!btn.closest(`.${TAB_LIST_CLASS}`);
}
function getButtonTabId(btn) {
  return buttonTabId(btn);
}
function isReorderableContainer(el) {
  if (el.classList.contains(MIRROR_MAIN_CLASS))
    return true;
  if (el.classList.contains(MIRROR_BOTTOM_CLASS))
    return true;
  if (el.classList.contains(MIRROR_LIST_CLASS))
    return true;
  if (el.classList.contains(TAB_LIST_CLASS) && !el.classList.contains(MIRROR_LIST_CLASS)) {
    return true;
  }
  return false;
}
function getReorderParent(btn) {
  if (btn.classList.contains(MIRROR_BTN_CLASS) || btn.closest(`.${MIRROR_LIST_CLASS}`)) {
    const section = btn.closest(`.${MIRROR_MAIN_CLASS}, .${MIRROR_BOTTOM_CLASS}`);
    return section ?? btn.parentElement;
  }
  if (isSecondaryButton(btn)) {
    const list = btn.closest(`.${TAB_LIST_CLASS}`);
    if (list && !list.classList.contains(MIRROR_LIST_CLASS))
      return list;
  }
  return null;
}
function getDropContainers() {
  const containers = [];
  if (getSecondaryWrapper()) {
    const secList = getSecondaryTabList();
    if (secList)
      containers.push({ el: secList, secondary: true, axis: containerAxis(secList) });
  }
  const mirrorList = document.querySelector(`.${MIRROR_LIST_CLASS}`);
  if (mirrorList) {
    const main = mirrorList.querySelector(`:scope > .${MIRROR_MAIN_CLASS}`);
    if (main) {
      containers.push({ el: main, secondary: false, axis: containerAxis(main) });
    } else {
      containers.push({ el: mirrorList, secondary: false, axis: containerAxis(mirrorList) });
    }
  }
  return containers;
}
function getAllButtonsInContainer(container) {
  if (container.classList.contains(MIRROR_MAIN_CLASS) || container.classList.contains(MIRROR_BOTTOM_CLASS)) {
    return Array.from(container.querySelectorAll(`:scope > button.${MIRROR_BTN_CLASS}, :scope > button[data-tab-id]`));
  }
  if (container.classList.contains(MIRROR_LIST_CLASS)) {
    return Array.from(container.querySelectorAll(`button.${MIRROR_BTN_CLASS}`));
  }
  if (container.classList.contains(TAB_LIST_CLASS) && !container.classList.contains(MIRROR_LIST_CLASS)) {
    return Array.from(container.querySelectorAll(":scope > button[data-tab-id]"));
  }
  return Array.from(container.querySelectorAll("button[data-tab-id]"));
}
function isDisplayedTabButton(el) {
  return el.style?.display !== "none";
}
function domInsertIndexFromVisibleIndex(siblingHidden, toVisibleIndex) {
  const visibleCount = siblingHidden.reduce((n, hidden) => n + (hidden ? 0 : 1), 0);
  const targetVis = toVisibleIndex < 0 ? visibleCount : Math.min(toVisibleIndex, visibleCount);
  if (targetVis >= visibleCount) {
    let lastVisible = -1;
    for (let i = 0;i < siblingHidden.length; i++) {
      if (!siblingHidden[i])
        lastVisible = i;
    }
    return lastVisible + 1;
  }
  let seen = 0;
  for (let i = 0;i < siblingHidden.length; i++) {
    if (siblingHidden[i])
      continue;
    if (seen === targetVis)
      return i;
    seen++;
  }
  return siblingHidden.length;
}
function getButtonsInContainer(container, _secondary, excludeTabId) {
  return getAllButtonsInContainer(container).filter((el) => {
    if (!isDisplayedTabButton(el))
      return false;
    if (excludeTabId && getButtonTabId(el) === excludeTabId) {
      return false;
    }
    return true;
  });
}
function buildDraftAndBase() {
  const catalog = filterCatalogToLive(getFullCatalog(), getHost(), new Set(getLiveIdAssignments().keys()));
  const hostSettings = getHostDrawerSettings();
  const currentAssignments = new Map(getLiveIdAssignments());
  const drawerSide = hostSettings?.side || getMainDrawerSide();
  const healedHidden = resolveHiddenTabIdsForDraft(mergeHiddenTabIdLists(hostSettings?.hiddenTabIds, getCanvasHiddenTabIds()), catalog.map((t) => t.id));
  const draftFromHost = createDraft({
    catalog,
    tabOrder: hostSettings?.tabOrder || [],
    hiddenTabIds: healedHidden,
    drawerSide,
    assignments: currentAssignments
  });
  const livePrimary = readLivePrimaryTabIds();
  const liveSecondary = readLiveSecondaryTabIds();
  const draft = alignDraftToLiveVisibleOrder(draftFromHost, livePrimary, liveSecondary);
  dlog("[tab-list-dnd] draft-built (live order)", {
    livePrimary,
    liveSecondary,
    draftPrimary: draft.primaryIds,
    draftSecondary: draft.secondaryIds,
    hidden: [...draft.hiddenIds]
  });
  const base = {
    tabOrder: hostSettings?.tabOrder || [],
    hiddenTabIds: healedHidden,
    drawerSide,
    assignments: new Map(currentAssignments)
  };
  return { draft, base, catalog };
}
function dragHitGeometry(overlayTx, overlayTy, overlayWidth, overlayHeight) {
  const w = Math.max(0, overlayWidth);
  const h = Math.max(0, overlayHeight);
  return {
    centerX: overlayTx + w / 2,
    centerY: overlayTy + h / 2,
    left: overlayTx,
    top: overlayTy,
    right: overlayTx + w,
    bottom: overlayTy + h
  };
}
function overlayOverlapsContainer(overlay, container, padY = 8, padX = 80) {
  const overlapsX = overlay.right > container.left - padX && overlay.left < container.right + padX;
  const overlapsY = overlay.bottom > container.top - padY && overlay.top < container.bottom + padY;
  return overlapsX && overlapsY;
}
function insertIndexFromMidpoints(y, midpoints) {
  for (let i = 0;i < midpoints.length; i++) {
    if (y < midpoints[i])
      return i;
  }
  return midpoints.length;
}
function hitTestDropTarget(geom, dragTabId) {
  const containers = _geometryCache ? _geometryCache.containers : getDropContainers();
  const candidates = [];
  for (const { el: container, secondary, axis } of containers) {
    const rect = container.getBoundingClientRect();
    const padY = axis === "x" ? 80 : 8;
    const padX = axis === "x" ? 8 : 80;
    if (!overlayOverlapsContainer(geom, rect, padY, padX))
      continue;
    const buttons = getButtonsInContainer(container, secondary, dragTabId);
    let index = 0;
    if (buttons.length > 0) {
      const midpoints = buttons.map((btn) => axisMidpoint(btn.getBoundingClientRect(), axis));
      index = insertIndexFromMidpoints(axisCoordinate(geom, axis), midpoints);
      dlog("[tab-list-dnd] hit-test", {
        containerCls: String(container.className || ""),
        secondary,
        axis,
        dragTabId,
        buttons: buttons.length,
        midpoints: midpoints.length,
        centerY: Math.round(geom.centerY),
        centerX: Math.round(geom.centerX),
        index
      });
    }
    const containerMidX = rect.left + rect.width / 2;
    const distX = Math.abs(geom.centerX - containerMidX);
    candidates.push({ container, index, secondary, axis, rect, distX });
  }
  if (candidates.length === 0)
    return null;
  const horizontal = candidates.filter((c) => c.axis === "x");
  if (horizontal.length >= 2) {
    const sorted = [...horizontal].sort((a, b) => a.rect.left - b.rect.left);
    const left = sorted[0];
    const right = sorted[sorted.length - 1];
    const chosen = seamChoice(geom.centerX, left.rect, right.rect) === "left" ? left : right;
    return {
      container: chosen.container,
      index: chosen.index,
      secondary: chosen.secondary
    };
  }
  let best = candidates[0];
  for (const c of candidates) {
    if (c.distX < best.distX)
      best = c;
  }
  return { container: best.container, index: best.index, secondary: best.secondary };
}
function settleDestFromButtonRects(index, rects, emptyFallback, axis = "y") {
  if (rects.length === 0)
    return emptyFallback;
  if (index >= rects.length) {
    const last = rects[rects.length - 1];
    return axis === "x" ? { left: last.left + last.width, top: last.top } : { left: last.left, top: last.top + last.height };
  }
  const ref = rects[index];
  return { left: ref.left, top: ref.top };
}
function resolveSettleDestination(dragElement, tabId, target, overlayWidth) {
  if (dragElement && target && target.container.contains(dragElement)) {
    const r = dragElement.getBoundingClientRect();
    return { left: r.left, top: r.top };
  }
  if (target && tabId) {
    const buttons = getButtonsInContainer(target.container, target.secondary, tabId);
    const rects = buttons.map((b) => {
      const r = b.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    });
    const cr = target.container.getBoundingClientRect();
    const emptyFallback = {
      left: cr.left + Math.max(0, (cr.width - (overlayWidth || 48)) / 2),
      top: cr.top
    };
    return settleDestFromButtonRects(target.index, rects, emptyFallback, containerAxis(target.container));
  }
  if (dragElement) {
    const r = dragElement.getBoundingClientRect();
    return { left: r.left, top: r.top };
  }
  return null;
}
function animateOverlaySettle(overlay, currentTx, currentTy, destLeft, destTop) {
  const dx = destLeft - currentTx;
  const dy = destTop - currentTy;
  if (Math.hypot(dx, dy) < SETTLE_MIN_DISTANCE_PX) {
    overlay.style.transform = `translate3d(${destLeft}px, ${destTop}px, 0)`;
    return Promise.resolve({ tx: destLeft, ty: destTop });
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done)
        return;
      done = true;
      overlay.removeEventListener("transitionend", onEnd);
      if (_settleTimer !== null) {
        clearTimeout(_settleTimer);
        _settleTimer = null;
      }
      resolve({ tx: destLeft, ty: destTop });
    };
    const onEnd = (e) => {
      if (e.target !== overlay)
        return;
      if (e.propertyName && e.propertyName !== "transform")
        return;
      finish();
    };
    overlay.addEventListener("transitionend", onEnd);
    overlay.classList.add("canvas-tab-list-dnd-overlay-settling");
    overlay.offsetWidth;
    overlay.style.transform = `translate3d(${destLeft}px, ${destTop}px, 0)`;
    _settleTimer = setTimeout(finish, SETTLE_DURATION_MS + 40);
  });
}
function cancelOverlaySettle(overlay) {
  if (_settleTimer !== null) {
    clearTimeout(_settleTimer);
    _settleTimer = null;
  }
  if (overlay) {
    overlay.classList.remove("canvas-tab-list-dnd-overlay-settling");
  }
}
function installDropSlotSpacer(placeholder) {
  if (!placeholder?.parentElement)
    return null;
  const parent = placeholder.parentElement;
  const rect = placeholder.getBoundingClientRect();
  const axis = containerAxis(parent);
  const sizeProps = axis === "x" ? [`width:${Math.max(Math.round(rect.width), 1)}px`, "height:100%"] : [`height:${Math.max(Math.round(rect.height), 1)}px`, "width:100%"];
  const spacer = document.createElement("div");
  spacer.className = "canvas-tab-list-dnd-slot-spacer";
  spacer.setAttribute("aria-hidden", "true");
  spacer.style.cssText = [
    ...sizeProps,
    "flex-shrink:0",
    "pointer-events:none",
    "visibility:hidden",
    "box-sizing:border-box",
    "margin:0",
    "padding:0",
    "border:none"
  ].join(";");
  parent.insertBefore(spacer, placeholder.nextSibling);
  return spacer;
}
function removeDropSlotSpacer(spacer) {
  if (spacer?.isConnected)
    spacer.remove();
  if (typeof document !== "undefined") {
    for (const el of Array.from(document.querySelectorAll(".canvas-tab-list-dnd-slot-spacer"))) {
      el.remove();
    }
  }
}
function clearInsertIndicator() {
  if (_insertIndicatorEl) {
    _insertIndicatorEl.classList.remove("canvas-tab-list-dnd-insert-before");
    _insertIndicatorEl = null;
  }
  if (typeof document !== "undefined") {
    for (const el of Array.from(document.querySelectorAll(".canvas-tab-list-dnd-insert-before"))) {
      el.classList.remove("canvas-tab-list-dnd-insert-before");
    }
  }
}
function snapshotButtonRects(container) {
  const rects = new Map;
  for (const btn of getAllButtonsInContainer(container)) {
    const id = getButtonTabId(btn);
    if (id)
      rects.set(id, btn.getBoundingClientRect());
  }
  return rects;
}
function mergeRects(into, from) {
  for (const [k, v] of from)
    into.set(k, v);
}
function applyFLIP(prevRects, excludeTabId, containers) {
  const animated = [];
  const seen = new Set;
  for (const container of containers) {
    for (const btn of getAllButtonsInContainer(container)) {
      if (seen.has(btn))
        continue;
      seen.add(btn);
      const id = getButtonTabId(btn);
      if (!id || id === excludeTabId || !prevRects.has(id))
        continue;
      const prev = prevRects.get(id);
      const curr = btn.getBoundingClientRect();
      const { dx, dy } = flipDelta(prev, curr);
      if (Math.abs(dx) <= 0.5 && Math.abs(dy) <= 0.5)
        continue;
      btn.style.setProperty("transition", "none", "important");
      btn.style.setProperty("transform", `translate(${dx}px, ${dy}px)`, "important");
      animated.push(btn);
    }
  }
  if (animated.length === 0)
    return;
  document.body.offsetHeight;
  requestAnimationFrame(() => {
    for (const node of animated) {
      node.style.setProperty("transition", "transform 200ms cubic-bezier(0.25, 1, 0.5, 1)", "important");
      node.style.setProperty("transform", "", "important");
      node.style.removeProperty("transform");
    }
    if (_flipActiveTimer)
      clearTimeout(_flipActiveTimer);
    _flipActiveTimer = setTimeout(() => {
      for (const node of animated) {
        node.style.removeProperty("transition");
        node.style.removeProperty("transform");
      }
      _flipActiveTimer = null;
    }, 220);
  });
}
function clearFLIPStyles() {
  if (_flipActiveTimer) {
    clearTimeout(_flipActiveTimer);
    _flipActiveTimer = null;
  }
  const containers = _geometryCache?.containers ?? getDropContainers();
  for (const { el: container } of containers) {
    for (const btn of getAllButtonsInContainer(container)) {
      btn.style.removeProperty("transition");
      btn.style.removeProperty("transform");
    }
  }
}
function reorderCanvasListDOM(container, target, sourceTabId, dragElement) {
  if (!sourceTabId)
    return false;
  if (!isReorderableContainer(container))
    return false;
  const sourceBtn = dragElement && getButtonTabId(dragElement) === sourceTabId ? dragElement : getAllButtonsInContainer(container).find((b) => getButtonTabId(b) === sourceTabId) ?? null;
  if (!sourceBtn)
    return false;
  const buttonsWithoutSource = getAllButtonsInContainer(container).filter((b) => b !== sourceBtn);
  const siblingHidden = buttonsWithoutSource.map((b) => !isDisplayedTabButton(b));
  const insertIdx = domInsertIndexFromVisibleIndex(siblingHidden, target.index);
  if (insertIdx >= buttonsWithoutSource.length) {
    const endDock = getSecondaryStartDock(container);
    if (sourceBtn.parentElement === container && (sourceBtn.nextElementSibling === null || sourceBtn.nextElementSibling === endDock)) {
      return false;
    }
    appendSecondaryTabNode(container, sourceBtn);
    return true;
  }
  const referenceBtn = buttonsWithoutSource[insertIdx];
  if (sourceBtn.parentElement === container && sourceBtn.nextElementSibling === referenceBtn) {
    return false;
  }
  container.insertBefore(sourceBtn, referenceBtn);
  return true;
}
function restoreSourceButtonDOM(dragElement, originalParent, originalNextSibling) {
  if (!dragElement || !originalParent)
    return;
  const parent = dragElement.parentNode;
  if (parent === originalParent) {
    if (originalNextSibling) {
      if (dragElement.nextElementSibling === originalNextSibling)
        return;
      originalParent.insertBefore(dragElement, originalNextSibling);
    } else {
      if (dragElement.nextElementSibling === null && dragElement.parentNode === originalParent)
        return;
      originalParent.insertBefore(dragElement, null);
    }
  } else {
    if (originalNextSibling && originalNextSibling.parentNode === originalParent) {
      originalParent.insertBefore(dragElement, originalNextSibling);
    } else {
      originalParent.appendChild(dragElement);
    }
  }
}
function createDragOverlay(sourceBtn) {
  const wrapper = document.createElement("div");
  wrapper.className = "canvas-tab-list-dnd-overlay-clone";
  const clone = sourceBtn.cloneNode(true);
  clone.classList.remove("canvas-tab-list-dnd-placeholder");
  clone.classList.add("canvas-tab-list-dnd-overlay-clone-btn");
  const rect = sourceBtn.getBoundingClientRect();
  wrapper.style.width = rect.width + "px";
  wrapper.style.height = rect.height + "px";
  wrapper.style.left = "0px";
  wrapper.style.top = "0px";
  wrapper.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;
  wrapper.appendChild(clone);
  document.body.appendChild(wrapper);
  return wrapper;
}
function suppressSyntheticClick(e) {
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
}
function installClickSuppressor(el) {
  removeClickSuppressorNow();
  _clickSuppressor = suppressSyntheticClick;
  _clickSuppressorEl = el;
  el.addEventListener("click", _clickSuppressor, true);
  _docClickSuppressor = suppressSyntheticClick;
  document.addEventListener("click", _docClickSuppressor, true);
}
function scheduleClickSuppressorRemoval() {
  if (_clickSuppressorTimer !== null)
    clearTimeout(_clickSuppressorTimer);
  _clickSuppressorTimer = setTimeout(() => {
    removeClickSuppressorNow();
  }, 0);
}
function removeClickSuppressorNow() {
  if (_clickSuppressorTimer !== null) {
    clearTimeout(_clickSuppressorTimer);
    _clickSuppressorTimer = null;
  }
  if (_clickSuppressor && _clickSuppressorEl) {
    _clickSuppressorEl.removeEventListener("click", _clickSuppressor, true);
  }
  _clickSuppressor = null;
  _clickSuppressorEl = null;
  if (_docClickSuppressor) {
    document.removeEventListener("click", _docClickSuppressor, true);
    _docClickSuppressor = null;
  }
}
function autoScrollHorizontal(geom) {
  const containers = _geometryCache?.containers ?? [];
  const EDGE_PX = 24;
  const STEP_PX = 14;
  let scrolling = false;
  for (const { el, axis } of containers) {
    if (axis !== "x")
      continue;
    const rect = el.getBoundingClientRect();
    if (geom.centerY < rect.top || geom.centerY > rect.bottom)
      continue;
    if (geom.centerX < rect.left || geom.centerX > rect.right)
      continue;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 0)
      continue;
    if (geom.centerX < rect.left + EDGE_PX) {
      const next = Math.max(0, el.scrollLeft - STEP_PX);
      if (next !== el.scrollLeft) {
        el.scrollLeft = next;
        scrolling = true;
      }
    } else if (geom.centerX > rect.right - EDGE_PX) {
      const next = Math.min(maxScroll, el.scrollLeft + STEP_PX);
      if (next !== el.scrollLeft) {
        el.scrollLeft = next;
        scrolling = true;
      }
    }
  }
  return scrolling;
}
function scheduleDragFrame() {
  if (_rafId !== null)
    return;
  _rafId = requestAnimationFrame(() => {
    _rafId = null;
    if (_drag.phase !== "dragging")
      return;
    if (_geomDirty || !_geometryCache) {
      _geometryCache = { containers: getDropContainers() };
      _geomDirty = false;
    }
    const geom = dragHitGeometry(_drag.overlayTx, _drag.overlayTy, _drag.overlayWidth || 48, _drag.overlayHeight || 48);
    if (autoScrollHorizontal(geom)) {
      scheduleDragFrame();
    }
    const target = hitTestDropTarget(geom, _drag.tabId);
    const prev = _drag.lastDropTarget;
    const sameTarget = prev && target && prev.container === target.container && prev.index === target.index && prev.secondary === target.secondary;
    if (!target) {
      if (prev) {
        clearInsertIndicator();
      }
      return;
    }
    if (!sameTarget) {
      const isReorderable = isReorderableContainer(target.container);
      const prevReorderable = prev ? isReorderableContainer(prev.container) : false;
      dlog("[tab-list-dnd] target change", {
        tabId: _drag.tabId,
        index: target.index,
        secondary: target.secondary,
        containerCls: String(target.container.className || ""),
        isReorderable,
        sourceIsInCanvasList: _drag.sourceIsInCanvasList,
        fromSecondary: _drag.fromSecondary
      });
      if (isReorderable && _drag.sourceIsInCanvasList) {
        const prevRects = new Map;
        const flipContainers = [];
        const sourceParent = _drag.element?.parentElement;
        if (sourceParent && isReorderableContainer(sourceParent)) {
          mergeRects(prevRects, snapshotButtonRects(sourceParent));
          flipContainers.push(sourceParent);
        }
        if (prev?.container && prev.container !== sourceParent) {
          mergeRects(prevRects, snapshotButtonRects(prev.container));
          if (!flipContainers.includes(prev.container)) {
            flipContainers.push(prev.container);
          }
        }
        mergeRects(prevRects, snapshotButtonRects(target.container));
        if (!flipContainers.includes(target.container)) {
          flipContainers.push(target.container);
        }
        const didReorder = reorderCanvasListDOM(target.container, target, _drag.tabId, _drag.element);
        if (didReorder) {
          applyFLIP(prevRects, _drag.tabId, flipContainers);
          _geomDirty = true;
        }
      } else if (prevReorderable && !isReorderable && prev) {
        restoreSourceButtonDOM(_drag.element, _drag.originalParent, _drag.originalNextSibling);
        clearFLIPStyles();
        _geomDirty = true;
      }
      _drag.lastDropTarget = target;
    }
  });
}
function startDrag(btn, pointerEvent) {
  if (!isLiveTabListDndAllowed())
    return;
  const tabId = getButtonTabId(btn);
  if (!tabId) {
    dlog("[tab-list-dnd] startDrag bail: no tab id", {
      title: btn.getAttribute("title") || null,
      cls: String(btn.className || ""),
      mirrorKey: btn.getAttribute("data-mirror-key") || null
    });
    return;
  }
  const fromSecondary = isSecondaryButton(btn);
  const activeAtGestureStart = captureActiveSelection();
  const element = btn;
  const originalParent = btn.parentElement;
  const originalNextSibling = btn.nextElementSibling;
  const sourceIsInCanvasList = getReorderParent(btn) != null;
  logDndOrder("start", {
    tabId,
    fromSecondary,
    sourceIsInCanvasList,
    hasDataTabId: btn.hasAttribute("data-tab-id"),
    mirrorKey: btn.getAttribute("data-mirror-key") || null,
    reorderParent: sourceIsInCanvasList ? getReorderParent(btn)?.className : null
  });
  const rect = btn.getBoundingClientRect();
  const offsetX = pointerEvent.clientX - rect.left;
  const offsetY = pointerEvent.clientY - rect.top;
  const overlay = createDragOverlay(btn);
  const overlayInner = overlay.querySelector(".canvas-tab-list-dnd-overlay-clone-btn");
  btn.classList.add("canvas-tab-list-dnd-placeholder");
  _geometryCache = { containers: getDropContainers() };
  _geomDirty = false;
  document.body.style.userSelect = "none";
  document.body.style.cursor = "grabbing";
  document.body.classList.add("canvas-tab-list-dnd-dragging");
  removeDragContextMenuSuppressor();
  const suppressCtx = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  _dragContextMenuSuppressor = suppressCtx;
  document.addEventListener("contextmenu", suppressCtx, true);
  installClickSuppressor(btn);
  const onMove = (ev) => {
    if (_drag.phase !== "dragging")
      return;
    _drag.overlayTx = ev.clientX - _drag.offsetX;
    _drag.overlayTy = ev.clientY - _drag.offsetY;
    _drag.overlay.style.transform = `translate3d(${_drag.overlayTx}px, ${_drag.overlayTy}px, 0)`;
    _pendingPointerX = ev.clientX;
    _pendingPointerY = ev.clientY;
    scheduleDragFrame();
  };
  const onUp = async (ev) => {
    ev.preventDefault();
    if (_drag.phase !== "dragging")
      return;
    const capturedTabId = tabId;
    const capturedFromSecondary = fromSecondary;
    const capturedActiveSelection = activeAtGestureStart;
    const capturedTarget = _drag.lastDropTarget;
    logDndOrder("pointerup", {
      tabId: capturedTabId,
      fromSecondary: capturedFromSecondary,
      target: capturedTarget ? {
        index: capturedTarget.index,
        secondary: capturedTarget.secondary,
        container: capturedTarget.container.className
      } : null
    });
    removeDragContextMenuSuppressor();
    scheduleClickSuppressorRemoval();
    detachDragPointerListeners();
    _drag = {
      phase: "settling",
      tabId: capturedTabId,
      element,
      fromSecondary: capturedFromSecondary,
      activeAtGestureStart: capturedActiveSelection,
      overlay
    };
    clearInsertIndicator();
    let slotSpacer = null;
    try {
      if (capturedTarget && capturedTabId) {
        const crossList = capturedFromSecondary !== capturedTarget.secondary;
        const dest = resolveSettleDestination(element, capturedTabId, capturedTarget, rect.width);
        if (dest) {
          const currentTx = overlay.style.transform ? parseFloat(overlay.style.transform.match(/translate3d\(([^,]+)/)?.[1] || "0") : 0;
          const currentTy = overlay.style.transform ? parseFloat(overlay.style.transform.match(/translate3d\([^,]+,\s*([^,]+)/)?.[1] || "0") : 0;
          await animateOverlaySettle(overlay, currentTx, currentTy, dest.left, dest.top);
        }
        if (crossList && capturedFromSecondary) {
          slotSpacer = installDropSlotSpacer(element);
          restoreSourceButtonDOM(element, originalParent, originalNextSibling);
        }
        let moveChrome = { neighborBtn: null, reassertId: null };
        let secondaryChrome = { neighborBtn: null };
        if (crossList && !capturedFromSecondary) {
          moveChrome = await captureMainMirrorMoveChrome(capturedTabId, "secondary");
          hideMainTabButton(capturedTabId);
        } else if (crossList && capturedFromSecondary) {
          secondaryChrome = await captureSecondaryNeighborForMove(capturedTabId);
        }
        const ok = await performDrop(capturedTabId, capturedFromSecondary, capturedActiveSelection, capturedTarget);
        logDndOrder("post-commit-before-cleanup", {
          tabId: capturedTabId,
          ok
        });
        if (ok && crossList) {
          try {
            if (!capturedFromSecondary) {
              await applyMainMirrorMoveChrome(moveChrome, capturedTabId);
            } else {
              await applySecondaryNeighborHandoff(secondaryChrome, capturedTabId);
            }
          } catch (err) {
            dwarn("[tab-list-dnd] post-commit cross-drawer chrome failed:", err);
          }
        } else if (!ok) {
          if (crossList && !capturedFromSecondary) {
            showMainTabButton(capturedTabId);
            try {
              const mp = await Promise.resolve().then(() => (init_main_tab_pin(), {}));
              reconcileMainTabListPin?.();
            } catch {}
          }
          restoreSourceButtonDOM(element, originalParent, originalNextSibling);
        }
      } else {
        restoreSourceButtonDOM(element, originalParent, originalNextSibling);
        const dest = resolveSettleDestination(element, capturedTabId, null, rect.width);
        if (dest) {
          const currentTx = overlay.style.transform ? parseFloat(overlay.style.transform.match(/translate3d\(([^,]+)/)?.[1] || "0") : 0;
          const currentTy = overlay.style.transform ? parseFloat(overlay.style.transform.match(/translate3d\([^,]+,\s*([^,]+)/)?.[1] || "0") : 0;
          await animateOverlaySettle(overlay, currentTx, currentTy, dest.left, dest.top);
        }
      }
    } finally {
      removeDropSlotSpacer(slotSpacer);
      cancelOverlaySettle(overlay);
      cleanupDragVisuals();
      logDndOrder("cleanup-complete", { tabId: capturedTabId });
    }
  };
  _drag = {
    phase: "dragging",
    tabId,
    element,
    fromSecondary,
    activeAtGestureStart,
    overlay,
    overlayInner,
    offsetX,
    offsetY,
    overlayTx: rect.left,
    overlayTy: rect.top,
    overlayWidth: rect.width,
    overlayHeight: rect.height,
    originalParent,
    originalNextSibling,
    sourceIsInCanvasList,
    lastDropTarget: null,
    moveHandler: onMove,
    upHandler: onUp
  };
  document.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("pointerup", onUp);
  document.addEventListener("pointercancel", onUp);
}
function captureActiveSelection() {
  const world = getHost()?.observe();
  return {
    primary: world?.tabs.find((tab) => tab.location === "primary" && tab.isActiveInPrimary)?.key ?? null,
    secondary: world?.tabs.find((tab) => tab.location === "secondary" && tab.isActiveInSecondary)?.key ?? null
  };
}
function detachDragPointerListeners() {
  if (_drag.phase === "dragging") {
    document.removeEventListener("pointermove", _drag.moveHandler);
    document.removeEventListener("pointerup", _drag.upHandler);
    document.removeEventListener("pointercancel", _drag.upHandler);
  }
  document.body.style.userSelect = "";
  document.body.style.cursor = "";
  if (_rafId !== null) {
    cancelAnimationFrame(_rafId);
    _rafId = null;
  }
  _geometryCache = null;
  _geomDirty = false;
}
function clearDragState() {
  detachDragPointerListeners();
  _drag = { phase: "idle" };
}
function cleanupDragVisuals() {
  clearFLIPStyles();
  if (_drag.phase === "dragging" || _drag.phase === "settling") {
    const el = _drag.element;
    el.style.setProperty("transition", "none", "important");
    el.classList.remove("canvas-tab-list-dnd-placeholder");
    el.offsetWidth;
    requestAnimationFrame(() => {
      el.style.removeProperty("transition");
    });
  }
  if (_drag.phase === "dragging" || _drag.phase === "settling") {
    const overlay = _drag.overlay;
    document.body.offsetWidth;
    overlay.remove();
  }
  clearInsertIndicator();
  if (typeof document !== "undefined") {
    document.body.classList.remove("canvas-tab-list-dnd-dragging");
  }
  _drag = { phase: "idle" };
}
async function performDrop(tabId, fromSecondary, activeAtGestureStart, target) {
  try {
    const { draft, base } = buildDraftAndBase();
    dlog("[tab-list-dnd]", "draft-built", {
      tabId,
      fromSecondary,
      target: { index: target.index, secondary: target.secondary },
      draft: {
        primary: draft.primaryIds,
        secondary: draft.secondaryIds
      },
      base: { tabOrder: base.tabOrder },
      live: dndOrderSnapshot()
    });
    if (fromSecondary !== target.secondary) {
      const targetSide = target.secondary ? "secondary" : "primary";
      const updated = moveTabVisible(draft, tabId, targetSide, target.index);
      const result = await commitDraftToOwnedModel(updated, activeAtGestureStart, { skipChrome: true });
      dlog("[tab-list-dnd]", "cross-commit-result", {
        tabId,
        ok: result.ok,
        updated: {
          primary: updated.primaryIds,
          secondary: updated.secondaryIds
        },
        live: dndOrderSnapshot()
      });
      if (!result.ok) {
        dwarn("[tab-list-dnd] cross-drawer commit failed:", result.error);
        return false;
      }
      const m = await Promise.resolve().then(() => (init_configure_modal(), {}));
      const modalWasOpen = isConfigureTabsModalOpen();
      refreshConfigureDraftFromLive();
      dlog("[tab-list-dnd] configure modal sync (cross-drawer)", {
        modalWasOpen,
        refreshed: modalWasOpen
      });
      return true;
    }
    const listKey = target.secondary ? "secondaryIds" : "primaryIds";
    const fullList = draft[listKey];
    if (!fullList.includes(tabId)) {
      dwarn("[tab-list-dnd] tab not found in draft for reorder:", tabId);
      return false;
    }
    const updated = reorderWithinVisible(draft, listKey, tabId, target.index);
    if (updated === draft && !isDraftDirty(draft, base)) {
      return true;
    }
    const result = await commitDraftToOwnedModel(updated, activeAtGestureStart, { skipChrome: true });
    dlog("[tab-list-dnd]", "reorder-commit-result", {
      tabId,
      ok: result.ok,
      updated: {
        primary: updated.primaryIds,
        secondary: updated.secondaryIds
      },
      live: dndOrderSnapshot()
    });
    if (!result.ok) {
      dwarn("[tab-list-dnd] reorder commit failed:", result.error);
      return false;
    }
    const m = await Promise.resolve().then(() => (init_configure_modal(), {}));
    const modalWasOpen = isConfigureTabsModalOpen();
    refreshConfigureDraftFromLive();
    dlog("[tab-list-dnd] configure modal sync (reorder)", {
      modalWasOpen,
      refreshed: modalWasOpen
    });
    return true;
  } catch (err) {
    dwarn("[tab-list-dnd] drop failed:", err);
    return false;
  }
}
function installDragOnButton(btn) {
  if (_installed.has(btn))
    return;
  const tabId = getButtonTabId(btn);
  if (!tabId) {
    dlog("[tab-list-dnd] install skip: no tab id", {
      tag: btn.tagName,
      cls: String(btn.className || ""),
      title: btn.getAttribute("title") || null,
      aria: btn.getAttribute("aria-label") || null,
      hasDataTabId: btn.hasAttribute("data-tab-id"),
      mirrorKey: btn.getAttribute("data-mirror-key") || null,
      parentCls: btn.parentElement ? String(btn.parentElement.className || "") : null
    });
    return;
  }
  if (isSettingsButton(btn)) {
    dlog("[tab-list-dnd] install skip: settings", {
      title: btn.getAttribute("title") || null,
      cls: String(btn.className || "")
    });
    return;
  }
  _installed.add(btn);
  let longPressTimer = null;
  let dragActivated = false;
  let armingCancelled = false;
  let pendingPointerMove = null;
  let pendingPointerUp = null;
  let pendingPointerCancel = null;
  const cleanupPendingListeners = () => {
    if (pendingPointerMove) {
      document.removeEventListener("pointermove", pendingPointerMove);
      pendingPointerMove = null;
    }
    if (pendingPointerUp) {
      document.removeEventListener("pointerup", pendingPointerUp);
      pendingPointerUp = null;
    }
    if (pendingPointerCancel) {
      document.removeEventListener("pointercancel", pendingPointerCancel);
      pendingPointerCancel = null;
    }
  };
  const cancelArming = () => {
    if (longPressTimer != null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
    cleanupPendingListeners();
  };
  const onPointerDown = (e) => {
    if (!_active2)
      return;
    if (!isLiveTabListDndAllowed())
      return;
    if (e.button !== 0)
      return;
    if (_drag.phase !== "idle")
      return;
    dlog("[tab-list-dnd] pointerdown arm", {
      tabId: getButtonTabId(btn),
      title: btn.getAttribute("title") || btn.getAttribute("aria-label") || null,
      hasDataTabId: btn.hasAttribute("data-tab-id"),
      cls: String(btn.className || ""),
      pointerType: e.pointerType
    });
    dragActivated = false;
    armingCancelled = false;
    const startX = e.clientX;
    const startY = e.clientY;
    const longPress = usesLongPressActivation(e.pointerType);
    if (longPress) {
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        cleanupPendingListeners();
        if (armingCancelled)
          return;
        if (!isLiveTabListDndAllowed())
          return;
        dragActivated = true;
        startDrag(btn, e);
      }, LONG_PRESS_MS);
    }
    const onMove = (ev) => {
      if (dragActivated)
        return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (longPress) {
        if (shouldActivateDragFromDistance(dx, dy)) {
          armingCancelled = true;
          cancelArming();
        }
        return;
      }
      if (!shouldActivateDragFromDistance(dx, dy))
        return;
      dragActivated = true;
      cleanupPendingListeners();
      if (!isLiveTabListDndAllowed())
        return;
      startDrag(btn, ev);
    };
    const onUp = () => {
      cancelArming();
    };
    pendingPointerMove = onMove;
    pendingPointerUp = onUp;
    pendingPointerCancel = onUp;
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
  };
  btn.addEventListener("pointerdown", onPointerDown);
}
function installTabListDnd() {
  if (_active2)
    return null;
  _active2 = true;
  dlog("[tab-list-dnd] install: diagnostic build active");
  injectDndStyles();
  const existing = document.querySelectorAll("button[data-tab-id], .sidebar-ux-main-tab-mirror-btn");
  for (const btn of existing) {
    installDragOnButton(btn);
  }
  dlog("[tab-list-dnd] install: existing buttons visited", { count: existing.length });
  _observer = new MutationObserver((mutations) => {
    for (const mut of mutations) {
      for (const node of mut.addedNodes) {
        if (!(node instanceof HTMLElement))
          continue;
        if (node.tagName === "BUTTON" && (node.hasAttribute("data-tab-id") || node.classList.contains("sidebar-ux-main-tab-mirror-btn"))) {
          installDragOnButton(node);
        }
        const descendants = node.querySelectorAll("button[data-tab-id], .sidebar-ux-main-tab-mirror-btn");
        for (const child of descendants) {
          installDragOnButton(child);
        }
      }
    }
  });
  _observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    tearDownTabListDnd();
  };
}
function tearDownTabListDnd() {
  _active2 = false;
  if (_observer) {
    _observer.disconnect();
    _observer = null;
  }
  if (_drag.phase !== "idle") {
    removeClickSuppressorNow();
    removeDragContextMenuSuppressor();
    detachDragPointerListeners();
    if (_rafId !== null) {
      cancelAnimationFrame(_rafId);
      _rafId = null;
    }
    if (_drag.phase === "dragging" || _drag.phase === "settling") {
      cancelOverlaySettle(_drag.overlay);
    }
    if (_drag.phase === "dragging") {
      restoreSourceButtonDOM(_drag.element, _drag.originalParent, _drag.originalNextSibling);
    }
    cleanupDragVisuals();
    clearDragState();
  }
  if (typeof document !== "undefined") {
    document.body.classList.remove("canvas-tab-list-dnd-dragging");
    document.getElementById(DND_STYLE_ID)?.remove();
  }
}
var DRAG_ACTIVATE_DISTANCE_PX = 6, LONG_PRESS_MS = 200, _drag, _clickSuppressor = null, _clickSuppressorEl = null, _docClickSuppressor = null, _clickSuppressorTimer = null, _dragContextMenuSuppressor = null, _rafId = null, _pendingPointerX = 0, _pendingPointerY = 0, _settleTimer = null, SETTLE_DURATION_MS = 140, SETTLE_MIN_DISTANCE_PX = 2, _geometryCache = null, _geomDirty = false, _insertIndicatorEl = null, _installed, _flipActiveTimer = null, DND_STYLE_ID = "canvas-tab-list-dnd-styles", MIRROR_LIST_CLASS = "sidebar-ux-main-tab-list-mirror", MIRROR_MAIN_CLASS = "sidebar-ux-tab-list-main", MIRROR_BOTTOM_CLASS = "sidebar-ux-tab-list-bottom", MIRROR_BTN_CLASS = "sidebar-ux-main-tab-mirror-btn", TAB_LIST_CLASS = "sidebar-ux-tab-list", _active2 = false, _observer = null;
var init_tab_list_dnd = __esm(() => {
  init_configure_model();
  init_owned_commit();
  init_dispatch();
  init_configure_catalog();
  init_canvas_hidden();
  init_hidden_tabs();
  init_host_settings();
  init_assignment();
  init_store();
  init_secondary();
  init_buttons();
  init_mobile_exclusion();
  init_handles();
  init_log();
  init_live_tab_order();
  _drag = { phase: "idle" };
  _installed = new WeakSet;
});

// src/sidebar/drawer-location.ts
function stripEdgeFor(loc) {
  return loc === "top" ? "top" : loc === "bottom" ? "bottom" : null;
}
function applyLocationPresentation(loc) {
  if (typeof document === "undefined" || !document.documentElement)
    return;
  const root = document.documentElement;
  const cl = root.classList;
  if (typeof cl?.toggle === "function") {
    cl.toggle(LOCATION_CLASS_TOP, loc === "top");
    cl.toggle(LOCATION_CLASS_BOTTOM, loc === "bottom");
    cl.toggle(LOCATION_CLASS_SIDES, loc === "sides");
  }
  root.style?.setProperty?.(STRIP_HEIGHT_VAR, `${STRIP_HEIGHT_PX}px`);
  const edge = stripEdgeFor(loc);
  applyWrapperStripEdge(getSecondaryWrapper(), edge);
  applyWrapperStripEdge(getMainMirrorWrapper(), edge);
}
function hideHandles() {
  const secondary = getSecondaryWrapper()?.querySelector?.(".sidebar-ux-drawer-tab");
  if (secondary?.style)
    secondary.style.display = "none";
  const main = getMainMirrorWrapper()?.querySelector?.(".sidebar-ux-drawer-tab");
  if (main?.style)
    main.style.display = "none";
}
function secondaryZonePresent2() {
  return !!getSettings().secondSidebarEnabled && isSecondaryShellLive() && hasSecondaryAssignedTabs();
}
function computeKey(loc) {
  return [
    loc,
    isMobileViewport() ? "mobile" : "desktop",
    getMainDrawerSide(),
    getSettings().secondSidebarEnabled ? "1" : "0",
    isSecondaryShellLive() ? "1" : "0",
    secondaryZonePresent2() ? "1" : "0"
  ].join("|");
}
function reconcileDrawerLocation(opts) {
  if (!isInstanceActive())
    return;
  if (_pending) {
    _dirty = true;
    return;
  }
  _pending = true;
  try {
    runReconcile(opts?.force === true);
    if (_dirty) {
      _dirty = false;
      runReconcile(true);
    }
  } finally {
    _pending = false;
  }
}
function runReconcile(force) {
  const gen = ++_locGen;
  const loc = getDrawerLocation();
  const horizontal = isHorizontalStrip();
  syncHorizontalSplit();
  const key = computeKey(loc);
  if (!force && key === _lastKey)
    return;
  _lastKey = key;
  applyLocationPresentation(loc);
  reconcileTabListPin();
  reconcileMainTabListPin();
  if (gen !== _locGen)
    return;
  syncHorizontalSplit();
  if (isDndDragActive())
    invalidateDndGeometry();
  updateDrawerTabVisibility();
  updateMainMirrorDrawerTabVisibility();
  if (horizontal)
    hideHandles();
  updateStripGutters();
  updateChatReflow();
}
function schedulePresenceReconcile() {
  if (_presenceRaf !== null)
    return;
  const run = () => {
    _presenceRaf = null;
    reconcileDrawerLocation();
  };
  if (typeof requestAnimationFrame === "function") {
    _presenceRaf = requestAnimationFrame(run);
  } else {
    run();
  }
}
function mountDrawerLocation() {
  initDrawerLocation();
  reconcileDrawerLocation({ force: true });
  if (!_unsubModel) {
    _unsubModel = onModelChanged(() => schedulePresenceReconcile());
  }
  return () => {
    if (_unsubModel) {
      _unsubModel();
      _unsubModel = null;
    }
    if (_presenceRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(_presenceRaf);
    }
    _presenceRaf = null;
  };
}
function initDrawerLocation() {
  injectHorizontalStripStyles();
  applyLocationPresentation(getDrawerLocation());
}
function clearDrawerLocation() {
  _locGen++;
  _pending = false;
  _dirty = false;
  _lastKey = null;
  if (_presenceRaf !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(_presenceRaf);
  }
  _presenceRaf = null;
  if (_unsubModel) {
    _unsubModel();
    _unsubModel = null;
  }
  clearHorizontalSplit();
  if (typeof document === "undefined" || !document.documentElement)
    return;
  const root = document.documentElement;
  root.classList?.remove?.(LOCATION_CLASS_SIDES);
  root.classList?.remove?.(LOCATION_CLASS_TOP);
  root.classList?.remove?.(LOCATION_CLASS_BOTTOM);
  root.style?.removeProperty?.(STRIP_HEIGHT_VAR);
  applyWrapperStripEdge(getSecondaryWrapper(), null);
  applyWrapperStripEdge(getMainMirrorWrapper(), null);
}
var _pending = false, _dirty = false, _locGen = 0, _lastKey = null, _unsubModel = null, _presenceRaf = null;
var init_drawer_location = __esm(() => {
  init_state();
  init_dispatch();
  init_assignment();
  init_store();
  init_mobile_exclusion();
  init_styles();
  init_drawer_shell();
  init_main_mirror_drawer();
  init_secondary();
  init_tab_position();
  init_main_tab_pin();
  init_strip_gutter();
  init_reflow();
  init_buttons();
  init_tab_list_dnd();
});

// src/settings/second-drawer-mode.ts
function isMobileViewportLocal2() {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 600px)").matches;
  } catch {
    return false;
  }
}
function injectDialogStyles() {
  injectStyles(STYLE_ID3, `
    #${HOST_ID} {
      position: fixed;
      inset: 0;
      /* Above Configure Tabs overlay (12000) and drag clone (13000). */
      z-index: 14000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      box-sizing: border-box;
      font-family: var(--lumiverse-font-family, sans-serif);
      animation: canvas-mode-switch-fade 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    #${HOST_ID} .canvas-mode-switch-backdrop {
      position: absolute;
      inset: 0;
      background: color-mix(in srgb, var(--lumiverse-fill-heavy, rgba(0,0,0,0.45)) 85%, transparent);
    }
    #${HOST_ID} .canvas-mode-switch-card {
      position: relative;
      z-index: 1;
      width: min(380px, 100%);
      background: var(--lumiverse-bg-elevated, var(--lumiverse-bg-deep, #1a1a1a));
      border: 1px solid var(--lumiverse-border);
      border-radius: var(--lumiverse-radius-md, 12px);
      box-shadow: var(--lumiverse-shadow-md, 0 12px 32px rgba(0,0,0,0.5));
      padding: 16px;
      box-sizing: border-box;
      animation: canvas-mode-switch-in 120ms ease-out;
    }
    #${HOST_ID} .canvas-mode-switch-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 6px;
    }
    #${HOST_ID} .canvas-mode-switch-title {
      margin: 0;
      font-size: calc(15px * var(--lumiverse-font-scale, 1));
      font-weight: 600;
      line-height: 1.3;
      color: var(--lumiverse-text);
    }
    #${HOST_ID} .canvas-mode-switch-desc {
      margin: 0 0 14px;
      font-size: calc(12px * var(--lumiverse-font-scale, 1));
      line-height: 1.4;
      color: var(--lumiverse-text-muted);
    }
    #${HOST_ID} .canvas-mode-switch-options {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    #${HOST_ID} .canvas-mode-switch-option {
      display: block;
      width: 100%;
      text-align: left;
      padding: 10px 12px;
      border: 1px solid var(--lumiverse-border);
      border-radius: 8px;
      background: var(--lumiverse-bg-050, transparent);
      color: var(--lumiverse-text);
      cursor: pointer;
      font-family: inherit;
      transition: background 0.12s ease, border-color 0.12s ease;
    }
    #${HOST_ID} .canvas-mode-switch-option:hover:not(:disabled) {
      background: var(--lumiverse-primary-020, rgba(66,165,245,0.12));
      border-color: var(--lumiverse-primary, #42a5f5);
    }
    #${HOST_ID} .canvas-mode-switch-option:disabled {
      opacity: 0.55;
      cursor: default;
    }
    #${HOST_ID} .canvas-mode-switch-option-label {
      font-size: calc(13px * var(--lumiverse-font-scale, 1));
      font-weight: 500;
      line-height: 1.3;
      color: var(--lumiverse-text);
    }
    #${HOST_ID} .canvas-mode-switch-option-hint {
      margin-top: 2px;
      font-size: calc(11.5px * var(--lumiverse-font-scale, 1));
      line-height: 1.35;
      color: var(--lumiverse-text-muted);
    }
    @keyframes canvas-mode-switch-fade {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    @keyframes canvas-mode-switch-in {
      from { opacity: 0; transform: scale(0.92); }
      to { opacity: 1; transform: scale(1); }
    }
  `);
}
function makeOptionButton(label, hint) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "canvas-mode-switch-option";
  const labelEl = document.createElement("div");
  labelEl.className = "canvas-mode-switch-option-label";
  labelEl.textContent = label;
  const hintEl = document.createElement("div");
  hintEl.className = "canvas-mode-switch-option-hint";
  hintEl.textContent = hint;
  btn.appendChild(labelEl);
  btn.appendChild(hintEl);
  return btn;
}
function cleanupDialogListeners() {
  if (_dialogKeydown) {
    document.removeEventListener("keydown", _dialogKeydown);
    _dialogKeydown = null;
  }
}
function hideModeSwitchDialog() {
  cleanupDialogListeners();
  if (_dialogHost) {
    _dialogHost.remove();
    _dialogHost = null;
  }
}
function showModeSwitchDialog() {
  return new Promise((resolve) => {
    injectDialogStyles();
    const host = document.createElement("div");
    host.id = HOST_ID;
    host.setAttribute("role", "dialog");
    host.setAttribute("aria-modal", "true");
    const backdrop = document.createElement("div");
    backdrop.className = "canvas-mode-switch-backdrop";
    backdrop.addEventListener("click", () => {
      resolve("cancel");
      hideModeSwitchDialog();
    });
    const card = document.createElement("div");
    card.className = "canvas-mode-switch-card";
    card.addEventListener("click", (e) => e.stopPropagation());
    const header = document.createElement("div");
    header.className = "canvas-mode-switch-header";
    const title = document.createElement("h3");
    title.className = "canvas-mode-switch-title";
    title.textContent = "Unsaved configure changes";
    header.appendChild(title);
    const desc = document.createElement("p");
    desc.className = "canvas-mode-switch-desc";
    desc.textContent = "You have unsaved changes in the Configure Tabs dialog. Choose what to do before disabling the second drawer.";
    const options = document.createElement("div");
    options.className = "canvas-mode-switch-options";
    const applyBtn = makeOptionButton("Apply and switch", "Save current tab arrangement, then disable the second drawer.");
    const discardBtn = makeOptionButton("Discard and switch", "Discard unsaved changes, then disable the second drawer.");
    const cancelBtn = makeOptionButton("Cancel", "Stay in Configure Tabs without disabling the second drawer.");
    const setBusy = (busy) => {
      applyBtn.disabled = busy;
      discardBtn.disabled = busy;
      cancelBtn.disabled = busy;
    };
    applyBtn.addEventListener("click", () => {
      if (applyBtn.disabled)
        return;
      setBusy(true);
      resolve("apply");
      hideModeSwitchDialog();
    });
    discardBtn.addEventListener("click", () => {
      if (discardBtn.disabled)
        return;
      setBusy(true);
      resolve("discard");
      hideModeSwitchDialog();
    });
    cancelBtn.addEventListener("click", () => {
      resolve("cancel");
      hideModeSwitchDialog();
    });
    options.appendChild(applyBtn);
    options.appendChild(discardBtn);
    options.appendChild(cancelBtn);
    card.appendChild(header);
    card.appendChild(desc);
    card.appendChild(options);
    host.appendChild(backdrop);
    host.appendChild(card);
    _dialogKeydown = (e) => {
      if (e.key !== "Escape")
        return;
      if (applyBtn.disabled)
        return;
      e.preventDefault();
      e.stopPropagation();
      resolve("cancel");
      hideModeSwitchDialog();
    };
    document.addEventListener("keydown", _dialogKeydown);
    document.body.appendChild(host);
    _dialogHost = host;
    cancelBtn.focus();
  });
}
function guardConfigureDirty(opts) {
  if (opts?.silent) {
    return (async () => {
      try {
        const m = await Promise.resolve().then(() => (init_configure_modal(), {}));
        if (isConfigureTabsModalOpen()) {
          await flushConfigureCommits();
        }
      } catch (err) {
        dwarn("[second-drawer-mode] silent flush failed:", err);
      }
      return "proceed";
    })();
  }
  if (_dirtyGuard)
    return _dirtyGuard;
  _dirtyGuard = runGuardConfigureDirty().finally(() => {
    _dirtyGuard = null;
  });
  return _dirtyGuard;
}
async function runGuardConfigureDirty() {
  let userChoice = "clean";
  try {
    const m = await Promise.resolve().then(() => (init_configure_modal(), {}));
    if (isConfigureTabsModalOpen()) {
      try {
        await flushConfigureCommits();
      } catch (err) {
        dwarn("[second-drawer-mode] flushConfigureCommits failed:", err);
        return "proceed";
      }
      const draft = getConfigureDraftRef();
      const base = getConfigureBaseRef();
      if (draft && base) {
        await Promise.resolve().then(() => init_configure_model());
        if (isDraftDirty(draft, base)) {
          userChoice = await showModeSwitchDialog();
        }
      }
    }
  } catch (err) {
    dwarn("[second-drawer-mode] error checking modal state:", err);
    return "proceed";
  }
  if (userChoice === "cancel")
    return "cancel";
  if (userChoice === "apply") {
    try {
      const m = await Promise.resolve().then(() => (init_configure_modal(), {}));
      const draft = getConfigureDraftRef();
      const base = getConfigureBaseRef();
      if (draft && base) {
        const result = await commitConfigureDraftSerial();
        if (!result.ok) {
          dwarn("[second-drawer-mode] commit failed on mode switch:", result.error);
          return "cancel";
        }
      }
    } catch (err) {
      dwarn("[second-drawer-mode] error applying draft on mode switch:", err);
      return "cancel";
    }
  }
  return "proceed";
}
async function finishDisable() {
  const dualSnapshot = snapshotOwnedModelLayout();
  const storedDual = getActiveDualSlot();
  const snapshotTabs = dualSnapshot?.detachedTabs?.length ?? 0;
  const storedTabs = storedDual?.detachedTabs?.length ?? 0;
  if (dualSnapshot && (snapshotTabs > 0 || storedTabs === 0)) {
    setActiveDualSlot(dualSnapshot);
    dlog("[second-drawer-mode] saved dual layout slot:", {
      tabs: snapshotTabs
    });
  }
  let singleLayout = getActiveSingleSlot();
  if (!singleLayout) {
    const fallbackHost = getHost();
    const fallbackModel = getModel();
    if (fallbackModel && fallbackHost) {
      singleLayout = serializeModelToSingleLayout(fallbackModel, (key) => fallbackHost.resolve(key), CANVAS_VERSION);
      dlog("[second-drawer-mode] single layout folded from owned model (no slot)", {
        tabOrder: singleLayout.tabOrder?.length ?? 0,
        hidden: Array.isArray(singleLayout.hiddenTabIds) ? singleLayout.hiddenTabIds.length : 0
      });
    }
  }
  if (!singleLayout) {
    try {
      singleLayout = buildSingleLayoutFromLiveHost();
      dlog("[second-drawer-mode] single layout built from live host (no slot)");
    } catch (err) {
      dwarn("[second-drawer-mode] single layout fallback build failed:", err);
      singleLayout = null;
    }
  }
  setSettings({ secondSidebarEnabled: false });
  const host = getHost();
  if (singleLayout && host) {
    try {
      dlog("[second-drawer-mode] restoring single layout into owned model", {
        tabOrder: Array.isArray(singleLayout.tabOrder) ? singleLayout.tabOrder.length : 0
      });
      const result = await restoreSingleModeLayout(singleLayout, host);
      if (!result.ok) {
        dwarn(`[second-drawer-mode] single-layout restore partial: ${result.reason ?? "unknown"}`);
      }
    } catch (err) {
      dwarn("[second-drawer-mode] single-layout restore failed:", err);
    }
  }
  resetSideRemountStateAfterDisable();
  try {
    const mp = await Promise.resolve().then(() => (init_main_tab_pin(), {}));
    reconcileMainTabListPin();
  } catch (err) {
    dwarn("[second-drawer-mode] reconcileMainTabListPin after disable failed:", err);
  }
  try {
    const r = await Promise.resolve().then(() => (init_handles(), {}));
    refreshResizeHandles();
  } catch (err) {
    dwarn("[second-drawer-mode] refreshResizeHandles after disable failed:", err);
  }
  try {
    const m = await Promise.resolve().then(() => (init_configure_modal(), {}));
    if (isConfigureTabsModalOpen()) {
      refreshConfigureDraftFromLive();
    }
  } catch {}
  const afterModel = getModel();
  dlog("[second-drawer-mode] single mode active", {
    secondSidebarEnabled: false,
    modelPrimary: afterModel?.primary.length ?? 0,
    modelSecondary: afterModel?.secondary.length ?? 0,
    modelSide: afterModel?.side ?? null
  });
  try {
    const dl = await Promise.resolve().then(() => (init_drawer_location(), {}));
    reconcileDrawerLocation();
  } catch (err) {
    dwarn("[second-drawer-mode] reconcileDrawerLocation after disable failed:", err);
  }
}
function requestSecondDrawerMode(next, opts) {
  const runOpts = { silent: opts?.silent };
  if (opts?.nested) {
    return runNestedDrawerTransition(() => runSecondDrawerSwitchDirect(next, runOpts));
  }
  return runDrawerTransition(() => runSecondDrawerSwitchDirect(next, runOpts));
}
async function runSecondDrawerSwitchDirect(firstTarget, opts) {
  let last = getSettings().secondSidebarEnabled;
  let target = firstTarget;
  let i = 0;
  while (last !== target && ++i <= 8) {
    try {
      await runSecondDrawerSwitch(target, opts);
    } catch (e) {
      dwarn("[second-drawer-mode] mode switch run failed:", e);
    }
    last = target;
    target = getSettings().secondSidebarEnabled;
  }
}
async function runSecondDrawerSwitch(target, opts) {
  if (target) {
    if (getSettings().secondSidebarEnabled)
      return;
    const settings = getSettings();
    if ((settings.osMode || settings.taskbarMode && settings.moveControlsToOuterEdge) && isMobileViewportLocal2()) {
      dlog("[second-drawer-mode] enable ignored: mobile taskbars force single drawer");
      return;
    }
    const enableChoice = await guardConfigureDirty({ silent: opts?.silent });
    if (enableChoice === "cancel")
      return;
    await withModeSwitchBarrier(async () => {
      const switchDualSlot = getActiveDualSlot();
      const switchSingleSlot = getActiveSingleSlot();
      dlog("[second-drawer-mode] switching to dual", {
        singleSlotTabs: Array.isArray(switchSingleSlot?.tabOrder) ? switchSingleSlot.tabOrder.length : 0,
        dualSlotTabs: Array.isArray(switchDualSlot?.detachedTabs) ? switchDualSlot.detachedTabs.length : 0,
        modelSecondary: getModel()?.secondary.length ?? 0
      });
      const hostNow = getHost();
      const modelNow = getModel();
      if (hostNow && modelNow) {
        const singleSnapshot = serializeModelToSingleLayout(modelNow, (key) => hostNow.resolve(key), CANVAS_VERSION);
        setActiveSingleSlot(singleSnapshot);
        dlog("[second-drawer-mode] saved single layout slot:", {
          primary: singleSnapshot.tabOrder?.length ?? 0,
          hidden: Array.isArray(singleSnapshot.hiddenTabIds) ? singleSnapshot.hiddenTabIds.length : 0
        });
      }
      const layoutBefore = getLastLoadedLayout();
      const dualSlotBefore = getActiveDualSlot();
      if (!hasDetachedTabs(layoutBefore) && !hasDetachedTabs(dualSlotBefore)) {
        dlog("[second-drawer-mode] first enable — seeding dual layout from live");
        seedDualLayoutFromLive();
      }
      const persistMod = await Promise.resolve().then(() => (init_main_persist(), {}));
      holdMainDrawerReveal();
      try {
        setSettings({ secondSidebarEnabled: true });
        cancelSettingsSave();
        cancelLayoutSave();
        const host = getHost();
        const dualSlot = getActiveDualSlot();
        const restoreSource = [dualSlot].find((l) => l && Array.isArray(l.detachedTabs) && l.detachedTabs.length > 0);
        if (restoreSource && host) {
          dlog("[second-drawer-mode] owned-model restore for re-enable:", {
            tabs: restoreSource.detachedTabs.length,
            source: "dual-slot"
          });
          const result = await restoreSingleModeLayout(restoreSource, host);
          if (!result.ok) {
            dwarn(`[second-drawer-mode] dual-layout restore partial: ${result.reason ?? "unknown"}`);
          }
        }
        persistSettings();
        try {
          await Promise.race([
            bootPlacementDone(),
            new Promise((r) => setTimeout(r, 5000))
          ]);
          await flush();
          await waitForMainContentSettled(1000);
        } catch {}
      } finally {
        releaseMainDrawerReveal();
      }
      try {
        const m = await Promise.resolve().then(() => (init_configure_modal(), {}));
        if (isConfigureTabsModalOpen()) {
          refreshConfigureDraftFromLive();
        }
      } catch {}
      const afterModel = getModel();
      dlog("[second-drawer-mode] dual mode active", {
        secondSidebarEnabled: true,
        modelPrimary: afterModel?.primary.length ?? 0,
        modelSecondary: afterModel?.secondary.length ?? 0,
        modelSide: afterModel?.side ?? null
      });
      try {
        const dl = await Promise.resolve().then(() => (init_drawer_location(), {}));
        reconcileDrawerLocation();
      } catch (err) {
        dwarn("[second-drawer-mode] reconcileDrawerLocation after enable failed:", err);
      }
    });
  } else {
    if (!getSettings().secondSidebarEnabled)
      return;
    const switchSingleSlot = getActiveSingleSlot();
    const switchDualSlot = getActiveDualSlot();
    dlog("[second-drawer-mode] switching to single", {
      singleSlotTabs: Array.isArray(switchSingleSlot?.tabOrder) ? switchSingleSlot.tabOrder.length : 0,
      dualSlotTabs: Array.isArray(switchDualSlot?.detachedTabs) ? switchDualSlot.detachedTabs.length : 0,
      modelSecondary: getModel()?.secondary.length ?? 0
    });
    const choice = await guardConfigureDirty({ silent: opts?.silent });
    if (choice === "cancel")
      return;
    await withModeSwitchBarrier(() => finishDisable());
  }
}
var HOST_ID = "canvas-mode-switch-dialog", STYLE_ID3 = "canvas-mode-switch-dialog-styles", _dialogHost = null, _dialogKeydown = null, _dirtyGuard = null;
var init_second_drawer_mode = __esm(() => {
  init_state();
  init_os_mode();
  init_layout_load();
  init_snapshot();
  init_dispatch();
  init_layout_model();
  init_mode_profiles();
  init_drawer_sync();
  init_log();
  init_mode_transition();
});

// src/tabs/configure-modal.tsx
function injectModalStyles() {
  if (typeof document === "undefined")
    return;
  const existing = document.getElementById(MODAL_STYLE_ID);
  if (existing)
    existing.remove();
  const style = document.createElement("style");
  style.id = MODAL_STYLE_ID;
  style.textContent = `
    /* ── Overlay (host ModalShell backdrop) ── */
    .canvas-configure-tabs-overlay {
      position: fixed;
      inset: 0;
      bottom: calc(0px - var(--ios-viewport-offset, 0px));
      z-index: 12000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      width: var(--app-scaled-viewport-width, calc(100vw / var(--lumiverse-ui-scale, 1)));
      height: var(--app-scaled-viewport-height, calc(100vh / var(--lumiverse-ui-scale, 1)));
      background: var(--lumiverse-modal-backdrop, rgba(0, 0, 0, 0.6));
      animation: canvasConfigureFadeIn 150ms ease-out;
    }
    [data-glass] .canvas-configure-tabs-overlay {
      backdrop-filter: blur(var(--lcs-glass-soft-blur, 6px));
    }
    @keyframes canvasConfigureFadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }

    /* ── Dialog (host ModalShell.modal) ── */
    .canvas-configure-tabs-dialog {
      position: relative;
      display: flex;
      flex-direction: column;
      width: min(720px, calc(100vw - 32px));
      max-height: 85vh;
      background: var(--lumiverse-gradient-modal, var(--lumiverse-bg, #1a1a2e));
      border: 1px solid var(--lumiverse-border, #333);
      border-radius: var(--lumiverse-radius-xl, 16px);
      box-shadow: var(--lumiverse-shadow-md, 0 8px 24px rgba(0, 0, 0, 0.4)),
        0 0 40px var(--lumiverse-primary-020, rgba(74, 158, 255, 0.12));
      color: var(--lumiverse-text, #eee);
      font-family: var(--lumiverse-font-family, sans-serif);
      animation: canvasConfigureDialogEnter 200ms cubic-bezier(0.4, 0, 0.2, 1) both;
      overflow: hidden;
    }
    [data-glass] .canvas-configure-tabs-dialog {
      box-shadow: var(--lumiverse-shadow-xl, 0 20px 60px rgba(0, 0, 0, 0.5));
    }
    @keyframes canvasConfigureDialogEnter {
      from { opacity: 0; transform: scale(0.95) translateY(10px); }
      to   { opacity: 1; transform: scale(1) translateY(0); }
    }

    /* ── Close X (absolute, host CloseButton style) ── */
    .canvas-configure-tabs-close {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      padding: 0;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--lumiverse-text-muted, #888);
      cursor: pointer;
      flex-shrink: 0;
      transition: background 0.15s ease, color 0.15s ease;
    }
    .canvas-configure-tabs-close:hover {
      background: var(--lumiverse-fill, rgba(255,255,255,0.06));
      color: var(--lumiverse-text, #eee);
    }
    .canvas-configure-tabs-close svg {
      width: 16px;
      height: 16px;
    }

    /* ── Header (host .header: column layout) ── */
    .canvas-configure-tabs-header {
      display: flex;
      align-items: flex-start;
      flex-direction: column;
      gap: 4px;
      padding: 16px 20px 12px 20px;
      border-bottom: 1px solid var(--lumiverse-border, #333);
      flex-shrink: 0;
    }
    .canvas-configure-tabs-header-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      width: 100%;
    }
    .canvas-configure-tabs-header-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .canvas-configure-tabs-header h2 {
      margin: 0;
      font-size: calc(16px * var(--lumiverse-font-scale, 1));
      font-weight: 700;
      color: var(--lumiverse-text, #eee);
      letter-spacing: -0.01em;
    }
    .canvas-configure-tabs-subtitle {
      margin: 4px 0 0;
      font-size: calc(11.5px * var(--lumiverse-font-scale, 1));
      line-height: 1.45;
      color: var(--lumiverse-text-dim, #888);
    }
    .canvas-configure-tabs-swap-btn {
      flex-shrink: 0;
      padding: 5px 12px;
      border: 1px solid var(--lumiverse-border, #333);
      border-radius: 6px;
      background: var(--lumiverse-fill, rgba(255,255,255,0.06));
      color: var(--lumiverse-text, #eee);
      font-size: calc(11.5px * var(--lumiverse-font-scale, 1));
      font-family: inherit;
      cursor: pointer;
      white-space: nowrap;
    }
    .canvas-configure-tabs-swap-btn:hover {
      background: var(--lumiverse-fill-strong, rgba(255,255,255,0.12));
    }

    /* ── Second-drawer enable toggle (compact label + switch) ── */
    .canvas-configure-tabs-second-drawer-toggle {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .canvas-configure-tabs-second-drawer-toggle-label {
      font-size: calc(11.5px * var(--lumiverse-font-scale, 1));
      color: var(--lumiverse-text-dim, #888);
      white-space: nowrap;
      user-select: none;
      cursor: pointer;
    }
    .canvas-configure-tabs-second-drawer-toggle-label:hover {
      color: var(--lumiverse-text, #eee);
    }

    /* ── Body (host .body: flex column with gap, overflow-y auto) ── */
    .canvas-configure-tabs-body {
      display: flex;
      flex-direction: row;
      gap: 7px;
      flex: 1 1 auto;
      min-height: 0;
      padding: 12px 20px 20px;
      max-height: min(70vh, 760px);
      overflow-y: auto;
    }

    /* ── Column = one host .section ── */
    .canvas-configure-tabs-column {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 0;
      width: 50%;
    }

    /* ── Section header (host .sectionHeader: column gap 4px) ── */
    .canvas-configure-tabs-section-header {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .canvas-configure-tabs-section-title {
      margin: 0;
      font-size: calc(12px * var(--lumiverse-font-scale, 1));
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--lumiverse-text-secondary, #aaa);
    }
    .canvas-configure-tabs-section-desc {
      margin: 0;
      font-size: calc(11.5px * var(--lumiverse-font-scale, 1));
      line-height: 1.45;
      color: var(--lumiverse-text-dim, #888);
    }

    /* ── Tab list (host .list: gap 8px, no extra padding) ── */
    .canvas-configure-tabs-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      /* Keep cards clear of the scrollbar track (not underlay). */
      scrollbar-gutter: stable;
      padding-right: 10px;
    }

    /* ── Drag overlay clone (follows pointer) ── */
    .canvas-configure-tabs-overlay-clone {
      position: fixed;
      z-index: 13000;
      pointer-events: none;
      margin: 0;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 12px;
      border: 1px solid var(--lumiverse-border, #333);
      border-radius: 14px;
      background: color-mix(in srgb, var(--lumiverse-primary, #4a9eff) 8%, var(--lumiverse-bg-panel, var(--lumiverse-bg, #1a1a2e)));
      box-shadow: 0 10px 30px -8px rgba(0, 0, 0, 0.45),
        0 0 0 1px var(--lumiverse-primary-040, var(--lumiverse-primary, #4a9eff));
      color: var(--lumiverse-text, #eee);
      font-family: var(--lumiverse-font-family, sans-serif);
      opacity: 1;
      will-change: left, top;
      cursor: grabbing;
    }
    /* Drop settle: floating clone eases into its destination row slot (matches live tab-list DnD). */
    .canvas-configure-tabs-overlay-clone.canvas-configure-tabs-overlay-settling {
      transition:
        left ${SETTLE_DURATION_MS2}ms cubic-bezier(0.25, 1, 0.5, 1),
        top ${SETTLE_DURATION_MS2}ms cubic-bezier(0.25, 1, 0.5, 1),
        box-shadow ${SETTLE_DURATION_MS2}ms ease,
        opacity ${SETTLE_DURATION_MS2}ms ease !important;
      box-shadow: 0 2px 8px -2px rgba(0, 0, 0, 0.35);
      cursor: default;
    }

    /* ── Row card (host .row) ── */
    /* Non-core (hideable) tabs use host hover surface; core keeps .row-locked tint. */
    .canvas-configure-tabs-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 12px;
      border: 1px solid var(--lumiverse-border, #333);
      border-radius: 14px;
      background: var(--lumiverse-bg-hover, var(--lumiverse-bg, #1a1a2e));
      touch-action: manipulation;
      user-select: none;
    }
    .canvas-configure-tabs-row.row-locked {
      background: color-mix(in srgb, var(--lumiverse-primary, #4a9eff) 6%, var(--lumiverse-bg-panel, var(--lumiverse-bg, #1a1a2e)));
    }
    /* Hidden (disabled) tabs: no card fill — blend into the dialog so the
       row reads as absent; dimming keeps the disabled cue. Core rows are
       never hidden, so .row-locked keeps its tinted background. */
    .canvas-configure-tabs-row.row-hidden {
      background: transparent;
      opacity: 0.6;
    }
    /* Invisible slot holder while the floating clone is the visible row
       (matches live tab-list DnD placeholder). Overlay uses its own className
       so cloneNode + class replace never inherits opacity:0. */
    .canvas-configure-tabs-row.row-dragging {
      opacity: 0 !important;
    }

    /* ── Drag handle (host GripVertical style) ── */
    .canvas-configure-tabs-drag-handle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      width: 22px;
      height: 28px;
      padding: 0;
      border: none;
      background: transparent;
      color: var(--lumiverse-text-dim, #888);
      border-radius: 6px;
      cursor: grab;
      touch-action: none;
      -webkit-user-select: none;
      user-select: none;
    }
    .canvas-configure-tabs-drag-handle:hover {
      color: var(--lumiverse-text, #eee);
      background: var(--lumiverse-primary-015, rgba(74, 158, 255, 0.15));
    }
    .canvas-configure-tabs-drag-handle:active {
      cursor: grabbing;
    }
    .canvas-configure-tabs-drag-handle svg {
      width: 16px;
      height: 16px;
    }

    /* ── Icon wrap (host .iconWrap) ── */
    .canvas-configure-tabs-icon-wrap {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 30px;
      flex-shrink: 0;
      border-radius: 8px;
      background: var(--lumiverse-primary-015, rgba(74, 158, 255, 0.15));
      color: var(--lumiverse-primary, #4a9eff);
      overflow: hidden;
    }
    .canvas-configure-tabs-icon-wrap svg {
      width: 16px;
      height: 16px;
    }
    .canvas-configure-tabs-icon-wrap img {
      width: 16px;
      height: 16px;
      object-fit: contain;
    }

    /* ── Row info (host .rowInfo: icon + copy) ── */
    .canvas-configure-tabs-row-info {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      min-width: 0;
      flex: 1 1 auto;
    }

    /* ── Copy block ── */
    .canvas-configure-tabs-copy {
      min-width: 0;
    }
    .canvas-configure-tabs-row-title-wrap {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .canvas-configure-tabs-row-title {
      font-size: calc(13px * var(--lumiverse-font-scale, 1));
      font-weight: 600;
      color: var(--lumiverse-text, #eee);
    }
    .canvas-configure-tabs-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--lumiverse-primary-015, rgba(74, 158, 255, 0.15));
      color: var(--lumiverse-primary, #4a9eff);
      font-size: calc(10px * var(--lumiverse-font-scale, 1));
      font-weight: 700;
      letter-spacing: 0.03em;
      text-transform: uppercase;
    }
    .canvas-configure-tabs-badge-muted {
      background: color-mix(in srgb, var(--lumiverse-text-dim, #888) 18%, transparent);
      color: var(--lumiverse-text-secondary, #aaa);
    }
    .canvas-configure-tabs-row-description {
      margin: 2px 0 0;
      font-size: calc(11px * var(--lumiverse-font-scale, 1));
      line-height: 1.45;
      color: var(--lumiverse-text-dim, #888);
    }

    /* ── Toggle switch (unified Canvas switch spec — shared with the
       settings panel: 36×20 border-box track, 14px knob inset 2px, 16px
       travel; knob colors off = text, on = primary-contrast) ── */
    .canvas-configure-tabs-toggle {
      position: relative;
      flex-shrink: 0;
      box-sizing: border-box;
      width: 36px;
      height: 20px;
      padding: 0;
      border: 1px solid var(--lumiverse-border, #555);
      border-radius: 999px;
      background: var(--lumiverse-fill-strong, rgba(0, 0, 0, 0.3));
      cursor: pointer;
      transition: background var(--lumiverse-transition-fast, 150ms ease),
        border-color var(--lumiverse-transition-fast, 150ms ease);
      touch-action: manipulation;
    }
    .canvas-configure-tabs-toggle::after {
      content: '';
      position: absolute;
      top: 2px;
      left: 2px;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: var(--lumiverse-text);
      transition: transform var(--lumiverse-transition-fast, 150ms ease),
        background var(--lumiverse-transition-fast, 150ms ease);
      transition-timing-function: cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .canvas-configure-tabs-toggle.toggle-on {
      background: var(--lumiverse-primary, #4a9eff);
      border-color: var(--lumiverse-primary, #4a9eff);
    }
    .canvas-configure-tabs-toggle.toggle-on::after {
      transform: translateX(16px);
      background: var(--lumiverse-primary-contrast, #fff);
    }
    .canvas-configure-tabs-toggle:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
    @media (prefers-reduced-motion: reduce) {
      .canvas-configure-tabs-toggle,
      .canvas-configure-tabs-toggle::after { transition: none; }
    }

    /* ── Empty column hint ── */
    .canvas-configure-tabs-empty {
      padding: 24px 16px;
      text-align: center;
      color: var(--lumiverse-text-muted, #666);
      font-size: calc(12px * var(--lumiverse-font-scale, 1));
    }

    /* ── Footer ── */
    .canvas-configure-tabs-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 20px;
      border-top: 1px solid var(--lumiverse-border, #333);
      flex-shrink: 0;
    }
    .canvas-configure-tabs-footer-left {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .canvas-configure-tabs-footer-right {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    /* ── Body — single column (second drawer disabled) ── */
    .canvas-configure-tabs-body--single .canvas-configure-tabs-column {
      width: 100%;
    }
    .canvas-configure-tabs-btn {
      padding: 6px 16px;
      border-radius: 8px;
      border: 1px solid var(--lumiverse-border, #333);
      background: var(--lumiverse-fill, rgba(255,255,255,0.06));
      color: var(--lumiverse-text, #eee);
      font-size: calc(12px * var(--lumiverse-font-scale, 1));
      font-family: inherit;
      cursor: pointer;
    }
    .canvas-configure-tabs-btn:hover {
      background: var(--lumiverse-fill-strong, rgba(255,255,255,0.12));
    }
    .canvas-configure-tabs-btn-primary {
      background: var(--lumiverse-primary, #4a9eff);
      border-color: var(--lumiverse-primary, #4a9eff);
      color: white;
    }
    .canvas-configure-tabs-btn-primary:hover {
      opacity: 0.9;
    }
    .canvas-configure-tabs-btn-primary:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .canvas-configure-tabs-error {
      padding: 6px 20px;
      color: var(--lumiverse-error, #e54545);
      font-size: calc(11px * var(--lumiverse-font-scale, 1));
      text-align: right;
    }

    /* ── Responsive: stack columns when narrow ── */
    @media (max-width: 720px) {
      .canvas-configure-tabs-body {
        flex-direction: column;
        /* Bigger gap between the stacked drawer columns. */
        gap: 24px;
        max-height: min(90vh, 800px);
      }
      .canvas-configure-tabs-column {
        width: 100%;
      }
    }
    @media (max-width: 640px) {
      .canvas-configure-tabs-dialog {
        width: min(100vw - 16px, 720px);
      }
      .canvas-configure-tabs-header-row {
        flex-wrap: wrap;
      }
      .canvas-configure-tabs-header {
        padding-left: 12px;
        padding-right: 12px;
        padding-top: 14px;
        padding-bottom: 10px;
      }
      .canvas-configure-tabs-body {
        padding-left: 12px;
        padding-right: 12px;
        padding-top: 12px;
        padding-bottom: 14px;
      }
      .canvas-configure-tabs-row {
        align-items: flex-start;
      }
      /* Footer wraps so Cancel/Done never clip on narrow screens. */
      .canvas-configure-tabs-footer {
        flex-wrap: wrap;
        row-gap: 8px;
        padding-left: 12px;
        padding-right: 12px;
      }
    }
    @media (max-width: 480px) {
      .canvas-configure-tabs-overlay {
        padding: 10px;
      }
    }
  `;
  document.head.appendChild(style);
}
function detachDragListeners() {
  if (_dragMoveHandler) {
    document.removeEventListener("pointermove", _dragMoveHandler);
    _dragMoveHandler = null;
  }
  if (_dragUpHandler) {
    document.removeEventListener("pointerup", _dragUpHandler);
    document.removeEventListener("pointercancel", _dragUpHandler);
    _dragUpHandler = null;
  }
  document.body.style.userSelect = "";
  document.body.style.cursor = "";
}
function cancelOverlaySettle2() {
  if (_settleTimer2 !== null) {
    clearTimeout(_settleTimer2);
    _settleTimer2 = null;
  }
  if (_dragOverlay) {
    _dragOverlay.classList.remove("canvas-configure-tabs-overlay-settling");
  }
  _settling = false;
}
function resolveConfigureSettleDestination(tabId) {
  if (!tabId)
    return null;
  for (const el of document.querySelectorAll(".canvas-configure-tabs-row")) {
    if (el.getAttribute("data-tab-id") === tabId) {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top };
    }
  }
  return null;
}
function animateOverlaySettle2(destLeft, destTop) {
  const overlay = _dragOverlay;
  if (!overlay)
    return Promise.resolve();
  const curLeft = parseFloat(overlay.style.left) || 0;
  const curTop = parseFloat(overlay.style.top) || 0;
  const dx = destLeft - curLeft;
  const dy = destTop - curTop;
  if (Math.hypot(dx, dy) < SETTLE_MIN_DISTANCE_PX2) {
    overlay.style.left = `${destLeft}px`;
    overlay.style.top = `${destTop}px`;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done)
        return;
      done = true;
      overlay.removeEventListener("transitionend", onEnd);
      if (_settleTimer2 !== null) {
        clearTimeout(_settleTimer2);
        _settleTimer2 = null;
      }
      resolve();
    };
    const onEnd = (e) => {
      if (e.target !== overlay)
        return;
      if (e.propertyName && e.propertyName !== "left" && e.propertyName !== "top")
        return;
      finish();
    };
    _settling = true;
    overlay.addEventListener("transitionend", onEnd);
    overlay.classList.add("canvas-configure-tabs-overlay-settling");
    overlay.offsetWidth;
    overlay.style.left = `${destLeft}px`;
    overlay.style.top = `${destTop}px`;
    _settleTimer2 = setTimeout(finish, SETTLE_DURATION_MS2 + 40);
  });
}
function cloneConfigureDraft(d) {
  return {
    drawerSide: d.drawerSide,
    primaryIds: [...d.primaryIds],
    secondaryIds: [...d.secondaryIds],
    builtinOrder: [...d.builtinOrder],
    extensionOrder: [...d.extensionOrder],
    hiddenIds: new Set(d.hiddenIds)
  };
}
function clearDragState2() {
  cancelOverlaySettle2();
  stopAutoScroll();
  if (_dragOverlay) {
    _dragOverlay.remove();
    _dragOverlay = null;
  }
  if (_dragTabId) {
    for (const r of document.querySelectorAll(".canvas-configure-tabs-row")) {
      if (r.getAttribute("data-tab-id") === _dragTabId) {
        r.classList.remove("row-dragging");
        r.style.transform = "";
        r.style.transition = "";
      }
    }
  }
  detachDragListeners();
  _dragActive = false;
  _lastDropTarget = null;
  _flipRects = null;
  _dragTabId = null;
  _dragFromSide = null;
  _dragDraftSnapshot = null;
  _settling = false;
  document.body.style.userSelect = "";
  document.body.style.cursor = "";
}
function getAutoScrollCandidates() {
  const candidates = [];
  for (const el of document.querySelectorAll(".canvas-configure-tabs-list, .canvas-configure-tabs-body")) {
    const node = el;
    if (node.scrollHeight > node.clientHeight + 1)
      candidates.push(node);
  }
  return candidates;
}
function autoScrollForPoint(container, x, y) {
  const rect = container.getBoundingClientRect();
  if (x < rect.left || x > rect.right)
    return { dir: 0, speed: 0 };
  if (y < rect.top - AUTOSCROLL_EDGE_PX || y > rect.bottom + AUTOSCROLL_EDGE_PX) {
    return { dir: 0, speed: 0 };
  }
  if (y < rect.top + AUTOSCROLL_EDGE_PX) {
    const depth = (rect.top + AUTOSCROLL_EDGE_PX - y) / AUTOSCROLL_EDGE_PX;
    return { dir: -1, speed: Math.max(1, Math.round(AUTOSCROLL_SPEED_PX * depth)) };
  }
  if (y > rect.bottom - AUTOSCROLL_EDGE_PX) {
    const depth = (y - (rect.bottom - AUTOSCROLL_EDGE_PX)) / AUTOSCROLL_EDGE_PX;
    return { dir: 1, speed: Math.max(1, Math.round(AUTOSCROLL_SPEED_PX * depth)) };
  }
  return { dir: 0, speed: 0 };
}
function stopAutoScroll() {
  if (_autoScrollRaf !== null) {
    cancelAnimationFrame(_autoScrollRaf);
    _autoScrollRaf = null;
  }
  _autoScrollContainer = null;
  _autoScrollDir = 0;
}
function updateAutoScroll(x, y) {
  if (!_dragActive || _settling) {
    stopAutoScroll();
    return;
  }
  let chosen = null;
  let chosenDepth = -1;
  for (const candidate of getAutoScrollCandidates()) {
    const rect = candidate.getBoundingClientRect();
    if (x < rect.left || x > rect.right)
      continue;
    if (y < rect.top - AUTOSCROLL_EDGE_PX || y > rect.bottom + AUTOSCROLL_EDGE_PX)
      continue;
    let depth = 0;
    let parent = candidate.parentElement;
    while (parent) {
      if (parent.classList.contains("canvas-configure-tabs-list") || parent.classList.contains("canvas-configure-tabs-body")) {
        depth++;
      }
      parent = parent.parentElement;
    }
    if (depth > chosenDepth) {
      chosen = candidate;
      chosenDepth = depth;
    }
  }
  if (!chosen) {
    stopAutoScroll();
    return;
  }
  const { dir } = autoScrollForPoint(chosen, x, y);
  if (dir === 0) {
    stopAutoScroll();
    return;
  }
  if (_autoScrollContainer !== chosen || _autoScrollDir !== dir) {
    _autoScrollContainer = chosen;
    _autoScrollDir = dir;
  }
  if (_autoScrollRaf === null) {
    _autoScrollRaf = requestAnimationFrame(autoScrollFrame);
  }
}
function autoScrollFrame() {
  _autoScrollRaf = null;
  if (!_dragActive || _settling || !_autoScrollContainer || _autoScrollDir === 0)
    return;
  const container = _autoScrollContainer;
  const { dir, speed } = autoScrollForPoint(container, _lastPointerX, _lastPointerY);
  if (dir === 0) {
    stopAutoScroll();
    return;
  }
  container.scrollTop += dir * speed;
  runHitTestAndReorder(_lastPointerX, _lastPointerY);
  updateAutoScroll(_lastPointerX, _lastPointerY);
}
function runHitTestAndReorder(x, y) {
  if (!_dragTabId || _settling)
    return;
  const target_ = hitTestDropTarget2(x, y);
  if (!target_)
    return;
  const prev = _lastDropTarget;
  if (prev && prev.side === target_.side && prev.index === target_.index)
    return;
  _lastDropTarget = target_;
  performDragMove(_dragTabId, target_.side, target_.index);
}
function snapshotFLIPRects() {
  const rects = new Map;
  for (const el of document.querySelectorAll(".canvas-configure-tabs-row")) {
    const id = el.getAttribute("data-tab-id");
    if (id)
      rects.set(id, el.getBoundingClientRect());
  }
  return rects;
}
function applyFLIP2(prevRects, excludeTabId) {
  const animated = [];
  const rows = document.querySelectorAll(".canvas-configure-tabs-row");
  for (const el of rows) {
    const id = el.getAttribute("data-tab-id");
    if (!id || id === excludeTabId || !prevRects.has(id))
      continue;
    const prev = prevRects.get(id);
    const curr = el.getBoundingClientRect();
    const deltaY = prev.top - curr.top;
    if (Math.abs(deltaY) <= 0.5)
      continue;
    const node = el;
    node.style.transition = "none";
    node.style.transform = `translateY(${deltaY}px)`;
    animated.push(node);
  }
  if (animated.length === 0)
    return;
  document.body.offsetHeight;
  requestAnimationFrame(() => {
    for (const node of animated) {
      node.style.transition = "transform 200ms cubic-bezier(0.25, 1, 0.5, 1)";
      node.style.transform = "";
    }
    setTimeout(() => {
      for (const node of animated) {
        node.style.transition = "";
      }
    }, 220);
  });
}
function createDragOverlay2(sourceRow) {
  const overlay = sourceRow.cloneNode(true);
  overlay.className = "canvas-configure-tabs-overlay-clone";
  const rect = sourceRow.getBoundingClientRect();
  overlay.style.width = rect.width + "px";
  overlay.style.height = rect.height + "px";
  overlay.style.left = rect.left + "px";
  overlay.style.top = rect.top + "px";
  const toggle = overlay.querySelector(".canvas-configure-tabs-toggle");
  if (toggle)
    toggle.style.pointerEvents = "none";
  document.body.appendChild(overlay);
  return overlay;
}
function hitTestDropTarget2(x, y) {
  const lists = document.querySelectorAll(".canvas-configure-tabs-list");
  for (const list of lists) {
    const listRect = list.getBoundingClientRect();
    if (x < listRect.left || x > listRect.right)
      continue;
    if (y < listRect.top - 8 || y > listRect.bottom + 8)
      continue;
    const side = list.getAttribute("data-side");
    if (!side)
      continue;
    const rows = Array.from(list.querySelectorAll(".canvas-configure-tabs-row")).filter((r) => r.getAttribute("data-tab-id") !== _dragTabId);
    if (rows.length === 0)
      return { side, index: 0 };
    for (let i = 0;i < rows.length; i++) {
      const rowRect = rows[i].getBoundingClientRect();
      const mid = rowRect.top + rowRect.height / 2;
      if (y < mid)
        return { side, index: i };
    }
    return { side, index: rows.length };
  }
  return null;
}
function performDragMove(tabId, toSide, toIndex) {
  if (!_draftRef)
    return;
  const fromSide = _draftRef.primaryIds.includes(tabId) ? "primary" : "secondary";
  const fromIds = fromSide === "primary" ? _draftRef.primaryIds : _draftRef.secondaryIds;
  const fromIdx = fromIds.indexOf(tabId);
  if (fromIdx === -1)
    return;
  if (fromSide === toSide && toIndex === fromIdx)
    return;
  const prevRects = snapshotFLIPRects();
  if (fromSide === toSide) {
    const spatialSide = leftColumnIsSecondary(_draftRef.drawerSide) ? fromSide === "primary" ? "right" : "left" : fromSide === "primary" ? "left" : "right";
    _draftRef = reorderWithin(_draftRef, spatialSide, fromIdx, toIndex);
  } else {
    _draftRef = moveTab(_draftRef, tabId, toSide, toIndex);
  }
  _dragFromSide = toSide;
  renderModal(_draftRef, _catalogRef, null, false);
  applyFLIP2(prevRects, tabId);
  for (const r of document.querySelectorAll(".canvas-configure-tabs-row")) {
    if (r.getAttribute("data-tab-id") === tabId) {
      r.classList.add("row-dragging");
      break;
    }
  }
}
function cancelDrag(opts) {
  const revert = opts?.revertDraft === true && !_settling && _dragDraftSnapshot;
  if (revert && _dragDraftSnapshot) {
    _draftRef = cloneConfigureDraft(_dragDraftSnapshot);
  }
  clearDragState2();
  if (revert && _draftRef) {
    renderModal(_draftRef, _catalogRef, null, false);
  }
}
async function autoCommit() {
  const prev = _commitPromise;
  const myWork = (async () => {
    if (prev) {
      try {
        await prev;
      } catch {}
    }
    if (!_draftRef || !_baseSnapshotRef)
      return { ok: true };
    if (!isDraftDirty(_draftRef, _baseSnapshotRef))
      return { ok: true };
    const draftToCommit = _draftRef;
    const baseToCommit = _baseSnapshotRef;
    const epochAtStart = _baseEpoch;
    const result = await commitDraftToOwnedModel(draftToCommit);
    if (result.ok) {
      const rebased = rebaseBaseIfEpochUnchanged(draftToCommit, epochAtStart, _baseEpoch);
      if (rebased) {
        _baseSnapshotRef = rebased;
      }
      if (_draftRef === draftToCommit) {
        renderModal(draftToCommit, _catalogRef, null, false);
      }
    } else if (!result.superseded) {
      if (_draftRef === draftToCommit) {
        renderModal(draftToCommit, _catalogRef, result.error, false);
      }
    }
    return result;
  })();
  _commitPromise = myWork.then((r) => r).catch(() => ({ ok: false, error: "auto-commit failed" }));
  return await myWork;
}
async function commitConfigureDraftSerial() {
  return autoCommit();
}
async function flushConfigureCommits() {
  await autoCommit();
  await autoCommit();
}
function _isMobileViewportForConfigure() {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 600px)").matches;
  } catch {
    return false;
  }
}
function ConfigureTabsModalInner(props) {
  const {
    draft,
    catalog,
    primaryTabs,
    secondaryTabs,
    commitError,
    committing,
    secondDrawerEnabled,
    onSwapSide,
    onToggleHide,
    onToggleSecondDrawer,
    onCancel,
    onDone
  } = props;
  const leftIsSecondaryVal = leftColumnIsSecondary(draft.drawerSide);
  const mobileTaskbarSingle = (getSettings().osMode || getSettings().taskbarMode && getSettings().moveControlsToOuterEdge) && _isMobileViewportForConfigure();
  const committingRef = A2(committing);
  committingRef.current = committing;
  const cancelRef = A2(onCancel);
  cancelRef.current = onCancel;
  y2(() => {
    const handler = (e) => {
      if (e.key === "Escape") {
        if (_dragActive || _dragTabId) {
          cancelDrag({ revertDraft: !_settling });
          return;
        }
        if (!committingRef.current)
          cancelRef.current();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);
  const handlePointerDown = q2((e, tabId, side) => {
    const target = e.currentTarget;
    if (!target.classList.contains("canvas-configure-tabs-drag-handle"))
      return;
    if (_settling)
      return;
    e.preventDefault();
    _dragTabId = tabId;
    _dragFromSide = side;
    _dragActive = false;
    _dragStartX = e.clientX;
    _dragStartY = e.clientY;
    _lastDropTarget = null;
    _dragDraftSnapshot = _draftRef ? cloneConfigureDraft(_draftRef) : null;
    const onMove = (ev) => {
      if (_settling)
        return;
      const dx = ev.clientX - _dragStartX;
      const dy = ev.clientY - _dragStartY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (!_dragActive) {
        if (dist < 4)
          return;
        _dragActive = true;
        document.body.style.userSelect = "none";
        document.body.style.cursor = "grabbing";
        const sourceRow = target.closest(".canvas-configure-tabs-row");
        if (sourceRow) {
          const rowRect = sourceRow.getBoundingClientRect();
          _dragOffsetX = ev.clientX - rowRect.left;
          _dragOffsetY = ev.clientY - rowRect.top;
          sourceRow.classList.add("row-dragging");
          _dragOverlay = createDragOverlay2(sourceRow);
        }
      }
      if (_dragOverlay) {
        _dragOverlay.style.left = `${ev.clientX - _dragOffsetX}px`;
        _dragOverlay.style.top = `${ev.clientY - _dragOffsetY}px`;
      }
      _lastPointerX = ev.clientX;
      _lastPointerY = ev.clientY;
      updateAutoScroll(ev.clientX, ev.clientY);
      runHitTestAndReorder(ev.clientX, ev.clientY);
    };
    const onUp = async (_ev) => {
      detachDragListeners();
      stopAutoScroll();
      _dragDraftSnapshot = null;
      try {
        if (_dragActive && _dragOverlay && _dragTabId) {
          const dest = resolveConfigureSettleDestination(_dragTabId);
          if (dest) {
            await animateOverlaySettle2(dest.left, dest.top);
          }
        }
      } finally {
        clearDragState2();
        autoCommit();
      }
    };
    _dragMoveHandler = onMove;
    _dragUpHandler = onUp;
    document.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
  }, []);
  const renderIcon = (tab) => {
    if (tab.kind === "builtin") {
      const svg = BUILTIN_ICON_SVGS[tab.id];
      if (svg) {
        return /* @__PURE__ */ u3("span", {
          class: "canvas-configure-tabs-icon-wrap",
          dangerouslySetInnerHTML: { __html: svg }
        });
      }
    }
    if (tab.kind === "extension" && tab.iconSvg) {
      return /* @__PURE__ */ u3("span", {
        class: "canvas-configure-tabs-icon-wrap",
        dangerouslySetInnerHTML: { __html: tab.iconSvg }
      });
    }
    if (tab.kind === "extension" && tab.iconUrl) {
      return /* @__PURE__ */ u3("span", {
        class: "canvas-configure-tabs-icon-wrap",
        children: /* @__PURE__ */ u3("img", {
          src: tab.iconUrl,
          alt: ""
        })
      });
    }
    return /* @__PURE__ */ u3("span", {
      class: "canvas-configure-tabs-icon-wrap",
      style: "font-size:15px;font-weight:600;",
      children: tab.title.charAt(0)
    });
  };
  const renderTabRow = (tab, index, side) => {
    const isHidden = draft.hiddenIds.has(tab.id);
    const coreUnlocked = !!getSettings().coreTabsHidden;
    const isLocked = tab.hideLocked && !coreUnlocked;
    const isCore = tab.kind === "builtin" && tab.hideLocked;
    const description = tab.description || "";
    return /* @__PURE__ */ u3("div", {
      class: `canvas-configure-tabs-row${isHidden ? " row-hidden" : ""}${isLocked ? " row-locked" : ""}`,
      "data-tab-id": tab.id,
      "data-row-index": index,
      children: [
        /* @__PURE__ */ u3("span", {
          class: "canvas-configure-tabs-drag-handle",
          title: "Drag to reorder",
          onPointerDown: (e) => handlePointerDown(e, tab.id, side),
          children: /* @__PURE__ */ u3("svg", {
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "1.5",
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
            children: [
              /* @__PURE__ */ u3("circle", {
                cx: "9",
                cy: "5",
                r: "1.5"
              }),
              /* @__PURE__ */ u3("circle", {
                cx: "9",
                cy: "12",
                r: "1.5"
              }),
              /* @__PURE__ */ u3("circle", {
                cx: "9",
                cy: "19",
                r: "1.5"
              }),
              /* @__PURE__ */ u3("circle", {
                cx: "15",
                cy: "5",
                r: "1.5"
              }),
              /* @__PURE__ */ u3("circle", {
                cx: "15",
                cy: "12",
                r: "1.5"
              }),
              /* @__PURE__ */ u3("circle", {
                cx: "15",
                cy: "19",
                r: "1.5"
              })
            ]
          })
        }),
        /* @__PURE__ */ u3("div", {
          class: "canvas-configure-tabs-row-info",
          children: [
            renderIcon(tab),
            /* @__PURE__ */ u3("div", {
              class: "canvas-configure-tabs-copy",
              children: [
                /* @__PURE__ */ u3("div", {
                  class: "canvas-configure-tabs-row-title-wrap",
                  children: [
                    /* @__PURE__ */ u3("span", {
                      class: "canvas-configure-tabs-row-title",
                      children: tab.title
                    }),
                    isCore && /* @__PURE__ */ u3("span", {
                      class: "canvas-configure-tabs-badge",
                      children: "Core"
                    }),
                    tab.kind === "extension" && /* @__PURE__ */ u3("span", {
                      class: "canvas-configure-tabs-badge canvas-configure-tabs-badge-muted",
                      children: "Extension"
                    })
                  ]
                }),
                description && /* @__PURE__ */ u3("p", {
                  class: "canvas-configure-tabs-row-description",
                  children: description
                })
              ]
            })
          ]
        }),
        /* @__PURE__ */ u3("button", {
          class: `canvas-configure-tabs-toggle${!isHidden ? " toggle-on" : ""}`,
          disabled: isLocked,
          title: isLocked ? "Cannot hide this tab" : isHidden ? "Show tab" : "Hide tab",
          onClick: (e) => {
            e.stopPropagation();
            onToggleHide(tab.id, !isHidden);
          },
          onPointerDown: (e) => e.stopPropagation(),
          onMouseDown: (e) => e.stopPropagation()
        })
      ]
    }, tab.id);
  };
  const primaryDesc = leftIsSecondaryVal ? "Tabs shown in the right sidebar drawer." : "Tabs shown in the left sidebar drawer.";
  const secondaryDesc = leftIsSecondaryVal ? "Tabs shown in the left sidebar drawer." : "Tabs shown in the right sidebar drawer.";
  const renderColumnHeader = (title, desc) => /* @__PURE__ */ u3("div", {
    class: "canvas-configure-tabs-section-header",
    children: [
      /* @__PURE__ */ u3("h3", {
        class: "canvas-configure-tabs-section-title",
        children: title
      }),
      /* @__PURE__ */ u3("p", {
        class: "canvas-configure-tabs-section-desc",
        children: desc
      })
    ]
  });
  const renderColumn = (tabs, side, sectionHeader) => /* @__PURE__ */ u3("div", {
    class: "canvas-configure-tabs-column",
    children: [
      sectionHeader,
      /* @__PURE__ */ u3("div", {
        class: "canvas-configure-tabs-list",
        "data-side": side,
        children: tabs.length === 0 ? /* @__PURE__ */ u3("div", {
          class: "canvas-configure-tabs-empty",
          children: "No tabs assigned"
        }) : tabs.map((tab, i) => renderTabRow(tab, i, side))
      })
    ]
  });
  const leftColumn = renderColumn(leftIsSecondaryVal ? secondaryTabs : primaryTabs, leftIsSecondaryVal ? "secondary" : "primary", renderColumnHeader(leftIsSecondaryVal ? "Second Drawer Tabs" : "Main Drawer Tabs", leftIsSecondaryVal ? secondaryDesc : primaryDesc));
  const rightColumn = renderColumn(leftIsSecondaryVal ? primaryTabs : secondaryTabs, leftIsSecondaryVal ? "primary" : "secondary", renderColumnHeader(leftIsSecondaryVal ? "Main Drawer Tabs" : "Second Drawer Tabs", leftIsSecondaryVal ? primaryDesc : secondaryDesc));
  return /* @__PURE__ */ u3("div", {
    class: "canvas-configure-tabs-overlay",
    onClick: (e) => {
      if (e.target === e.currentTarget)
        onCancel();
    },
    children: /* @__PURE__ */ u3("div", {
      class: "canvas-configure-tabs-dialog",
      onClick: (e) => e.stopPropagation(),
      children: [
        /* @__PURE__ */ u3("div", {
          class: "canvas-configure-tabs-header",
          children: [
            /* @__PURE__ */ u3("div", {
              class: "canvas-configure-tabs-header-row",
              children: [
                /* @__PURE__ */ u3("h2", {
                  children: "Configure Tabs"
                }),
                /* @__PURE__ */ u3("div", {
                  class: "canvas-configure-tabs-header-actions",
                  children: /* @__PURE__ */ u3("button", {
                    class: "canvas-configure-tabs-close",
                    type: "button",
                    title: "Close",
                    onClick: () => onCancel(),
                    onPointerDown: (e) => e.stopPropagation(),
                    children: /* @__PURE__ */ u3("svg", {
                      viewBox: "0 0 24 24",
                      fill: "none",
                      stroke: "currentColor",
                      "stroke-width": "2",
                      "stroke-linecap": "round",
                      "stroke-linejoin": "round",
                      children: [
                        /* @__PURE__ */ u3("line", {
                          x1: "18",
                          y1: "6",
                          x2: "6",
                          y2: "18"
                        }),
                        /* @__PURE__ */ u3("line", {
                          x1: "6",
                          y1: "6",
                          x2: "18",
                          y2: "18"
                        })
                      ]
                    })
                  })
                })
              ]
            }),
            /* @__PURE__ */ u3("p", {
              class: "canvas-configure-tabs-subtitle",
              children: getSettings().coreTabsHidden ? "Drag to reorder sidebar tabs. Toggle to hide tabs; closing a core tab in OS mode hides it here too." : "Drag to reorder sidebar tabs. Toggle to hide optional tabs; core tabs always remain visible."
            })
          ]
        }),
        secondDrawerEnabled ? /* @__PURE__ */ u3("div", {
          class: "canvas-configure-tabs-body",
          children: [
            leftColumn,
            rightColumn
          ]
        }) : /* @__PURE__ */ u3("div", {
          class: "canvas-configure-tabs-body canvas-configure-tabs-body--single",
          children: renderColumn(primaryTabs, "primary", renderColumnHeader("Drawer Tabs", "Tabs in the sidebar drawer."))
        }),
        commitError && /* @__PURE__ */ u3("div", {
          class: "canvas-configure-tabs-error",
          children: commitError
        }),
        /* @__PURE__ */ u3("div", {
          class: "canvas-configure-tabs-footer",
          children: [
            /* @__PURE__ */ u3("div", {
              class: "canvas-configure-tabs-footer-left",
              children: [
                /* @__PURE__ */ u3("div", {
                  class: "canvas-configure-tabs-second-drawer-toggle",
                  children: [
                    /* @__PURE__ */ u3("span", {
                      class: "canvas-configure-tabs-second-drawer-toggle-label",
                      title: mobileTaskbarSingle ? "OS and Taskbar use single-drawer mode on mobile — choose Vanilla first." : undefined,
                      onClick: () => {
                        if (!mobileTaskbarSingle)
                          onToggleSecondDrawer();
                      },
                      children: "Second drawer"
                    }),
                    /* @__PURE__ */ u3("button", {
                      class: `canvas-configure-tabs-toggle${secondDrawerEnabled ? " toggle-on" : ""}`,
                      disabled: mobileTaskbarSingle,
                      title: mobileTaskbarSingle ? "OS and Taskbar use single-drawer mode on mobile — choose Vanilla first." : undefined,
                      onClick: (e) => {
                        e.stopPropagation();
                        if (!mobileTaskbarSingle)
                          onToggleSecondDrawer();
                      }
                    })
                  ]
                }),
                secondDrawerEnabled && /* @__PURE__ */ u3("button", {
                  class: "canvas-configure-tabs-swap-btn",
                  onClick: onSwapSide,
                  children: "Swap drawer locations"
                })
              ]
            }),
            /* @__PURE__ */ u3("div", {
              class: "canvas-configure-tabs-footer-right",
              children: [
                /* @__PURE__ */ u3("button", {
                  class: "canvas-configure-tabs-btn",
                  onClick: onCancel,
                  disabled: committing,
                  children: "Cancel"
                }),
                /* @__PURE__ */ u3("button", {
                  class: "canvas-configure-tabs-btn canvas-configure-tabs-btn-primary",
                  onClick: onDone,
                  disabled: committing,
                  children: committing ? "Applying…" : "Done"
                })
              ]
            })
          ]
        })
      ]
    })
  });
}
function buildLiveDraftAndBase() {
  const catalog = filterCatalogToLive(getFullCatalog(), getHost(), new Set(getLiveIdAssignments().keys()));
  const hostSettings = getHostDrawerSettings();
  const currentAssignments = new Map(getLiveIdAssignments());
  const hostSide = hostSettings?.side;
  const drawerSide = hostSide || getMainDrawerSide();
  const sideSource = hostSide ? "host-settings" : "dom";
  const model = getModel();
  const host = getHost();
  if (model && host) {
    const resolveId = (key) => host.resolve(key);
    const toIds = (keys) => {
      const out = [];
      for (const key of keys) {
        const id = resolveId(key);
        if (id)
          out.push(id);
      }
      return out;
    };
    const modelPrimaryIds = toIds(model.primary);
    const modelSecondaryIds = toIds(model.secondary);
    const modelHiddenIds = toIds(model.hidden);
    const draftFromModel = createDraft({
      catalog,
      tabOrder: [...modelPrimaryIds, ...modelSecondaryIds],
      hiddenTabIds: modelHiddenIds,
      drawerSide,
      assignments: currentAssignments
    });
    const draft = alignDraftToLiveVisibleOrder(draftFromModel, readLivePrimaryTabIds(), readLiveSecondaryTabIds());
    const base = baseSnapshotFromDraft(draft);
    dlog("[configure-modal] draft from model", {
      side: draft.drawerSide,
      sideSource,
      primary: draft.primaryIds.length,
      secondary: draft.secondaryIds.length,
      hidden: draft.hiddenIds.size,
      unresolved: model.primary.length + model.secondary.length - modelPrimaryIds.length - modelSecondaryIds.length
    });
    return { draft, base, catalog };
  }
  const healedHidden = resolveHiddenTabIdsForDraft(mergeHiddenTabIdLists(hostSettings?.hiddenTabIds, getCanvasHiddenTabIds()), catalog.map((t) => t.id));
  const draftFromHost = createDraft({
    catalog,
    tabOrder: hostSettings?.tabOrder || [],
    hiddenTabIds: healedHidden,
    drawerSide,
    assignments: currentAssignments
  });
  const draft = alignDraftToLiveVisibleOrder(draftFromHost, readLivePrimaryTabIds(), readLiveSecondaryTabIds());
  const base = baseSnapshotFromDraft(draft);
  dlog("[configure-modal] draft from live", {
    side: draft.drawerSide,
    sideSource,
    primary: draft.primaryIds.length,
    secondary: draft.secondaryIds.length,
    hidden: draft.hiddenIds.size,
    secondDrawerEnabled: getSettings().secondSidebarEnabled
  });
  return { draft, base, catalog };
}
async function openConfigureTabsModal() {
  if (typeof document === "undefined")
    return;
  if (_openInProgress)
    return;
  _openInProgress = true;
  try {
    if (getSettings().unhideVanillaTabs) {
      try {
        await Promise.resolve().then(() => init_unhide_vanilla());
        await ensureVanillaTabsUnhiddenBeforeConfigure();
      } catch (err) {
        dlog("[configure-modal] waiting for Lumiverse tabs before open failed", String(err));
      }
    }
    if (_modalContainer) {
      _modalContainer.style.display = "flex";
      return;
    }
    injectModalStyles();
    document.body.style.overflow = "hidden";
    const { draft, base, catalog } = buildLiveDraftAndBase();
    _draftRef = draft;
    _baseSnapshotRef = base;
    _baseEpoch++;
    dlog("[configure-modal] open (draft built from live)");
    _modalContainer = document.createElement("div");
    _modalContainer.id = "canvas-configure-tabs-modal";
    document.body.appendChild(_modalContainer);
    renderModal(draft, catalog, null, false);
  } finally {
    _openInProgress = false;
  }
}
function refreshConfigureDraftFromLive() {
  if (!_modalContainer)
    return;
  const { draft, base, catalog } = buildLiveDraftAndBase();
  _draftRef = draft;
  _baseSnapshotRef = base;
  _baseEpoch++;
  dlog("[configure-modal] refresh from live (draft rebuilt)");
  renderModal(draft, catalog, null, false);
}
function closeConfigureTabsModal(_opts) {
  if (!_modalContainer)
    return true;
  unmountModal();
  return true;
}
function getConfigureDraftRef() {
  return _draftRef;
}
function getConfigureBaseRef() {
  return _baseSnapshotRef;
}
function isConfigureTabsModalOpen() {
  return _modalContainer !== null && _modalContainer.isConnected;
}
function renderModal(draft, catalog, commitError, committing) {
  _catalogRef = catalog;
  if (!_modalContainer)
    return;
  const { primary, secondary } = partitionDisplayLists(draft, catalog);
  R(/* @__PURE__ */ u3(ConfigureTabsModalInner, {
    draft,
    catalog,
    primaryTabs: primary,
    secondaryTabs: secondary,
    commitError,
    committing,
    secondDrawerEnabled: getSettings().secondSidebarEnabled,
    onSwapSide: () => {
      if (!_draftRef)
        return;
      const before = _draftRef.drawerSide;
      const next = swapDrawerSide(_draftRef);
      _draftRef = next;
      dlog("[configure-modal] swap drawer locations", {
        draftSideBefore: before,
        draftSideAfter: next.drawerSide,
        modelSide: getModel()?.side ?? null,
        visibleSide: getMainDrawerSide()
      });
      renderModal(next, catalog, null, false);
      autoCommit();
    },
    onToggleHide: (tabId, hidden) => {
      if (!_draftRef)
        return;
      const next = setHidden(_draftRef, tabId, hidden, !!getSettings().coreTabsHidden);
      _draftRef = next;
      renderModal(next, catalog, null, false);
      autoCommit();
    },
    onToggleSecondDrawer: () => {
      const target = !getSettings().secondSidebarEnabled;
      dlog("[configure-modal] enable second drawer toggle", {
        target,
        current: getSettings().secondSidebarEnabled
      });
      Promise.resolve().then(() => (init_second_drawer_mode(), {})).then((m) => {
        requestSecondDrawerMode(target);
      }).catch((err) => {
        dwarn("[configure-modal] second-drawer-mode import failed:", err);
      });
    },
    onCancel: () => {
      closeConfigureTabsModal();
    },
    onDone: async () => {
      if (!_draftRef || !_baseSnapshotRef)
        return;
      renderModal(_draftRef, catalog, null, true);
      try {
        await flushConfigureCommits();
      } catch (err) {
        dwarn("[configure-modal] Done flush failed:", err);
      }
      if (!_draftRef || !_baseSnapshotRef)
        return;
      if (isDraftDirty(_draftRef, _baseSnapshotRef)) {
        const result = await commitDraftToOwnedModel(_draftRef);
        if (!result.ok) {
          if (!result.superseded) {
            renderModal(_draftRef, catalog, result.error, false);
          }
          return;
        }
        _baseSnapshotRef = baseSnapshotFromDraft(_draftRef);
      }
      unmountModal();
    }
  }), _modalContainer);
}
function unmountModal() {
  if (!_modalContainer)
    return;
  R(null, _modalContainer);
  _modalContainer.remove();
  _modalContainer = null;
  _draftRef = null;
  _baseSnapshotRef = null;
  clearDragState2();
  document.body.style.overflow = "";
}
var _modalContainer = null, _openInProgress = false, _draftRef = null, _baseSnapshotRef = null, _baseEpoch = 0, _dragTabId = null, _dragFromSide = null, _dragActive = false, _dragOverlay = null, _dragOffsetX = 0, _dragOffsetY = 0, _dragStartX = 0, _dragStartY = 0, _lastDropTarget = null, _flipRects = null, _dragMoveHandler = null, _dragUpHandler = null, _settleTimer2 = null, _settling = false, _commitPromise = null, _dragDraftSnapshot = null, _lastPointerX = 0, _lastPointerY = 0, _autoScrollContainer = null, _autoScrollDir = 0, _autoScrollRaf = null, SETTLE_DURATION_MS2 = 140, SETTLE_MIN_DISTANCE_PX2 = 2, AUTOSCROLL_EDGE_PX = 56, AUTOSCROLL_SPEED_PX = 14, MODAL_STYLE_ID = "canvas-configure-tabs-styles", _catalogRef;
var init_configure_modal = __esm(() => {
  init_preact_module();
  init_hooks_module();
  init_configure_model();
  init_configure_catalog();
  init_builtin_icons();
  init_canvas_hidden();
  init_hidden_tabs();
  init_host_settings();
  init_store();
  init_assignment();
  init_owned_commit();
  init_dispatch();
  init_live_tab_order();
  init_state();
  init_log();
  init_jsxRuntime_module();
  _catalogRef = [];
});

// src/tabs/tab-context-menu.ts
function hideAssignmentMenu() {
  if (_contextMenu) {
    _contextMenu.remove();
    _contextMenu = null;
  }
  _lastContextMenuTarget = null;
}
function showAssignmentMenu(x, y, tabId, tabTitle, originatingTarget) {
  if (_showAssignmentMenuOverride) {
    _showAssignmentMenuOverride(x, y, tabId, tabTitle, originatingTarget);
    return;
  }
  const secondEnabled = getSettings().secondSidebarEnabled;
  const currentSidebar = getTabSidebar(tabId);
  const onSecondary = currentSidebar === "secondary";
  const moveLabel = onSecondary ? "Move to main drawer" : "Move to second drawer";
  const moveTarget = onSecondary ? "primary" : "secondary";
  const canShowMove = moveTarget === "primary" || secondEnabled;
  if (!_contextMenu) {
    _contextMenu = createAssignmentContextMenu();
    document.body.appendChild(_contextMenu);
  }
  _contextMenu.innerHTML = "";
  const showLabels = isShowTabLabels();
  const toggleLabel = showLabels ? "Hide tab labels" : "Show tab labels";
  const toggleItem = createAssignmentContextMenuItem(toggleLabel, () => {
    const next = !showLabels;
    const ok = patchHostDrawerSettings({ showTabLabels: next });
    syncSecondaryTabLabels(next);
    if (ok) {
      requestAnimationFrame(() => syncSecondaryTabLabels(next));
    }
  }, { danger: showLabels });
  _contextMenu.appendChild(toggleItem);
  const configureItem = createAssignmentContextMenuItem("Configure tabs", () => {
    Promise.resolve().then(() => (init_configure_modal(), {})).then((m) => openConfigureTabsModal()).catch((err) => console.warn("[tab-context-menu] configure modal load failed:", err));
  });
  _contextMenu.appendChild(configureItem);
  if (canShowMove) {
    const divider = createDivider();
    _contextMenu.appendChild(divider);
    const moveItem = createAssignmentContextMenuItem(moveLabel, () => {
      dlog(`[tabmove] secondary context-menu CLICK: tabId="${tabId}" target=${moveTarget} label="${moveLabel}"`);
      placementFirstMoveByLiveId(tabId, moveTarget).catch((err) => {
        console.warn("[tabmove] secondary context-menu placement-first move failed:", err);
        dispatchMoveByLiveId(tabId, false).catch((err2) => {
          console.warn("[tabmove] secondary context-menu dispatchMoveByLiveId fallback also failed:", err2);
        });
      });
    });
    _contextMenu.appendChild(moveItem);
  }
  if (isOsModeEnabled()) {
    const side = currentSidebar === "secondary" ? "secondary" : "primary";
    let windowOpen = false;
    try {
      const host = getHost();
      const model = getModel();
      const key = host?.findKey?.(tabId) ?? null;
      windowOpen = !!(key && model && model.active[side] === key);
    } catch {
      windowOpen = false;
    }
    const divider = createDivider();
    _contextMenu.appendChild(divider);
    if (windowOpen) {
      const minimizeItem = createAssignmentContextMenuItem("Minimize", () => {
        Promise.resolve().then(() => (init_actions(), {})).then((m) => minimizeWindowByLiveId(tabId, side));
      });
      _contextMenu.appendChild(minimizeItem);
    }
    const closeItem = createAssignmentContextMenuItem("Close", () => {
      Promise.resolve().then(() => (init_actions(), {})).then((m) => closeWindowByLiveId(tabId));
    });
    _contextMenu.appendChild(closeItem);
  }
  _contextMenu.style.left = `${x}px`;
  _contextMenu.style.top = `${y}px`;
  _contextMenu.style.display = "block";
  _lastContextMenuTarget = originatingTarget ?? null;
  requestAnimationFrame(() => {
    const rect = _contextMenu.getBoundingClientRect();
    if (rect.right > window.innerWidth) {
      _contextMenu.style.left = `${window.innerWidth - rect.width - 8}px`;
    }
    if (rect.bottom > window.innerHeight) {
      _contextMenu.style.top = `${window.innerHeight - rect.height - 8}px`;
    }
  });
}
function createAssignmentContextMenu() {
  injectAssignmentContextMenuStyles();
  const menu = document.createElement("div");
  menu.className = "canvas-tab-context-menu";
  menu.style.cssText = `
    position: fixed;
    z-index: 11000;
    min-width: 180px;
    padding: 4px;
    background: var(--lumiverse-bg-deep);
    border: 1px solid var(--lumiverse-border);
    border-radius: 10px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.04);
    animation: contextMenuIn 120ms ease-out forwards;
    transform-origin: top left;
    display: none;
  `;
  return menu;
}
function createDivider() {
  const div = document.createElement("div");
  div.setAttribute("role", "separator");
  div.style.cssText = `
    height: 1px;
    margin: 4px 8px;
    background: var(--lumiverse-border);
    flex-shrink: 0;
  `;
  return div;
}
function injectAssignmentContextMenuStyles() {
  injectStyles("canvas-ux-context-menu-styles", `
    @keyframes contextMenuIn {
      from { opacity: 0; transform: scale(0.92); }
      to   { opacity: 1; transform: scale(1); }
    }
    @media not (pointer: coarse) {
      body[data-glass] .canvas-tab-context-menu {
        background: color-mix(in srgb, var(--lumiverse-bg-deep) 80%, transparent) !important;
        backdrop-filter: blur(var(--lcs-glass-blur, 8px));
      }
    }
  `);
}
function createAssignmentContextMenuItem(label, onClick, opts) {
  const item = document.createElement("button");
  item.style.cssText = `
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 8px 12px;
    border: none;
    border-radius: 6px;
    background: none;
    color: ${opts?.danger ? "var(--lumiverse-error, #e54545)" : "var(--lumiverse-text)"};
    font-size: calc(12.5px * var(--lumiverse-font-scale, 1));
    font-family: inherit;
    cursor: pointer;
    transition: background 120ms ease;
    text-align: left;
  `;
  item.textContent = label;
  item.addEventListener("mouseenter", () => {
    item.style.background = opts?.danger ? "var(--lumiverse-danger-015)" : "var(--lumiverse-fill, rgba(255, 255, 255, 0.06))";
  });
  item.addEventListener("mouseleave", () => {
    item.style.background = "none";
  });
  item.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
    hideAssignmentMenu();
  });
  return item;
}
var _showAssignmentMenuOverride = null, _contextMenu = null, _lastContextMenuTarget = null;
var init_tab_context_menu = __esm(() => {
  init_assignment();
  init_dispatch();
  init_state();
  init_log();
  init_drawer_sync();
  init_host_settings();
});

// src/tabs/buttons.ts
function hideMainTabButton(tabId) {
  if (_hideMainTabButtonOverride) {
    _hideMainTabButtonOverride(tabId);
    return;
  }
  const btn = findMainTabButton(tabId);
  if (btn)
    btn.style.display = "none";
}
function showMainTabButton(tabId) {
  if (_showMainTabButtonOverride) {
    _showMainTabButtonOverride(tabId);
    return;
  }
  const btn = findMainTabButton(tabId);
  if (btn)
    btn.style.display = "";
}
function showAllMainTabButtons() {
  const sidebar = getMainSidebar();
  if (!sidebar)
    return;
  const buttons = Array.from(sidebar.querySelectorAll("button[data-tab-id]"));
  for (const btn of buttons) {
    if (btn.style.display === "none")
      btn.style.display = "";
  }
}
function findMainTabButton(tabId) {
  const sidebar = getMainSidebar();
  if (!sidebar) {
    dwarn("findMainTabButton: no sidebar found");
    return null;
  }
  const byId = sidebar.querySelector(`button[data-tab-id="${cssEscape2(tabId)}"]`);
  if (byId)
    return byId;
  const byTitle = sidebar.querySelector(`button[title="${cssEscape2(tabId)}"]`);
  if (byTitle) {
    if (!byTitle.getAttribute("data-tab-id")) {
      byTitle.setAttribute("data-tab-id", tabId);
    }
    return byTitle;
  }
  const tabs = getDrawerTabs();
  const tab = tabs.find((t) => t.id === tabId);
  if (!tab) {
    dwarn(`findMainTabButton: no tab in store for id="${tabId}", known tabs=`, tabs.map((t) => ({ id: t.id, title: t.title })));
    return null;
  }
  const buttons = sidebar.querySelectorAll("button[title]");
  for (const btn of buttons) {
    if (btn.getAttribute("title") === tab.title) {
      btn.setAttribute("data-tab-id", tab.id);
      return btn;
    }
  }
  dwarn(`findMainTabButton: no button for id="${tabId}" (title="${tab.title}") found among ${buttons.length} buttons`);
  return null;
}
function cssEscape2(value) {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/(["\\])/g, "\\$1");
}
function isSettingsButton(btn) {
  const cls = (btn.className || "").toString();
  if (cls.includes("tabBtnSettings"))
    return true;
  const aria = (btn.getAttribute("aria-label") || "").toLowerCase();
  const title = (btn.getAttribute("title") || "").toLowerCase();
  if (aria.includes("settings") || aria.includes("preferences"))
    return true;
  if (title.includes("settings") || title.includes("preferences"))
    return true;
  return false;
}
function buttonTabId(btn) {
  const existing = btn.getAttribute("data-tab-id");
  if (existing)
    return existing;
  const title = btn.getAttribute("title") || btn.getAttribute("aria-label") || "";
  if (!title)
    return null;
  const tabs = getDrawerTabs();
  if (tabs && tabs.length > 0) {
    const tab = tabs.find((t) => t.title === title);
    if (tab) {
      if (!_buttonTabIdLogged.has(title)) {
        _buttonTabIdLogged.add(title);
        dlog("[buttonTabId] title fallback → store id", {
          title,
          id: tab.id,
          kind: tab.extensionId ? "extension" : "builtin"
        });
      }
      return tab.id;
    }
  }
  if (!_buttonTabIdLogged.has(title)) {
    _buttonTabIdLogged.add(title);
    dlog("[buttonTabId] title fallback → title-as-id (no store match)", {
      title,
      storeTabs: (tabs || []).map((t) => t.title)
    });
  }
  return title;
}
function findSafeFallbackButton(sidebar) {
  const allButtons = Array.from(sidebar.querySelectorAll('button[class*="tabBtn"]'));
  return allButtons.find((b) => b.style.display !== "none" && b.className.includes("tabBtn") && !b.className.includes("tabBtnExtension") && !isSettingsButton(b)) ?? null;
}
function deriveShortName(title, shortName) {
  if (shortName)
    return shortName;
  return title.length > 8 ? title.slice(0, 7) + "…" : title;
}
function readMainButtonShortName(mainBtn) {
  if (!mainBtn)
    return;
  const label = mainBtn.querySelector('span[class*="tabLabel"]');
  if (label && label.textContent)
    return label.textContent.trim();
  return;
}
function isOwnedSecondaryTabButton(el) {
  const h = el;
  if (h.classList?.contains?.("sidebar-ux-main-tab-mirror-btn"))
    return false;
  if (typeof h.closest === "function" && h.closest(".sidebar-ux-main-tab-list-mirror")) {
    return false;
  }
  return true;
}
function addSecondaryTabButton(tab) {
  const tabList = getSecondaryTabList();
  if (!tabList)
    return;
  const _bareId = tab.id.includes(":") ? tab.id.replace(/:\d+$/, "").split(":").pop() ?? tab.id : tab.id;
  const idSels = [`[data-tab-id="${CSS.escape(tab.id)}"]`];
  if (_bareId !== tab.id) {
    idSels.push(`[data-tab-id="${CSS.escape(_bareId)}"]`);
  }
  const seen = new Set;
  let hasRealSecondary = false;
  let insertBefore = null;
  for (const sel of idSels) {
    for (const el of Array.from(tabList.querySelectorAll(sel))) {
      if (seen.has(el))
        continue;
      seen.add(el);
      if (isOwnedSecondaryTabButton(el)) {
        hasRealSecondary = true;
      } else {
        if (insertBefore == null)
          insertBefore = el.nextSibling;
        el.remove();
      }
    }
  }
  if (hasRealSecondary)
    return;
  const showLabels = isShowTabLabels();
  dlog(`addSecondaryTabButton: id=${tab.id} title="${tab.title}" iconSvg=${!!tab.iconSvg} iconUrl=${!!tab.iconUrl} shortName="${tab.shortName}" showLabels=${showLabels}`);
  const btn = document.createElement("button");
  btn.setAttribute("data-tab-id", tab.id);
  btn.setAttribute("title", tab.title);
  if (showLabels)
    btn.classList.add("sidebar-ux-tab-labeled");
  const facadeKey = tab.facadeKey ?? getHost()?.findKey(tab.id) ?? null;
  if (facadeKey)
    btn.setAttribute("data-canvas-facade-key", facadeKey);
  btn.style.cssText = `
    width: 100%;
    height: ${showLabels ? "56px" : "48px"};
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    border: none;
    cursor: pointer;
    transition: all 0.2s ease;
  `;
  if (facadeKey && isGhostPresentationPending(facadeKey)) {
    btn.setAttribute("data-canvas-ghost-pending", "true");
  }
  const iconWrap = document.createElement("span");
  if (tab.iconSvg) {
    iconWrap.innerHTML = tab.iconSvg;
  } else if (tab.iconUrl) {
    const img = document.createElement("img");
    img.src = tab.iconUrl;
    img.alt = "";
    img.width = 20;
    img.height = 20;
    img.style.borderRadius = "2px";
    iconWrap.appendChild(img);
  } else {
    iconWrap.innerHTML = PUZZLE_ICON_SVG;
    iconWrap.querySelector("svg")?.classList.add("canvas-puzzle");
  }
  btn.appendChild(iconWrap);
  const labelSpan = document.createElement("span");
  labelSpan.className = "sidebar-ux-tab-label";
  labelSpan.textContent = deriveShortName(tab.title, tab.shortName);
  labelSpan.style.cssText = showLabels ? `opacity:1;height:auto;margin-top:1px;transition:opacity 0.2s ease, height 0.2s ease, margin 0.2s ease` : `display:none;visibility:hidden;opacity:0;height:0;min-height:0;margin-top:0;transition:opacity 0.2s ease, height 0.2s ease, margin 0.2s ease`;
  btn.appendChild(labelSpan);
  btn.addEventListener("click", () => {
    if (isOsModeEnabled()) {
      Promise.resolve().then(() => (init_actions(), {})).then((m) => toggleWindowByLiveId(tab.id, "secondary"));
      return;
    }
    if (isSecondarySidebarOpen()) {
      if (getActiveSecondaryTabId() === tab.id) {
        if (!_isMobileViewport() || isTaskbarModeEnabled())
          closeSecondarySidebar();
      } else {
        showSecondaryTab(tab.id);
      }
    } else {
      openSecondarySidebar();
      showSecondaryTab(tab.id);
    }
  });
  btn.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    showAssignmentMenu(e.clientX, e.clientY, tab.id, tab.title, btn);
  });
  const effectiveHidden = mergeHiddenTabIdLists(getHostDrawerSettings()?.hiddenTabIds, getCanvasHiddenTabIds());
  if (effectiveHidden.length > 0) {
    const liveOnStrip = [];
    for (const el of Array.from(tabList.querySelectorAll("button[data-tab-id]"))) {
      const tid = el.getAttribute("data-tab-id");
      if (tid)
        liveOnStrip.push(tid);
    }
    liveOnStrip.push(tab.id);
    if (isTabIdHidden(tab.id, effectiveHidden, liveOnStrip)) {
      btn.style.display = "none";
    }
  }
  if (insertBefore && insertBefore.parentNode === tabList) {
    tabList.insertBefore(btn, insertBefore);
  } else {
    appendSecondaryTabNode(tabList, btn);
  }
  Promise.resolve().then(() => (init_tab_position(), {})).then((m) => reconcileTabListPin());
}
function removeSecondaryTabButton(tabId) {
  const btn = getSecondaryTabList()?.querySelector(`[data-tab-id="${CSS.escape(tabId)}"]`) ?? getSecondaryWrapper()?.querySelector(`[data-tab-id="${CSS.escape(tabId)}"]`);
  btn?.remove();
  Promise.resolve().then(() => (init_tab_position(), {})).then((m) => reconcileTabListPin());
}
function findNeighborSecondaryButtonFor(tabId) {
  const tabList = getSecondaryTabList();
  if (!tabList)
    return null;
  const buttons = Array.from(tabList.querySelectorAll("button[data-tab-id]"));
  const idx = buttons.findIndex((b) => b.getAttribute("data-tab-id") === tabId);
  if (idx === -1)
    return null;
  for (let i = idx - 1;i >= 0; i--) {
    if (isSettingsButton(buttons[i]))
      continue;
    if (buttons[i].style?.display === "none")
      continue;
    return buttons[i];
  }
  for (let i = idx + 1;i < buttons.length; i++) {
    if (isSettingsButton(buttons[i]))
      continue;
    if (buttons[i].style?.display === "none")
      continue;
    return buttons[i];
  }
  return null;
}
function secondaryTabButtonsReady(ids) {
  const tabList = getSecondaryTabList();
  if (!tabList)
    return false;
  for (const id of ids) {
    if (!tabList.querySelector(`[data-tab-id="${CSS.escape(id)}"]`)) {
      return false;
    }
  }
  return true;
}
function reorderSecondaryTabButtons(ids) {
  const tabList = getSecondaryTabList();
  if (!tabList)
    return;
  const desired = ids.filter((id) => tabList.querySelector(`[data-tab-id="${CSS.escape(id)}"]`));
  const current = Array.from(tabList.querySelectorAll("[data-tab-id]")).map((btn) => btn.getAttribute("data-tab-id"));
  if (desired.length === current.length && desired.every((id, i) => id === current[i]))
    return;
  for (const id of desired) {
    const btn = tabList.querySelector(`[data-tab-id="${CSS.escape(id)}"]`);
    if (btn) {
      appendSecondaryTabNode(tabList, btn);
    }
  }
}
function reorderHostMainTabButtons(ids) {
  const sidebar = getMainSidebar();
  if (!sidebar)
    return;
  const tabList = sidebar.querySelector('[class*="tabListWrap"] > [class*="tabList"]') || sidebar.querySelector('[class*="tabList"]');
  if (!tabList)
    return;
  for (const id of ids) {
    const btn = Array.from(tabList.querySelectorAll(":scope > button")).find((b) => buttonTabId(b) === id);
    if (btn && btn.parentElement === tabList) {
      tabList.appendChild(btn);
    }
  }
}
function applyHiddenTabIdsToSecondary(hiddenIds) {
  const tabList = getSecondaryTabList();
  if (!tabList)
    return;
  const buttons = Array.from(tabList.querySelectorAll("button[data-tab-id]"));
  const liveIds = buttons.map((b) => b.getAttribute("data-tab-id") || "").filter(Boolean);
  for (const btn of buttons) {
    const tid = btn.getAttribute("data-tab-id") || "";
    if (isTabIdHidden(tid, hiddenIds, liveIds)) {
      btn.style.display = "none";
    } else {
      btn.style.display = "";
    }
  }
}
function applyHiddenTabIdsToMirror(hiddenIds) {
  const armedGeneration = currentLifecycleGeneration();
  Promise.resolve().then(() => (init_main_mirror_drawer(), {})).then((m) => {
    if (!isLifecycleCurrent(armedGeneration))
      return;
    const list = getMainMirrorTabList();
    if (!list)
      return;
    const buttons = Array.from(list.querySelectorAll("button[data-tab-id]"));
    const liveIds = buttons.map((b) => b.getAttribute("data-tab-id") || "").filter(Boolean);
    for (const btn of buttons) {
      const tid = btn.getAttribute("data-tab-id") || "";
      if (btn.hasAttribute("data-mirror-key"))
        continue;
      if (isTabIdHidden(tid, hiddenIds, liveIds)) {
        btn.style.display = "none";
      } else {
        btn.style.display = "";
      }
    }
  });
}
function applyHiddenTabIdsToHostMain(hiddenIds) {
  const armedGeneration = currentLifecycleGeneration();
  Promise.resolve().then(() => (init_main_mirror_drawer(), {})).then((m) => {
    if (!isLifecycleCurrent(armedGeneration))
      return;
    if (getMainMirrorTabList())
      return;
    const sidebar = getMainSidebar();
    if (!sidebar)
      return;
    const tabList = sidebar.querySelector('[class*="tabListWrap"] > [class*="tabList"]') || sidebar.querySelector('[class*="tabList"]');
    if (!tabList)
      return;
    const buttons = Array.from(tabList.querySelectorAll("button[data-tab-id]"));
    const liveIds = buttons.map((b) => b.getAttribute("data-tab-id") || "").filter(Boolean);
    for (const btn of buttons) {
      const tid = btn.getAttribute("data-tab-id") || "";
      let assignedSide = null;
      try {
        assignedSide = getTabSidebar(tid);
      } catch {
        assignedSide = null;
      }
      if (assignedSide === "secondary")
        continue;
      if (isTabIdHidden(tid, hiddenIds, liveIds)) {
        btn.style.display = "none";
      } else {
        btn.style.display = "";
      }
    }
  });
}
function _isMobileViewport() {
  if (typeof window === "undefined" || !window.matchMedia)
    return false;
  return window.matchMedia("(max-width: 600px)").matches;
}
function updateDrawerTabVisibility() {
  const drawerTab = getSecondaryWrapper()?.querySelector(".sidebar-ux-drawer-tab");
  if (!drawerTab)
    return;
  const hasSecondaryTabs = [...getTabAssignments()].some(([, s]) => s === "secondary");
  if (isHorizontalStrip()) {
    drawerTab.style.display = "none";
    return;
  }
  if (_isMobileViewport()) {
    drawerTab.style.display = hasSecondaryTabs ? "flex" : "none";
    return;
  }
  if (isHideDrawerOpenCloseButtonsEnabled()) {
    drawerTab.style.display = "none";
    return;
  }
  drawerTab.style.display = hasSecondaryTabs ? "flex" : "none";
}
function clearSecondaryTabButtonActive() {
  const tabList = getSecondaryTabList();
  if (!tabList)
    return;
  for (const btn of tabList.querySelectorAll("button.sidebar-ux-tab-active")) {
    btn.classList.remove("sidebar-ux-tab-active");
  }
}
function showSecondaryTab(tabId, opts) {
  setActiveSecondaryTabId(tabId, opts);
  const secondaryContent = getSecondaryWrapper()?.querySelector(".sidebar-ux-panel-content");
  const movedRoots = secondaryContent ? Array.from(secondaryContent.querySelectorAll("[data-canvas-moved]")) : [];
  let activeTitle = findMainTabButton(tabId)?.getAttribute("title") || "";
  for (const root of movedRoots) {
    const tid = root.getAttribute("data-canvas-moved") || "";
    if (tid === tabId) {
      root.setAttribute("data-canvas-active", "");
      const mainBtn = findMainTabButton(tid);
      if (mainBtn)
        activeTitle = mainBtn.getAttribute("title") || "";
    } else {
      root.removeAttribute("data-canvas-active");
    }
  }
  if (activeTitle) {
    const title = getSecondaryWrapper()?.querySelector(".sidebar-ux-panel-title");
    if (title)
      title.textContent = activeTitle;
  }
  const allBtns = getSecondaryTabList()?.querySelectorAll("button[data-tab-id]");
  if (allBtns) {
    for (const btn of allBtns) {
      const isActive = btn.getAttribute("data-tab-id") === tabId;
      btn.classList.toggle("sidebar-ux-tab-active", isActive);
      btn.style.color = "";
      btn.style.background = "";
      btn.style.boxShadow = "";
      btn.style.borderRadius = "";
      const label = btn.querySelector(".sidebar-ux-tab-label");
      if (label)
        label.style.color = "";
    }
  }
}
var _hideMainTabButtonOverride = null, _showMainTabButtonOverride = null, _buttonTabIdLogged;
var init_buttons = __esm(() => {
  init_host_settings();
  init_store();
  init_log();
  init_drawer_sync();
  init_secondary();
  init_state();
  init_assignment();
  init_dispatch();
  init_tab_context_menu();
  init_canvas_hidden();
  init_ghost_presentation();
  _buttonTabIdLogged = new Set;
});

// src/sidebar/drawer-sync.ts
class ObserverCoordinator {
  pending = new Map;
  frame = null;
  _stopped = false;
  signal(kind, payload) {
    if (this._stopped)
      return;
    this.pending.set(kind, payload ?? null);
    if (this.frame === null) {
      this.frame = requestAnimationFrame(() => {
        this.frame = null;
        if (this._stopped)
          return;
        const entries = [...this.pending];
        this.pending.clear();
        this.flush(entries);
      });
    }
  }
  stop() {
    this._stopped = true;
    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
    }
    this.pending.clear();
  }
  flush(entries) {
    const hasSideChange = entries.some(([kind]) => kind === "side");
    const hasLightSignals = entries.some(([kind]) => kind !== "side");
    if (hasSideChange) {
      checkSideChanged();
    }
    if (hasLightSignals) {
      _runSyncDrawerTabSettings();
    }
  }
}
function getHostSide() {
  const host = getHostDrawerSettings();
  if (host && (host.side === "left" || host.side === "right"))
    return host.side;
  try {
    const snap = getStoreSnapshot();
    const s = snap?.drawerSettings?.side;
    if (s === "left" || s === "right")
      return s;
  } catch {}
  return null;
}
async function syncHostSideToModel(modelSide) {
  const hostSide = getHostSide();
  if (hostSide === modelSide)
    return true;
  const ok = patchHostDrawerSettings({ side: modelSide });
  if (ok) {
    _lastSeenHostSide = modelSide;
    dlog("[drawer-sync] syncHostSideToModel: host side written to match model", { modelSide, prevHostSide: hostSide });
    return true;
  }
  if (isHostedBrowserContext()) {
    const m = await Promise.resolve().then(() => (init_host_settings(), {}));
    const apiOk = await writeHostDrawerSettingsViaApi({ side: modelSide });
    if (apiOk) {
      _lastSeenHostSide = modelSide;
      dlog("[drawer-sync] syncHostSideToModel: host side written via API", { modelSide });
    }
    return apiOk;
  }
  return false;
}
function isHostedBrowserContext() {
  try {
    return typeof window !== "undefined" && typeof window.location !== "undefined" && /^https?:/.test(window.location.protocol);
  } catch {
    return false;
  }
}
function convergeModelToHostSide(hostSide) {
  Promise.resolve().then(() => (init_dispatch(), {})).then((m) => {
    const modelSide = getModel()?.side;
    if (!modelSide || modelSide === hostSide)
      return;
    if (Date.now() - _lastCanvasSwapMs < 800) {
      dlog("[drawer-sync] host side change ignored — recent Canvas swap", { hostSide, modelSide });
      return;
    }
    dlog("[drawer-sync] host side change detected — unifying via Canvas", { hostSide, modelSide });
    return dispatch({ t: "swapSides" }).catch((err) => {
      dwarn("[drawer-sync] host side unify dispatch failed:", err);
    });
  });
}
function startHostSideWatcher() {
  if (_hostWatcherStarted)
    return;
  _hostWatcherStarted = true;
  const initialHost = getHostSide();
  const modelSide = getMainDrawerSide();
  _lastSeenHostSide = initialHost;
  if (initialHost && initialHost !== modelSide) {
    dlog("[drawer-sync] host side differs from model on boot — syncing host to model", { hostSide: initialHost, modelSide });
    syncHostSideToModel(modelSide);
  }
  _hostSideWatcher = setInterval(() => {
    const hostSide = getHostSide();
    if (!hostSide)
      return;
    if (hostSide === _lastSeenHostSide)
      return;
    _lastSeenHostSide = hostSide;
    convergeModelToHostSide(hostSide);
  }, 500);
  _hostSideWatcher.unref?.();
  registerCleanup(() => stopHostSideWatcher());
}
function stopHostSideWatcher() {
  if (_hostSideWatcher) {
    clearInterval(_hostSideWatcher);
    _hostSideWatcher = null;
  }
  _hostWatcherStarted = false;
}
async function recordCanvasSwapAndSyncHost(desired) {
  _lastCanvasSwapMs = Date.now();
  _lastSeenHostSide = desired;
  const ok = patchHostDrawerSettings({ side: desired });
  if (ok)
    return true;
  try {
    const m = await Promise.resolve().then(() => (init_host_settings(), {}));
    const apiOk = await writeHostDrawerSettingsViaApi({ side: desired });
    if (apiOk) {
      _lastSeenHostSide = desired;
      dlog("[drawer-sync] recordCanvasSwapAndSyncHost: host side written via API", { desired });
    }
    return apiOk;
  } catch {
    return false;
  }
}
function isShowTabLabels() {
  const host = getHostDrawerSettings();
  if (host && typeof host.showTabLabels === "boolean") {
    return host.showTabLabels;
  }
  const store = getStoreSnapshot();
  if (store) {
    const snapshot = asDrawerStore(store);
    if (snapshot.drawerSettings && typeof snapshot.drawerSettings.showTabLabels === "boolean") {
      return snapshot.drawerSettings.showTabLabels;
    }
  }
  const sidebar = getMainSidebar();
  if (sidebar) {
    return !!sidebar.querySelector('button[class*="tabBtnLabeled"]');
  }
  return true;
}
function syncDrawerTabSettings() {
  if (_syncPending)
    return;
  _syncPending = true;
  requestAnimationFrame(() => {
    _syncPending = false;
    _runSyncDrawerTabSettings();
  });
}
function _runSyncDrawerTabSettings() {
  const drawerTab = getSecondaryWrapper()?.querySelector(".sidebar-ux-drawer-tab");
  const mainMirrorWrapperEarly = getMainMirrorWrapper();
  if (!drawerTab && !mainMirrorWrapperEarly)
    return;
  let mainDrawerTab = null;
  const mainWrapper = getMainWrapper();
  if (mainWrapper) {
    mainDrawerTab = mainWrapper.querySelector('button[class*="_drawerTab_"]:not(.sidebar-ux-drawer-tab)');
  }
  if (!mainDrawerTab) {
    mainDrawerTab = document.querySelector('button[class*="_drawerTab_"]:not(.sidebar-ux-drawer-tab)');
  }
  if (!mainDrawerTab) {
    _drawerTabRetryCount++;
    if (!_drawerTabRetryLogged) {
      _drawerTabRetryLogged = true;
      dlog("[drawer-sync] main drawer tab not found — bounded retry engaged", {
        retryMax: DRAWER_TAB_RETRY_MAX
      });
    }
    if (_drawerTabRetryCount < DRAWER_TAB_RETRY_MAX) {
      requestAnimationFrame(() => _runSyncDrawerTabSettings());
    }
    return;
  }
  _drawerTabRetryCount = 0;
  if (!_mainDrawerTabResizeObserver) {
    const coordinator = ensureObserverCoordinator();
    _mainDrawerTabResizeObserver = new ResizeObserver(() => {
      coordinator.signal("resize");
    });
    _mainDrawerTabResizeObserver.observe(mainDrawerTab);
    registerCleanup(stopDrawerTabResizeWatcher);
  }
  if (!_mainDrawerTabClassObserver) {
    const coordinator = ensureObserverCoordinator();
    _mainDrawerTabClassObserver = new MutationObserver(() => {
      coordinator.signal("class");
    });
    _mainDrawerTabClassObserver.observe(mainDrawerTab, { attributes: true, attributeFilter: ["class"] });
    registerCleanup(stopDrawerTabClassObserver);
  }
  if (!_mainDrawerTabStyleObserver) {
    const coordinator = ensureObserverCoordinator();
    _mainDrawerTabStyleObserver = new MutationObserver(() => {
      coordinator.signal("style");
    });
    _mainDrawerTabStyleObserver.observe(mainDrawerTab, { attributes: true, attributeFilter: ["style"] });
    registerCleanup(stopDrawerTabStyleObserver);
  }
  const mainStyle = getComputedStyle(mainDrawerTab);
  const compact = String(mainDrawerTab.className).includes("drawerTabCompact");
  const hostWidth = parseFloat(mainStyle.getPropertyValue("--drawer-tab-w"));
  const width = Number.isFinite(hostWidth) && hostWidth >= 16 && hostWidth <= 64 ? hostWidth : compact ? 32 : 48;
  const values = [
    `${width}px`,
    "auto",
    mainStyle.paddingTop,
    mainStyle.paddingRight,
    mainStyle.paddingBottom,
    mainStyle.paddingLeft,
    mainStyle.gap,
    `${mainStyle.borderTopWidth} solid var(--lumiverse-border-hover)`,
    compact ? "14px" : "16px"
  ];
  const names = ["w", "h", "pt", "pr", "pb", "pl", "gap", "border", "icon-size"];
  const newVars = values.join("|");
  const stamp = (wrapper) => {
    if (!wrapper)
      return;
    if (newVars === _lastWrittenDrawerTabVars && wrapper.style.getPropertyValue("--sidebar-ux-drawer-tab-w") === values[0] && wrapper.style.getPropertyValue("--sidebar-ux-drawer-tab-h") === "auto")
      return;
    names.forEach((name, i) => wrapper.style.setProperty(`--sidebar-ux-drawer-tab-${name}`, values[i]));
  };
  const mainMirrorWrapper = getMainMirrorWrapper();
  stamp(getSecondaryWrapper());
  stamp(mainMirrorWrapper);
  _lastWrittenDrawerTabVars = newVars;
  const mainParent = mainDrawerTab.parentElement;
  const verticalPos = mainParent ? parseFloat(getComputedStyle(mainDrawerTab).marginTop) / window.innerHeight * 100 : 0;
  const mainMarginStyle = mainDrawerTab.style.marginTop;
  const posVh = mainMarginStyle ? parseFloat(mainMarginStyle) : 0;
  const horizontalLocation = isHorizontalStrip();
  if (horizontalLocation) {
    if (drawerTab?.style.marginTop)
      drawerTab.style.marginTop = "";
    const mainMirrorTabH = mainMirrorWrapper?.querySelector(".sidebar-ux-drawer-tab");
    if (mainMirrorTabH?.style.marginTop)
      mainMirrorTabH.style.marginTop = "";
    _lastKnownVerticalPos = null;
  } else if (_lastKnownVerticalPos !== posVh) {
    const settings = getSettings();
    const effectiveMainVh = settings.mainDrawerTabOverrideVh !== undefined ? settings.mainDrawerTabOverrideVh : posVh;
    if (settings.mirrorCompactPosition) {
      if (drawerTab)
        drawerTab.style.marginTop = `${effectiveMainVh}vh`;
      const mainMirrorTab = mainMirrorWrapper?.querySelector(".sidebar-ux-drawer-tab");
      if (mainMirrorTab)
        mainMirrorTab.style.marginTop = `${effectiveMainVh}vh`;
    } else if (settings.secondaryDrawerTabOverrideVh === undefined) {
      if (drawerTab)
        drawerTab.style.marginTop = "";
    }
    _lastKnownVerticalPos = posVh;
  }
  if (drawerTab) {
    drawerTab.classList.toggle("sidebar-ux-drawer-tab--active", isSecondarySidebarOpen());
  }
  const mainMirrorTab = mainMirrorWrapper?.querySelector(".sidebar-ux-drawer-tab");
  if (mainMirrorTab && isMainMirrorActive()) {
    mainMirrorTab.classList.toggle("sidebar-ux-drawer-tab--active", isCanvasMainOpen());
  }
  syncSecondaryTabLabels();
}
function syncSecondaryTabLabels(forceShow) {
  const showLabels = typeof forceShow === "boolean" ? forceShow : isShowTabLabels();
  const cacheKey = showLabels ? "show" : "hide";
  const forced = typeof forceShow === "boolean";
  if (!forced && cacheKey === _lastWrittenLabelsKey)
    return;
  _lastWrittenLabelsKey = cacheKey;
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function")
    return;
  const labels = document.querySelectorAll(".sidebar-ux-tab-label");
  for (let i = 0;i < labels.length; i++) {
    const label = labels[i];
    if (showLabels) {
      label.style.display = "";
      label.style.visibility = "visible";
      label.style.opacity = "1";
      label.style.height = "auto";
      label.style.minHeight = "";
      label.style.marginTop = "1px";
    } else {
      label.style.display = "none";
      label.style.visibility = "hidden";
      label.style.opacity = "0";
      label.style.height = "0";
      label.style.minHeight = "0";
      label.style.marginTop = "0";
    }
    const btn = label.closest("button[data-tab-id], button.sidebar-ux-main-tab-mirror-btn");
    if (btn) {
      btn.classList.toggle("sidebar-ux-tab-labeled", showLabels);
      btn.style.height = showLabels ? "56px" : "48px";
    }
  }
  Promise.resolve().then(() => (init_main_tab_pin(), {})).then((m) => {
    try {
      reconcileMainTabListPin();
    } catch {}
  });
}
function checkSideChanged() {
  const currentSide = getMainDrawerSide();
  _lastWrittenDrawerTabVars = null;
  _lastWrittenLabelsKey = null;
  _lastKnownVerticalPos = null;
  stopDrawerTabResizeWatcher();
  stopDrawerTabClassObserver();
  stopDrawerTabStyleObserver();
  if (_lastKnownSide !== null && _lastKnownSide !== currentSide) {
    dlog("[drawer-sync] side changed detected (geometry-only)", {
      from: _lastKnownSide,
      to: currentSide,
      secondDrawerEnabled: getSettings().secondSidebarEnabled
    });
    applyCanvasSideChange(currentSide, { syncHost: false });
    convergeModelToHostSide(currentSide);
    refreshSettingsPanelForSideChange();
  } else {
    _lastKnownSide = currentSide;
    syncDrawerTabSettings();
  }
  Promise.resolve().then(() => (init_handles(), {})).then((m) => {
    try {
      refreshResizeHandles();
    } catch {}
  });
}
function resetSideRemountStateAfterDisable() {
  setMainDrawerSideOverride(null);
  _lastKnownSide = getMainDrawerSide();
  Promise.resolve().then(() => (init_chrome_locations(), {})).then((m) => reconcileChromeLocations()).catch(() => {});
  refreshSettingsPanelForSideChange();
}
function refreshSettingsPanelForSideChange() {
  Promise.resolve().then(() => (init_state(), {})).then((m) => refreshSettingsPanel()).catch(() => {});
}
function clearSideOverrideWithPanelRefresh() {
  if (getMainDrawerSideOverride() === null)
    return;
  setMainDrawerSideOverride(null);
  refreshSettingsPanelForSideChange();
}
function refreshSideGeometry() {
  Promise.resolve().then(() => (init_handles(), {})).then((m) => {
    try {
      refreshResizeHandles();
    } catch {}
  });
  Promise.resolve().then(() => (init_reflow(), {})).then((m) => {
    try {
      updateChatReflow();
    } catch {}
  });
  Promise.resolve().then(() => (init_strip_gutter(), {})).then((m) => {
    try {
      updateStripGutters();
    } catch {}
  });
  Promise.resolve().then(() => (init_main_tab_pin(), {})).then((m) => {
    try {
      reconcileMainTabListPin();
    } catch {}
  });
  try {
    reconcileTabListPin();
  } catch {}
  try {
    applyTabListPosition(getSettings().moveControlsToOuterEdge);
  } catch {}
  try {
    applyTabListPosition(getSettings().moveControlsToOuterEdge, {
      mainDrawer: getMainMirrorDrawer(),
      mainTabList: getMainMirrorTabList(),
      mainPanel: getMainMirrorPanel()
    });
  } catch {}
  syncDrawerTabSettings();
  updateDrawerTabVisibility();
  Promise.resolve().then(() => (init_drawer_location(), {})).then((m) => reconcileDrawerLocation()).catch(() => {});
  Promise.resolve().then(() => (init_chrome_locations(), {})).then((m) => reconcileChromeLocations()).catch(() => {});
}
async function applyCanvasSideChange(desired, opts) {
  const gen = ++_sideApplyGen;
  const syncHost = opts?.syncHost !== false;
  const run = async () => {
    if (gen !== _sideApplyGen)
      return { writeOk: true };
    dlog("[drawer-sync] apply canvas side change (geometry-only)", {
      desired,
      syncHost
    });
    const priorSide = readMainWrapperSideFromDom() ?? (desired === "left" ? "right" : "left");
    setMainDrawerSideOverride(desired);
    let writeOk = true;
    if (syncHost) {
      writeOk = await recordCanvasSwapAndSyncHost(desired);
    }
    restyleMainShellSide(desired);
    restyleSecondaryShellSide(desired === "left" ? "right" : "left");
    refreshSideGeometry();
    if (!writeOk) {
      const realSide = readMainWrapperSideFromDom() ?? getHostSide() ?? priorSide;
      clearSideOverrideWithPanelRefresh();
      restyleMainShellSide(realSide);
      restyleSecondaryShellSide(realSide === "left" ? "right" : "left");
      _lastKnownSide = realSide;
      refreshSideGeometry();
      return { writeOk: false };
    }
    _lastKnownSide = desired;
    refreshSettingsPanelForSideChange();
    waitForSideSettle(desired, gen).then(() => {
      if (gen !== _sideApplyGen)
        return;
      _lastKnownSide = desired;
      rebindSideChangeWatcherIfNeeded();
    });
    return { writeOk: true };
  };
  const next = _applySideChain.then(run, run);
  _applySideChain = next.then(() => {}, () => {});
  return next;
}
function readMainWrapperSideFromDom() {
  const wrapper = getMainWrapper();
  if (!wrapper)
    return null;
  const cls = wrapper.classList.toString();
  if (cls.includes("wrapperLeft"))
    return "left";
  if (cls.includes("wrapperRight"))
    return "right";
  if (/\bwrapper\w*/.test(cls) && !cls.includes("wrapperLeft"))
    return "right";
  return null;
}
function reconcileSideOverrideFromDom() {
  const override = getMainDrawerSideOverride();
  if (override === null)
    return;
  const domSide = readMainWrapperSideFromDom();
  if (domSide === null)
    return;
  if (domSide === override) {
    clearSideOverrideWithPanelRefresh();
    return;
  }
  const hostSide = getHostDrawerSettings()?.side;
  if ((hostSide === "left" || hostSide === "right") && hostSide !== override && hostSide === domSide) {
    clearSideOverrideWithPanelRefresh();
  }
}
function waitForSideSettle(desired, gen) {
  return new Promise((resolve) => {
    if (gen !== _sideApplyGen) {
      resolve();
      return;
    }
    let observed = getMainWrapper();
    if (!observed) {
      resolve();
      return;
    }
    if (readMainWrapperSideFromDom() === desired) {
      if (gen === _sideApplyGen && getMainDrawerSideOverride() === desired) {
        clearSideOverrideWithPanelRefresh();
      }
      resolve();
      return;
    }
    let settled = false;
    let timer = null;
    let observer;
    const finish = () => {
      if (settled)
        return;
      settled = true;
      if (timer != null)
        clearTimeout(timer);
      try {
        observer.disconnect();
      } catch {}
      resolve();
    };
    observer = new MutationObserver(() => {
      if (settled)
        return;
      if (gen !== _sideApplyGen) {
        finish();
        return;
      }
      if (!observed || !observed.isConnected) {
        observer.disconnect();
        const next = getMainWrapper();
        if (!next)
          return;
        observed = next;
        observer.observe(observed, { attributes: true, attributeFilter: ["class"] });
      }
      if (readMainWrapperSideFromDom() === desired) {
        if (gen === _sideApplyGen && getMainDrawerSideOverride() === desired) {
          clearSideOverrideWithPanelRefresh();
        }
        finish();
      }
    });
    observer.observe(observed, { attributes: true, attributeFilter: ["class"] });
    timer = setTimeout(() => {
      if (settled)
        return;
      if (gen === _sideApplyGen) {
        _lastKnownSide = desired;
        dwarn(`[drawer-sync] applyCanvasSideChange: host DOM side did not settle to "${desired}" within ${_sideSettleHardMs}ms; keeping override until DOM matches or host writes a different side`);
      }
      finish();
    }, _sideSettleHardMs);
  });
}
function rebindSideChangeWatcherIfNeeded() {
  const wrapper = getMainWrapper();
  if (!wrapper)
    return;
  if (_sideObserver !== null && _observedMainWrapper === wrapper)
    return;
  if (_sideObserver !== null) {
    try {
      _sideObserver.disconnect();
    } catch {}
    _sideObserver = null;
    _observedMainWrapper = null;
  }
  startSideChangeWatcher();
}
function startSideChangeWatcher() {
  if (_sideObserver !== null)
    return;
  if (_lastKnownSide === null) {
    _lastKnownSide = getMainDrawerSide();
  }
  const wrapper = getMainWrapper();
  if (!wrapper) {
    dwarn("startSideChangeWatcher: no main wrapper found; side changes will not be detected until the wrapper appears");
    return;
  }
  const coordinator = ensureObserverCoordinator();
  _sideObserver = new MutationObserver(() => {
    reconcileSideOverrideFromDom();
    coordinator.signal("side");
  });
  _sideObserver.observe(wrapper, { attributes: true, attributeFilter: ["class"] });
  _observedMainWrapper = wrapper;
  if (!_sideWatcherCleanupRegistered) {
    _sideWatcherCleanupRegistered = true;
    registerCleanup(() => stopSideChangeWatcher());
  }
  startHostSideWatcher();
}
function stopSideChangeWatcher() {
  if (_sideObserver === null)
    return;
  _sideObserver.disconnect();
  _sideObserver = null;
  _observedMainWrapper = null;
}
function stopDrawerTabResizeWatcher() {
  if (_mainDrawerTabResizeObserver) {
    _mainDrawerTabResizeObserver.disconnect();
    _mainDrawerTabResizeObserver = null;
  }
}
function stopDrawerTabClassObserver() {
  if (_mainDrawerTabClassObserver) {
    _mainDrawerTabClassObserver.disconnect();
    _mainDrawerTabClassObserver = null;
  }
}
function stopDrawerTabStyleObserver() {
  if (_mainDrawerTabStyleObserver) {
    _mainDrawerTabStyleObserver.disconnect();
    _mainDrawerTabStyleObserver = null;
  }
}
function ensureObserverCoordinator() {
  if (!_observerCoordinator) {
    _observerCoordinator = new ObserverCoordinator;
    registerCleanup(stopObserverCoordinator);
  }
  return _observerCoordinator;
}
function stopObserverCoordinator() {
  if (_observerCoordinator) {
    _observerCoordinator.stop();
    _observerCoordinator = null;
  }
}
var _lastKnownSide = null, _lastKnownVerticalPos = null, _mainDrawerTabResizeObserver = null, _mainDrawerTabClassObserver = null, _mainDrawerTabStyleObserver = null, _observerCoordinator = null, _applySideChain, _sideApplyGen = 0, _hostSideWatcher = null, _lastSeenHostSide = null, _lastCanvasSwapMs = 0, _hostWatcherStarted = false, _syncPending = false, _drawerTabRetryCount = 0, DRAWER_TAB_RETRY_MAX = 30, _drawerTabRetryLogged = false, _lastWrittenDrawerTabVars = null, _lastWrittenLabelsKey = null, _sideObserver = null, _observedMainWrapper = null, _sideWatcherCleanupRegistered = false, SIDE_SETTLE_HARD_MS = 2500, _sideSettleHardMs;
var init_drawer_sync = __esm(() => {
  init_host_settings();
  init_store();
  init_log();
  init_secondary();
  init_main_mirror_drawer();
  init_cleanup();
  init_state();
  init_tab_position();
  init_buttons();
  _applySideChain = Promise.resolve();
  _sideSettleHardMs = SIDE_SETTLE_HARD_MS;
});

// src/sidebar/panel-header-sync.ts
function syncPanelHeaderFromMain(getWrapper) {
  if (getWrapper)
    _getPrimaryWrapper = getWrapper;
  if (_syncPanelHeaderPending)
    return;
  _syncPanelHeaderPending = true;
  requestAnimationFrame(() => {
    _syncPanelHeaderPending = false;
    _runSyncPanelHeaderFromMain();
  });
}
function collectHeaderVarTargets(primary) {
  const out = [];
  const seen = new Set;
  const add = (el) => {
    if (!el || seen.has(el))
      return;
    seen.add(el);
    out.push(el);
  };
  add(primary);
  if (typeof document !== "undefined" && document.querySelectorAll) {
    document.querySelectorAll(".sidebar-ux-secondary-wrapper, .sidebar-ux-main-mirror-wrapper").forEach((n) => add(n));
  }
  return out;
}
function applyHeaderVars(target, vars) {
  target.style.setProperty("--sidebar-ux-panel-header-h", vars.height);
  target.style.setProperty("--sidebar-ux-panel-header-pt", vars.paddingTop);
  target.style.setProperty("--sidebar-ux-panel-header-pb", vars.paddingBottom);
  if (vars.fontSize) {
    target.style.setProperty("--sidebar-ux-panel-header-font-size", vars.fontSize);
  }
  target.style.setProperty("--sidebar-ux-panel-header-border-bottom", vars.borderBottom);
  target.style.setProperty("--sidebar-ux-panel-header-bg", vars.background);
}
function _runSyncPanelHeaderFromMain() {
  const primary = _getPrimaryWrapper ? _getPrimaryWrapper() : null;
  const targets = collectHeaderVarTargets(primary);
  if (targets.length === 0)
    return;
  const mainHeader = getMainPanelHeader();
  if (!mainHeader)
    return;
  if (!_mainPanelHeaderResizeObserver) {
    _mainPanelHeaderResizeObserver = new ResizeObserver(() => {
      syncPanelHeaderFromMain();
    });
    _mainPanelHeaderResizeObserver.observe(mainHeader);
    registerCleanup(stopPanelHeaderObservers);
  }
  if (!_mainPanelHeaderAttrObserver) {
    _mainPanelHeaderAttrObserver = new MutationObserver(() => {
      syncPanelHeaderFromMain();
    });
    _mainPanelHeaderAttrObserver.observe(mainHeader, {
      attributes: true,
      attributeFilter: ["class", "style"]
    });
    registerCleanup(stopPanelHeaderObservers);
  }
  const headerStyle = getComputedStyle(mainHeader);
  const titleEl = findHeaderTitleElement(mainHeader);
  const titleStyle = titleEl ? getComputedStyle(titleEl) : null;
  const height = `${mainHeader.offsetHeight}px`;
  const paddingTop = headerStyle.paddingTop;
  const paddingBottom = headerStyle.paddingBottom;
  const fontSize = titleStyle?.fontSize || "";
  const borderBottom = headerStyle.borderBottomWidth === "0px" ? "0px" : `${headerStyle.borderBottomWidth} ${headerStyle.borderBottomStyle} ${headerStyle.borderBottomColor}`;
  const background = headerStyle.backgroundColor;
  const vars = { height, paddingTop, paddingBottom, fontSize, borderBottom, background };
  const cacheKey = [height, paddingTop, paddingBottom, fontSize, borderBottom, background].join("|");
  const allStamped = cacheKey === _lastWrittenHeaderVars && targets.every((t) => !!t.style.getPropertyValue("--sidebar-ux-panel-header-h"));
  if (allStamped)
    return;
  _lastWrittenHeaderVars = cacheKey;
  for (const target of targets) {
    applyHeaderVars(target, vars);
  }
}
function findHeaderTitleElement(header) {
  for (const tag of ["H1", "H2", "H3"]) {
    const byTag = header.querySelector(tag);
    if (byTag)
      return byTag;
  }
  const byClass = header.querySelector('[class*="title"], [class*="Title"]');
  if (byClass)
    return byClass;
  if (header.children.length > 0)
    return header.children[0];
  return null;
}
function stopPanelHeaderObservers() {
  if (_mainPanelHeaderResizeObserver) {
    _mainPanelHeaderResizeObserver.disconnect();
    _mainPanelHeaderResizeObserver = null;
  }
  if (_mainPanelHeaderAttrObserver) {
    _mainPanelHeaderAttrObserver.disconnect();
    _mainPanelHeaderAttrObserver = null;
  }
}
function resetPanelHeaderSyncCache() {
  _lastWrittenHeaderVars = null;
}
var _lastWrittenHeaderVars = null, _mainPanelHeaderResizeObserver = null, _mainPanelHeaderAttrObserver = null, _syncPanelHeaderPending = false, _getPrimaryWrapper = null;
var init_panel_header_sync = __esm(() => {
  init_cleanup();
});

// src/os/header-close.ts
function setPanelHeaderCloseHandler(handler) {
  _handler2 = handler;
}
function handlePanelHeaderClose(side) {
  if (!_handler2)
    return false;
  try {
    return _handler2(side);
  } catch {
    return false;
  }
}
var _handler2 = null;

// src/sidebar/main-mirror-drawer.ts
var exports_main_mirror_drawer = {};
__export(exports_main_mirror_drawer, {
  MAIN_MIRROR_WIDTH_VAR: () => MAIN_MIRROR_WIDTH_VAR,
  __resetMainMirrorForTest: () => __resetMainMirrorForTest,
  applyMainMirrorDrawer: () => applyMainMirrorDrawer,
  applyMainMirrorRestoredWidth: () => applyMainMirrorRestoredWidth,
  closeCanvasMainDrawer: () => closeCanvasMainDrawer,
  ensureHostContentParkedPublic: () => ensureHostContentParkedPublic,
  getMainMirrorDrawer: () => getMainMirrorDrawer,
  getMainMirrorPanel: () => getMainMirrorPanel,
  getMainMirrorPanelContent: () => getMainMirrorPanelContent,
  getMainMirrorTabList: () => getMainMirrorTabList,
  getMainMirrorTitleEl: () => getMainMirrorTitleEl,
  getMainMirrorWidthVar: () => getMainMirrorWidthVar,
  getMainMirrorWrapper: () => getMainMirrorWrapper,
  isCanvasMainOpen: () => isCanvasMainOpen,
  isMainMirrorActive: () => isMainMirrorActive,
  onMainMirrorTabActivated: () => onMainMirrorTabActivated,
  openCanvasMainDrawer: () => openCanvasMainDrawer,
  persistCanvasMainOpenState: () => persistCanvasMainOpenState,
  pinMainMirrorShellTabList: () => pinMainMirrorShellTabList,
  reconcileMainMirrorDrawer: () => reconcileMainMirrorDrawer,
  restyleMainShellSide: () => restyleMainShellSide,
  setCanvasMainNoActive: () => setCanvasMainNoActive,
  setCanvasMainTitle: () => setCanvasMainTitle,
  syncMainMirrorToViewport: () => syncMainMirrorToViewport,
  teardownMainMirror: () => teardownMainMirror,
  unpinMainMirrorShellTabList: () => unpinMainMirrorShellTabList,
  updateMainMirrorDrawerTabVisibility: () => updateMainMirrorDrawerTabVisibility
});
function getMainMirrorWidthVar() {
  return MAIN_MIRROR_WIDTH_VAR;
}
function isMainMirrorActive() {
  return _active3;
}
function isCanvasMainOpen() {
  return _open && isMainMirrorActive();
}
function getMainMirrorWrapper() {
  return _shell?.wrapper ?? null;
}
function getMainMirrorDrawer() {
  return _shell?.drawer ?? null;
}
function getMainMirrorTabList() {
  return _shell?.tabList ?? null;
}
function getMainMirrorPanel() {
  return _shell?.panel ?? null;
}
function getMainMirrorPanelContent() {
  return _shell?.content ?? null;
}
function getMainMirrorTitleEl() {
  return _shell?.title ?? null;
}
function applyMainMirrorDrawer(enabled, opts) {
  if (!enabled) {
    teardownMainMirror();
    return;
  }
  const side = getMainDrawerSide();
  if (_active3 && _shell && _mountedSide === side && !opts?.force) {
    ensureHostContentParked();
    return;
  }
  if (_active3 && _shell && !opts?.force) {
    restyleMainShellSide(side);
    ensureHostContentParked();
    syncDrawerTabSettings();
    return;
  }
  if (_active3 && opts?.force) {
    const wasOpen = _open;
    teardownMainMirror({ keepWidthVar: true });
    mountMainMirror({ initialOpen: opts?.initialOpen ?? wasOpen });
    return;
  }
  mountMainMirror({
    initialOpen: opts?.initialOpen ?? false
  });
}
function reconcileMainMirrorDrawer(opts) {
  applyMainMirrorDrawer(true, {
    force: false,
    initialOpen: opts?.initialOpen
  });
  if (opts?.initialOpen !== undefined && _active3 && !_open && opts.initialOpen) {
    openCanvasMainDrawer();
  }
}
function bumpReflow() {
  updateChatReflow();
}
function bumpResizeHandles() {
  mountResizeHandles();
}
function persistCanvasMainOpenState() {
  Promise.resolve().then(() => (init_dispatch(), {})).then((m) => dispatch({
    t: "setDrawer",
    side: "primary",
    open: _open,
    width: readWidthCssVar(MAIN_MIRROR_WIDTH_VAR, 420)
  })).catch((err) => {
    dwarn(`[main-mirror] setDrawer(primary) dispatch failed: ${err}`);
  });
}
function applyMainMirrorRestoredWidth(widthPx) {
  const w = Math.ceil(clampSidebarWidth(widthPx));
  if (!(w > 0))
    return;
  document.documentElement.style.setProperty(MAIN_MIRROR_WIDTH_VAR, `${w}px`);
  if (_shell && !_open) {
    cancelWrapperAnimation(_shell.wrapper);
    _shell.wrapper.style.transform = `translateX(${closedTransformPx(_shell.side, w)}px)`;
  }
}
function restyleMainShellSide(side) {
  if (!_shell || !_active3)
    return;
  const w = readWidthCssVar(MAIN_MIRROR_WIDTH_VAR, 420);
  cancelWrapperAnimation(_shell.wrapper);
  restyleShellSide(_shell.wrapper, side);
  _shell.side = side;
  _mountedSide = side;
  _shell.wrapper.style.transform = _open ? "translateX(0)" : `translateX(${closedTransformPx(side, w)}px)`;
  bumpReflow();
}
function openCanvasMainDrawer() {
  if (!_shell || !_active3)
    return;
  _shell.wrapper.dataset.drawerOpen = "true";
  ensureHostContentParked();
  if (_open) {
    dlog("[main-mirror] open (already open)");
    _shell.wrapper.style.transform = "translateX(0)";
    return;
  }
  dlog(`[main-mirror] open side=${_shell.side}`);
  _open = true;
  document.documentElement.classList.add(CANVAS_MAIN_OPEN_CLASS);
  _shell.drawerTab.classList.add("sidebar-ux-drawer-tab--active");
  animateDrawerOpen(_shell.wrapper, _shell.drawer, "primary");
  Promise.resolve().then(() => (init_main_tab_pin(), {})).then((m) => reconcileMainTabListPin()).catch((err) => {
    dwarn(`[main-mirror] reconcileMainTabListPin failed: ${err}`);
  });
  bumpReflow();
  persistCanvasMainOpenState();
  mobileExclusionAfterToggle(true);
}
function closeCanvasMainDrawer() {
  if (!_shell || !_active3)
    return;
  _shell.wrapper.dataset.drawerOpen = "false";
  if (!_open)
    return;
  const side = _shell.side;
  const w = readWidthCssVar(MAIN_MIRROR_WIDTH_VAR, 420);
  dlog(`[main-mirror] close side=${side} closedTx=${closedTransformPx(side, w)}`);
  animateDrawerClose(_shell.wrapper, _shell.drawer, closedTransformPx(side, w), "primary");
  _open = false;
  document.documentElement.classList.remove(CANVAS_MAIN_OPEN_CLASS);
  _shell.drawerTab.classList.remove("sidebar-ux-drawer-tab--active");
  clearMainMirrorActiveHighlights();
  bumpReflow();
  persistCanvasMainOpenState();
  mobileExclusionAfterToggle(false);
}
function mobileExclusionAfterToggle(open) {
  if (!isMobileViewport())
    return;
  try {
    setMobileOpenClass("primary", open);
    if (open)
      enforceExclusionOnOpen("primary");
  } catch (err) {
    dwarn(`[main-mirror] mobile exclusion failed: ${err}`);
  }
}
function clearMainMirrorActiveHighlights() {
  const list = getMainMirrorTabList();
  if (!list)
    return;
  for (const btn of list.querySelectorAll("button.sidebar-ux-tab-active")) {
    btn.classList.remove("sidebar-ux-tab-active");
  }
}
function setCanvasMainTitle(text) {
  if (_shell?.title)
    _shell.title.textContent = text || "Drawer";
}
function setCanvasMainNoActive(noActive) {
  if (!_shell)
    return;
  if (noActive) {
    _shell.wrapper.setAttribute("data-canvas-os-no-active", "1");
    _shell.title.textContent = "";
  } else {
    _shell.wrapper.removeAttribute("data-canvas-os-no-active");
  }
}
function onMainMirrorTabActivated(title, opts) {
  if (!_active3)
    return;
  if (title)
    setCanvasMainTitle(title);
  try {
    dlog("[main-mirror] content state", {
      parked: _contentEl?.parentElement === _shell?.content,
      children: _contentEl ? Array.from(_contentEl.children).map((c) => {
        const cls = c.className;
        return `${c.tagName}.${String(cls ?? "").slice(0, 60)}`;
      }) : null,
      movedAttrs: _contentEl ? Array.from(_contentEl.children).filter((c) => c.hasAttribute?.("data-canvas-moved")).length : null
    });
  } catch {}
  ensureHostContentParked();
  if (opts?.open === false) {
    dlog("[main-mirror] activation without open (restore re-assert)");
  } else {
    openCanvasMainDrawer();
  }
  requestAnimationFrame(() => ensureHostContentParked());
}
function __resetMainMirrorForTest() {
  teardownMainMirror();
}
function updateMainMirrorDrawerTabVisibility() {
  if (!_shell || !_active3)
    return;
  const horizontal = isHorizontalStrip();
  _shell.drawerTab.style.display = horizontal || !isMobileViewport() && isHideDrawerOpenCloseButtonsEnabled() ? "none" : "flex";
}
function injectMainMirrorMobileStyles() {
  injectStyles("sidebar-ux-main-mirror-mobile", MAIN_MIRROR_MOBILE_CSS);
}
function syncMainMirrorToViewport() {
  if (!_shell || !_active3)
    return;
  cancelWrapperAnimation(_shell.wrapper);
  try {
    if (isMobileViewport()) {
      injectMainMirrorMobileStyles();
      if (_desktopWidth == null) {
        const cur = readWidthCssVar(MAIN_MIRROR_WIDTH_VAR, 0);
        _desktopWidth = cur > 0 ? cur : null;
      }
      const w = Math.round(window.innerWidth / readUiScale());
      document.documentElement.style.setProperty(MAIN_MIRROR_WIDTH_VAR, `${w}px`);
      _shell.drawer.style.width = FULL_BLEED_WIDTH_EXPR;
      _shell.wrapper.style.transform = _open ? "translateX(0)" : `translateX(${closedTransformPx(_shell.side, w)}px)`;
      const handles = _shell.drawer.querySelectorAll(".sidebar-ux-resize-handle");
      for (const h of Array.from(handles))
        h.remove();
    } else {
      const w = _desktopWidth != null ? Math.ceil(clampSidebarWidth(_desktopWidth)) : readWidthCssVar(MAIN_MIRROR_WIDTH_VAR, 420);
      _desktopWidth = null;
      document.documentElement.style.setProperty(MAIN_MIRROR_WIDTH_VAR, `${w}px`);
      _shell.drawer.style.width = `var(${MAIN_MIRROR_WIDTH_VAR}, 420px)`;
      _shell.wrapper.style.transform = _open ? "translateX(0)" : `translateX(${closedTransformPx(_shell.side, w)}px)`;
      Promise.resolve().then(() => (init_main_tab_pin(), {})).then((m) => reconcileMainTabListPin()).catch(() => {});
      bumpResizeHandles();
    }
  } catch (err) {
    dwarn(`[main-mirror] syncMainMirrorToViewport failed: ${err}`);
  }
  bumpReflow();
}
function injectHostHideStyles() {
  const id = "sidebar-ux-host-main-hide";
  const css = `
    /* Hide host main drawer chrome while Canvas owns main UX.
     * opacity:0 is required: host panelContent often has
     * visibility:visible and would paint through visibility:hidden alone. */
    html.${CANVAS_MAIN_ACTIVE_CLASS} [class*="_wrapper_"]:has([data-spindle-mount="sidebar"]) {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
      /* Avoid transform trapping any leftover fixed descendants. */
      transform: none !important;
      transition: none !important;
    }
    html.${CANVAS_MAIN_ACTIVE_CLASS} [class*="_wrapper_"]:has([data-spindle-mount="sidebar"]) [class*="drawerTab"] {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    /* Any host panel body still under the host tree (mid tab-switch
     * remount before repark) must not paint through. */
    html.${CANVAS_MAIN_ACTIVE_CLASS} [class*="_wrapper_"]:has([data-spindle-mount="sidebar"]) [class*="_panelContent_"] {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    /*
     * Host mobile backdrop: ViewportDrawer renders a full-screen backdrop as
     * a SIBLING of the wrapper while its drawer state is open (z 9991 > the
     * Canvas shells' 9990), so the wrapper-hide rules above never covered it.
     * Canvas's pre-activation clicks (hostBtn.click() → host
     * handleTabClick → openDrawer()) open the headless host drawer as a
     * side effect, and the backdrop then sat OVER the Canvas drawers,
     * swallowing every tap (live-verify follow-up 2026-09-12). Hide it,
     * scoped through the parent that also holds the real main wrapper so
     * unrelated _backdrop_ modal layers are untouched.
     */
    html.${CANVAS_MAIN_ACTIVE_CLASS} div:has(> [class*="_wrapper_"] [data-spindle-mount="sidebar"]) > [class*="_backdrop_"] {
      display: none !important;
      pointer-events: none !important;
    }
    /*
     * Host panelContent parked in the Canvas shell fills the content slot
     * like a secondary-drawer tab root — in normal flow, not position:fixed.
     *
     * Skip visibility/opacity force while a main-persist visual guard is up:
     * html.sidebar-ux-main-restore-pending (boot restore) or
     * html.sidebar-ux-main-reveal-hold (mid-session mode-switch reveal).
     * Otherwise visibility:visible !important paints profile content through
     * a parent with visibility:hidden.
     */
    .sidebar-ux-main-mirror-wrapper .sidebar-ux-panel-content > [${CONTENT_MARK_ATTR}] {
      flex: 1 1 auto;
      min-height: 0;
      min-width: 0;
      width: 100%;
      height: 100%;
      box-sizing: border-box;
      overflow: auto;
      position: relative !important;
      top: auto !important;
      left: auto !important;
      right: auto !important;
      bottom: auto !important;
    }
    html:not(.sidebar-ux-main-restore-pending):not(.sidebar-ux-main-reveal-hold)
      .sidebar-ux-main-mirror-wrapper .sidebar-ux-panel-content > [${CONTENT_MARK_ATTR}] {
      visibility: visible !important;
      pointer-events: auto !important;
      opacity: 1 !important;
    }
  `;
  if (typeof document === "undefined" || !document.head)
    return;
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement("style");
    el.id = id;
    document.head.appendChild(el);
  }
  el.textContent = css;
}
function mountMainMirror(opts) {
  if (!isInstanceActive())
    return;
  injectHostHideStyles();
  document.documentElement.classList.add(CANVAS_MAIN_ACTIVE_CLASS);
  const side = getMainDrawerSide();
  const mobile = isMobileViewport();
  let seedW;
  if (!mobile) {
    try {
      const existing = readWidthCssVar(MAIN_MIRROR_WIDTH_VAR, 0);
      if (existing > 0) {
        seedW = existing;
      } else {
        const hostW = getMainDrawerWidth();
        seedW = hostW > 0 ? hostW : undefined;
      }
    } catch {
      seedW = undefined;
    }
  }
  const hideTab = !mobile && isHideDrawerOpenCloseButtonsEnabled();
  _shell = createDrawerShell({
    owner: "main",
    side,
    widthCssVar: MAIN_MIRROR_WIDTH_VAR,
    defaultWidth: 420,
    initialWidth: seedW,
    fullViewportWidth: mobile,
    initialOpen: opts.initialOpen,
    title: "Drawer",
    stripEdge: getStripEdge(),
    drawerTabDisplay: hideTab ? "none" : "flex",
    onDrawerTabClick: () => {
      if (_open)
        closeCanvasMainDrawer();
      else
        openCanvasMainDrawer();
    },
    onHeaderClose: () => {
      if (!handlePanelHeaderClose("primary"))
        closeCanvasMainDrawer();
    }
  });
  _shell.content.style.display = "flex";
  _shell.content.style.flexDirection = "column";
  _shell.content.style.padding = "0";
  _shell.content.setAttribute("data-canvas-main-content-slot", "1");
  if (mobile)
    injectMainMirrorMobileStyles();
  document.body.appendChild(_shell.wrapper);
  sweepOrphanMainMirrorWrappers();
  _active3 = true;
  _open = opts.initialOpen;
  _mountedSide = side;
  setDrawerCommandHandler((commandSide, open) => {
    if (commandSide !== "primary" || !_active3 || !_shell)
      return false;
    if (open)
      openCanvasMainDrawer();
    else
      closeCanvasMainDrawer();
    return true;
  });
  if (_open) {
    document.documentElement.classList.add(CANVAS_MAIN_OPEN_CLASS);
    _shell.drawerTab.classList.add("sidebar-ux-drawer-tab--active");
  } else {
    document.documentElement.classList.remove(CANVAS_MAIN_OPEN_CLASS);
    _shell.drawerTab.classList.remove("sidebar-ux-drawer-tab--active");
  }
  if (!mobile || isHorizontalStrip())
    pinShellTabList(side);
  applyTabListPosition(getSettings().moveControlsToOuterEdge, {
    mainDrawer: _shell.drawer,
    mainTabList: getMainMirrorTabList() ?? _shell.tabList,
    mainPanel: _shell.panel
  });
  ensureHostContentParked();
  if (!_open && isMainDrawerOpen()) {
    openCanvasMainDrawer();
  }
  syncDrawerTabSettings();
  resetPanelHeaderSyncCache();
  syncPanelHeaderFromMain(() => _shell?.wrapper ?? null);
  if (!mobile)
    bumpResizeHandles();
  bumpReflow();
}
function pinShellTabList(side) {
  if (!_shell)
    return;
  if (!isTaskbarModeEnabled())
    return;
  pinMainMirrorShellTabList(side);
}
function pinMainMirrorShellTabList(side) {
  if (!isInstanceActive())
    return null;
  if (!_shell)
    return null;
  const tabList = _shell.tabList;
  const host = ensureMainPinHost(side);
  if (!host)
    return null;
  if (tabList.parentElement && tabList.parentElement !== host) {
    _tabListRestoreParent = tabList.parentElement;
    _tabListRestoreNext = tabList.nextSibling;
    if (!_pinSpacer2) {
      _pinSpacer2 = document.createElement("div");
      _pinSpacer2.className = TAB_LIST_SPACER_CLASS;
      _pinSpacer2.setAttribute("aria-hidden", "true");
      _pinSpacer2.style.flexShrink = "0";
      _tabListRestoreParent.insertBefore(_pinSpacer2, _tabListRestoreNext);
    }
    host.appendChild(tabList);
  }
  syncSpacerForLocation(_pinSpacer2, getDrawerLocation());
  applyPinnedTabListChrome(tabList, side);
  if (!isHorizontalStrip()) {
    const wantFlex = side === "right" ? "row-reverse" : "row";
    if (_shell.drawer.style.flexDirection !== wantFlex) {
      _shell.drawer.style.flexDirection = wantFlex;
    }
  }
  return host;
}
function unpinMainMirrorShellTabList() {
  unpinShellTabList();
}
function unpinShellTabList() {
  if (!_shell)
    return;
  const tabList = _shell.tabList;
  clearPinnedTabListChrome(tabList);
  if (_tabListRestoreParent && tabList.parentElement !== _tabListRestoreParent) {
    _tabListRestoreParent.insertBefore(tabList, _tabListRestoreNext);
  }
  if (_pinSpacer2) {
    _pinSpacer2.remove();
    _pinSpacer2 = null;
  }
  _tabListRestoreParent = null;
  _tabListRestoreNext = null;
  destroyMainPinHost();
}
function resolveHostPanelContent() {
  const fromHost = getMainPanelContent();
  if (fromHost)
    return fromHost;
  if (_contentEl?.isConnected)
    return _contentEl;
  if (typeof document === "undefined")
    return null;
  return document.querySelector(`[${CONTENT_MARK_ATTR}]`);
}
function ensureHostContentParked() {
  if (!_shell || !_active3)
    return;
  const slot = _shell.content;
  const hostContent = resolveHostPanelContent();
  if (!hostContent || !slot.isConnected) {
    dlog(`[main-mirror] park skip hostContent=${!!hostContent} slot=${!!slot?.isConnected}`);
    return;
  }
  if (_contentEl && _contentEl !== hostContent) {
    dlog("[main-mirror] parked content node replaced by host (re-parking)", {
      hadMark: _contentEl.hasAttribute?.(CONTENT_MARK_ATTR) ?? false
    });
    if (_contentEl.parentElement === slot) {
      slot.removeChild(_contentEl);
    }
    _contentEl.removeAttribute?.(CONTENT_MARK_ATTR);
  }
  _contentEl = hostContent;
  hostContent.setAttribute(CONTENT_MARK_ATTR, "1");
  const restorePending = typeof document !== "undefined" && document.documentElement.classList.contains("sidebar-ux-main-restore-pending");
  if (hostContent.parentElement !== slot) {
    if (!_contentRestoreParent) {
      _contentRestoreParent = hostContent.parentElement;
      _contentRestoreNext = hostContent.nextSibling;
    }
    const s = hostContent.style;
    for (const prop of [
      "top",
      "left",
      "right",
      "bottom",
      "width",
      "height",
      "position",
      "z-index",
      "margin",
      "box-sizing",
      "overflow",
      "background"
    ]) {
      s.removeProperty(prop);
    }
    const visualGuard = restorePending || typeof document !== "undefined" && document.documentElement.classList.contains("sidebar-ux-main-reveal-hold");
    if (!visualGuard) {
      for (const prop of ["visibility", "opacity", "pointer-events"]) {
        s.removeProperty(prop);
      }
    }
    slot.appendChild(hostContent);
    dlog("[main-mirror] parked panelContent in shell.content (secondary-style)");
  }
  const wrap = getMainWrapper();
  if (wrap) {
    wrap.style.setProperty("transform", "none", "important");
    wrap.style.setProperty("transition", "none", "important");
    wrap.style.setProperty("visibility", "hidden", "important");
    wrap.style.setProperty("pointer-events", "none", "important");
  }
  if (restorePending) {
    Promise.resolve().then(() => (init_main_persist(), {})).then((m) => {
      stampPanelBodyHide();
    }).catch((err) => {
      dwarn(`[main-mirror] stampPanelBodyHide failed: ${err}`);
    });
  }
}
function ensureHostContentParkedPublic() {
  ensureHostContentParked();
}
function restoreHostContent() {
  if (_contentEl) {
    const s = _contentEl.style;
    for (const prop of [
      "top",
      "left",
      "right",
      "bottom",
      "width",
      "height",
      "position",
      "z-index",
      "visibility",
      "opacity",
      "pointer-events",
      "margin",
      "box-sizing",
      "overflow",
      "background"
    ]) {
      s.removeProperty(prop);
    }
    if (_contentRestoreParent && _contentEl.parentElement !== _contentRestoreParent) {
      try {
        _contentRestoreParent.insertBefore(_contentEl, _contentRestoreNext);
      } catch {
        try {
          _contentRestoreParent.appendChild(_contentEl);
        } catch {}
      }
    }
    _contentEl.removeAttribute(CONTENT_MARK_ATTR);
  }
  _contentEl = null;
  _contentRestoreParent = null;
  _contentRestoreNext = null;
}
function clearHostWrapperInline() {
  const wrap = getMainWrapper();
  if (!wrap)
    return;
  for (const prop of ["transform", "transition", "visibility", "pointer-events", "z-index"]) {
    wrap.style.removeProperty(prop);
  }
}
function sweepOrphanMainMirrorWrappers() {
  if (typeof document === "undefined" || !document.querySelectorAll)
    return;
  const keep = _shell?.wrapper ?? null;
  const all = document.querySelectorAll(".sidebar-ux-main-mirror-wrapper");
  for (const el of Array.from(all)) {
    if (el !== keep) {
      try {
        el.remove();
      } catch {}
    }
  }
}
function teardownMainMirror(opts) {
  restoreHostContent();
  clearHostWrapperInline();
  unpinShellTabList();
  if (_shell) {
    const handles = _shell.drawer.querySelectorAll(".sidebar-ux-resize-handle");
    for (const h of Array.from(handles))
      h.remove();
    cancelWrapperAnimation(_shell.wrapper);
    _shell.wrapper.remove();
    _shell = null;
  }
  sweepOrphanMainMirrorWrappers();
  if (!opts?.keepWidthVar) {
    const w = readWidthCssVar(MAIN_MIRROR_WIDTH_VAR, 0);
    if (w > 0) {
      const wrapper = getMainWrapper();
      if (wrapper && !isHostMobileDrawerViewport()) {
        wrapper.style.setProperty("--drawer-panel-w", `${Math.ceil(clampSidebarWidth(w))}px`, "important");
      }
    }
    document.documentElement.style.removeProperty(MAIN_MIRROR_WIDTH_VAR);
  }
  document.getElementById("sidebar-ux-host-main-hide")?.remove();
  document.getElementById("sidebar-ux-main-mirror-mobile")?.remove();
  document.documentElement.classList.remove(CANVAS_MAIN_ACTIVE_CLASS);
  document.documentElement.classList.remove(CANVAS_MAIN_OPEN_CLASS);
  setDrawerCommandHandler(null);
  _active3 = false;
  _open = false;
  _desktopWidth = null;
  _mountedSide = null;
  bumpReflow();
}
var CONTENT_MARK_ATTR = "data-canvas-main-panel-content", _active3 = false, _open = false, _shell = null, _pinSpacer2 = null, _tabListRestoreParent = null, _tabListRestoreNext = null, _contentEl = null, _contentRestoreParent = null, _contentRestoreNext = null, _mountedSide = null, _desktopWidth = null;
var init_main_mirror_drawer = __esm(() => {
  init_store();
  init_state();
  init_log();
  init_animation();
  init_panel_motion();
  init_drawer_shell();
  init_mobile_exclusion();
  init_tab_position();
  init_styles();
  init_reflow();
  init_handles();
  init_drawer_sync();
  init_panel_header_sync();
});

// src/tabs/active-tab.ts
function getActiveTabId() {
  findStoreData(true);
  const store = getStoreSnapshot();
  if (store && typeof store.drawerOpen === "boolean") {
    if (!store.drawerOpen)
      return { state: "closed" };
    if (typeof store.drawerTab === "string") {
      return { state: "active", id: store.drawerTab };
    }
  }
  const sidebar = getMainSidebar();
  if (!sidebar)
    return { state: "unknown" };
  const activeBtn = sidebar.querySelector('button[class*="tabBtnActive"]');
  if (!activeBtn)
    return { state: "unknown" };
  const activeTitle = activeBtn.getAttribute("title") || "";
  if (!activeTitle)
    return { state: "unknown" };
  const tabs = getDrawerTabs();
  const tab = tabs.find((t) => t.title === activeTitle);
  if (tab)
    return { state: "active", id: tab.id };
  return { state: "active", id: activeTitle };
}
function resolvePrimaryActiveTabId() {
  const model = getModel();
  if (model && isMainMirrorActive()) {
    const key = model.active.primary;
    if (!key)
      return null;
    return getHost()?.resolve(key) ?? null;
  }
  const sidebar = getMainSidebar();
  if (sidebar) {
    const activeBtn = sidebar.querySelector('button.tabBtnActive, button[class*="tabBtnActive"]');
    const id = activeBtn?.getAttribute("data-tab-id") || activeBtn?.getAttribute("title") || null;
    if (id)
      return id;
  }
  const active = getActiveTabId();
  if (active.state === "active")
    return active.id;
  return null;
}
function isTabActiveInMainDrawer(tabId) {
  const id = resolvePrimaryActiveTabId();
  return id != null && id === tabId;
}
function getActiveSecondaryTabId() {
  return _activeSecondaryTabId;
}
function setActiveSecondaryTabId(tabId, opts) {
  const changed = tabId !== null && tabId !== _activeSecondaryTabId;
  _activeSecondaryTabId = tabId;
  if (changed && !opts?.silent) {
    Promise.resolve().then(() => (init_dispatch(), {})).then((m) => dispatchTrackedActiveSync()).catch(() => {});
  }
}
var _activeSecondaryTabId = null;
var init_active_tab = __esm(() => {
  init_store();
  init_dispatch();
  init_main_mirror_drawer();
});

// src/recon/reconcile.ts
function modelMatchesWorld(model, resolved, world) {
  for (const side of ["primary", "secondary"]) {
    if (diffSetOrder(model, side, resolved, world) !== null)
      return false;
    if (diffHidden(model, side, resolved, world) !== null)
      return false;
    if (diffActive(model, side, resolved, world) !== null)
      return false;
    if (diffDrawer(model, side, world) !== null)
      return false;
  }
  if (diffSide(model, world) !== null)
    return false;
  return true;
}
function mkStep(step, status, ops, reason) {
  const r = { step, status, ops };
  if (reason)
    r.reason = reason;
  return r;
}
function mergeSideOrder(model, side, resolved) {
  const list = listForSide(model, side);
  const out = [];
  for (const key of list) {
    if (side === "secondary" && isHidden(model, key))
      continue;
    const id = resolved.get(key);
    if (id)
      out.push(id);
  }
  return out;
}
function observeSideOrder(world, side) {
  return world.tabs.filter((t) => t.location === side && !(side === "secondary" && t.isHidden)).map((t) => t.liveId);
}
function diffSetOrder(model, side, resolved, world) {
  const want = mergeSideOrder(model, side, resolved);
  const have = observeSideOrder(world, side);
  if (want.length !== have.length)
    return want;
  for (let i = 0;i < want.length; i++) {
    if (want[i] !== have[i])
      return want;
  }
  return null;
}
function diffHidden(model, side, resolved, world) {
  const modelHiddenIds = [];
  const list = listForSide(model, side);
  for (const key of list) {
    const id = resolved.get(key);
    if (!id)
      continue;
    if (model.hidden.includes(key)) {
      modelHiddenIds.push(id);
    }
  }
  const tabMap = new Map(world.tabs.map((t) => [t.key, t]));
  const liveHidden = new Map;
  for (const [key, id] of resolved) {
    const obs = tabMap.get(key);
    if (obs && obs.location === side) {
      liveHidden.set(id, obs.isHidden);
    }
  }
  const diff = [];
  for (const [key, id] of resolved) {
    const obs = tabMap.get(key);
    if (!obs || obs.location !== side)
      continue;
    const wantHidden = model.hidden.includes(key);
    const isObsHidden = obs.isHidden;
    if (wantHidden && !isObsHidden)
      diff.push(id);
  }
  for (const [key, id] of resolved) {
    const obs = tabMap.get(key);
    if (!obs || obs.location !== side)
      continue;
    const wantHidden = model.hidden.includes(key);
    const isObsHidden = obs.isHidden;
    if (!wantHidden && isObsHidden)
      diff.push(id);
  }
  return diff.length > 0 ? modelHiddenIds : null;
}
function diffActive(model, side, resolved, world) {
  const modelActive = model.active[side];
  if (!modelActive)
    return null;
  if (side === "secondary") {
    const trackedId = getActiveSecondaryTabId();
    if (trackedId !== null) {
      let trackedKey = null;
      for (const [key, id] of resolved) {
        if (id === trackedId) {
          trackedKey = key;
          break;
        }
      }
      if (trackedKey !== null && trackedKey !== modelActive)
        return null;
    }
  }
  const id = resolved.get(modelActive);
  if (!id)
    return null;
  const tabMap = new Map(world.tabs.map((t) => [t.key, t]));
  const obs = tabMap.get(modelActive);
  const isActive = side === "primary" ? obs?.isActiveInPrimary ?? false : obs?.isActiveInSecondary ?? false;
  return isActive ? null : id;
}
function diffDrawer(model, side, world) {
  const m = model.drawers[side];
  const wOpen = side === "primary" ? world.primaryOpen : world.secondaryOpen;
  const wWidth = side === "primary" ? world.primaryWidth : world.secondaryWidth;
  if (m.open !== wOpen || m.width !== wWidth) {
    return { open: m.open, width: m.width };
  }
  return null;
}
function diffSide(model, world) {
  return model.side !== world.drawerSide ? model.side : null;
}
async function reconcile(model, host) {
  const world = host.observe();
  const steps = [];
  let totalOps = 0;
  const observedTabMap = new Map(world.tabs.map((t) => [t.key, t]));
  const allKeys = new Set;
  for (const k of model.primary)
    allKeys.add(k);
  for (const k of model.secondary)
    allKeys.add(k);
  const resolved = new Map;
  const unresolved = [];
  let identityOps = 0;
  for (const key of allKeys) {
    const id = host.resolve(key);
    if (id) {
      resolved.set(key, id);
      identityOps++;
    } else {
      unresolved.push(key);
    }
  }
  steps.push(mkStep("identity", unresolved.length === 0 ? "ok" : "degraded", identityOps, unresolved.length ? `${unresolved.length} tab(s) not present in host` : undefined));
  {
    const status = world.inventory?.status;
    const inventoryStatus = status === "partial" || status === "empty" ? "degraded" : "ok";
    steps.push(mkStep("inventory", inventoryStatus, 0, status === undefined ? "inventory not reported by host" : status === "partial" ? "inventory partial" : status === "empty" ? "inventory empty" : status));
  }
  steps.push(mkStep("shell", "ok", 0));
  const epochId = ++_epochId;
  _activeEpoch = true;
  const unsub = host.onWorldChanged(() => {
    if (!_activeEpoch || _epochId !== epochId) {
      _queuedPostEpoch = true;
      return;
    }
    const w = host.observe();
    if (modelMatchesWorld(model, resolved, w)) {
      _echoDropped++;
    } else {
      _nonEchoDetected++;
      _queuedPostEpoch = true;
    }
  });
  let placeOps = 0;
  let placeIssues = 0;
  let orderOps = 0;
  let orderIssues = 0;
  let actOps = 0;
  let actIssues = 0;
  let drawerOps = 0;
  let visOps = 0;
  let visDegraded = 0;
  let totalOpsLocal = 0;
  let scheduled;
  let modelSideCorrection = null;
  try {
    for (const [key, id] of resolved) {
      const modelSide = sideOfKey(model, key);
      if (!modelSide)
        continue;
      const obs = observedTabMap.get(key);
      if (!obs)
        continue;
      if (obs.location !== modelSide) {
        placeOps++;
        const result = await host.placeTab(id, modelSide);
        if (!result.placed)
          placeIssues++;
      }
    }
    steps.push(mkStep("placement", placeIssues > 0 ? "degraded" : "ok", placeOps, placeIssues ? `${placeIssues} placement(s) failed` : undefined));
    totalOps += placeOps;
    for (const side of ["primary", "secondary"]) {
      const hids = diffHidden(model, side, resolved, world);
      if (hids !== null) {
        visOps++;
        const result = await host.setHidden(side, hids);
        if (result !== "ok")
          visDegraded++;
      }
    }
    steps.push(mkStep("visibility", visDegraded > 0 ? "degraded" : "ok", visOps, visDegraded ? `${visDegraded} visibility write(s) degraded` : undefined));
    totalOps += visOps;
    for (const side of ["primary", "secondary"]) {
      const want = diffSetOrder(model, side, resolved, world);
      if (want !== null) {
        dlog("[reconcile] setOrder", {
          side,
          want,
          observed: observeSideOrder(world, side),
          model: mergeSideOrder(model, side, resolved)
        });
        orderOps++;
        const result = await host.setOrder(side, want);
        if (result !== "ok")
          orderIssues++;
      }
    }
    steps.push(mkStep("order", orderIssues > 0 ? "degraded" : "ok", orderOps, orderIssues ? `${orderIssues} order write(s) degraded` : undefined));
    totalOps += orderOps;
    for (const side of ["primary", "secondary"]) {
      const id = diffActive(model, side, resolved, world);
      if (id !== null) {
        actOps++;
        const result = await host.activate(side, id);
        if (result !== "ok")
          actIssues++;
      }
    }
    steps.push(mkStep("activation", actIssues > 0 ? "degraded" : "ok", actOps, actIssues ? `${actIssues} activation(s) degraded` : undefined));
    totalOps += actOps;
    for (const side of ["primary", "secondary"]) {
      const ds = diffDrawer(model, side, world);
      if (ds) {
        drawerOps++;
        await host.setDrawer(side, ds);
      }
    }
    const newSide = diffSide(model, world);
    if (newSide) {
      drawerOps++;
      const result = await host.setSide(newSide);
      if (result !== "ok") {
        modelSideCorrection = world.drawerSide;
      }
    }
    steps.push(mkStep("drawers", "ok", drawerOps));
    totalOps += drawerOps;
    scheduled = _queuedPostEpoch;
  } finally {
    _activeEpoch = false;
    unsub();
  }
  _queuedPostEpoch = false;
  const echoInfo = {
    echoDropped: _echoDropped,
    nonEcho: _nonEchoDetected,
    postEpochScheduled: scheduled
  };
  _echoDropped = 0;
  _nonEchoDetected = 0;
  const report = {
    ops: totalOps,
    steps,
    unresolved,
    echo: echoInfo
  };
  if (modelSideCorrection !== null) {
    report.modelSideCorrection = modelSideCorrection;
  }
  return report;
}
var _epochId = 0, _activeEpoch = false, _echoDropped = 0, _nonEchoDetected = 0, _queuedPostEpoch = false;
var init_reconcile = __esm(() => {
  init_log();
  init_active_tab();
});

// src/recon/dispatch.ts
var exports_dispatch = {};
__export(exports_dispatch, {
  __getPendingRestoreFlagsForTest: () => __getPendingRestoreFlagsForTest,
  applyMainMirrorMoveChrome: () => applyMainMirrorMoveChrome,
  applySecondaryNeighborHandoff: () => applySecondaryNeighborHandoff,
  bootPlacementDone: () => bootPlacementDone,
  bootstrap: () => bootstrap,
  bootstrapFromLayout: () => bootstrapFromLayout,
  captureMainMirrorMoveChrome: () => captureMainMirrorMoveChrome,
  captureSecondaryNeighborForMove: () => captureSecondaryNeighborForMove,
  dispatch: () => dispatch,
  dispatchActivateByLiveId: () => dispatchActivateByLiveId,
  dispatchBatch: () => dispatchBatch,
  dispatchMoveByLiveId: () => dispatchMoveByLiveId,
  dispatchTrackedActiveSync: () => dispatchTrackedActiveSync,
  flush: () => flush,
  getHost: () => getHost,
  getModel: () => getModel,
  onModelChanged: () => onModelChanged,
  placementFirstMoveByLiveId: () => placementFirstMoveByLiveId,
  setPersistOsOverride: () => setPersistOsOverride,
  shutdown: () => shutdown,
  snapshotOwnedModelLayout: () => snapshotOwnedModelLayout
});
function setPersistOsOverride(osActive) {
  _persistOsOverride = osActive;
}
function onModelChanged(cb) {
  _modelSubscribers.add(cb);
  return () => {
    _modelSubscribers.delete(cb);
  };
}
function commitModel(next) {
  if (_model === next)
    return;
  _model = next;
  if (next === null)
    return;
  for (const cb of Array.from(_modelSubscribers)) {
    try {
      cb();
    } catch {}
  }
}
function pendingLayoutTabCount(layout) {
  if (!layout || typeof layout !== "object")
    return 0;
  const ids = new Set;
  for (const id of Array.isArray(layout.tabOrder) ? layout.tabOrder : []) {
    if (typeof id === "string")
      ids.add(id);
  }
  for (const tab of Array.isArray(layout.detachedTabs) ? layout.detachedTabs : []) {
    if (typeof tab?.tabId === "string")
      ids.add(tab.tabId);
  }
  return ids.size;
}
function inventoryIsReady(observed) {
  const status = observed.inventory?.status;
  return status === undefined || status === "ready" || status === "degraded";
}
function mergeResolvedInto(current, rebuilt) {
  const inModel = new Set([...current.primary, ...current.secondary]);
  const mergeSide = (side) => {
    const cur = listForSide(current, side);
    const reb = listForSide(rebuilt, side);
    const fresh = reb.filter((k) => !inModel.has(k));
    if (fresh.length === 0)
      return cur;
    const next = cur.slice();
    for (const k of fresh) {
      inModel.add(k);
      next.splice(Math.min(reb.indexOf(k), next.length), 0, k);
    }
    return next;
  };
  const primary = mergeSide("primary");
  const secondary = mergeSide("secondary");
  const hidden = rebuilt.hidden.filter((k) => inModel.has(k));
  const menuHidden = rebuilt.menuHidden.filter((k) => inModel.has(k));
  const keepUser = _pendingWindowUserState;
  const next = {
    ...current,
    primary,
    secondary,
    hidden: keepUser ? current.hidden : hidden,
    menuHidden: keepUser ? current.menuHidden : menuHidden,
    active: {
      primary: current.active.primary ?? rebuilt.active.primary,
      secondary: current.active.secondary ?? rebuilt.active.secondary
    },
    drawers: keepUser ? current.drawers : rebuilt.drawers,
    side: keepUser ? current.side : rebuilt.side
  };
  if (sameKeys2(next.primary, current.primary) && sameKeys2(next.secondary, current.secondary) && sameKeys2(next.hidden, current.hidden) && sameKeys2(next.menuHidden, current.menuHidden) && next.active.primary === current.active.primary && next.active.secondary === current.active.secondary && next.drawers.primary.open === current.drawers.primary.open && next.drawers.primary.width === current.drawers.primary.width && next.drawers.secondary.open === current.drawers.secondary.open && next.drawers.secondary.width === current.drawers.secondary.width && next.side === current.side) {
    return current;
  }
  return next;
}
function markPendingWindowUserIntent(intent) {
  if (_pendingLayout === null)
    return;
  const t = intent.t;
  if (t === "setDrawer" || t === "swapSides" || t === "setHidden" || t === "setMenuHidden") {
    _pendingWindowUserState = true;
  }
}
function sameKeys2(a, b) {
  if (a.length !== b.length)
    return false;
  for (let i = 0;i < a.length; i++) {
    if (a[i] !== b[i])
      return false;
  }
  return true;
}
function bootstrap(model, host, version) {
  _unsubscribeWorldChanged?.();
  const gen = ++_generation2;
  commitModel(model);
  _host = host;
  _version = version ?? "unknown";
  _bootstrapping = true;
  _worldSyncPending = false;
  _unsubscribeWorldChanged = host.onWorldChanged(() => {
    if (gen !== _generation2 || _host !== host)
      return;
    if (_bootstrapping) {
      _worldSyncPending = true;
      return;
    }
    enqueueHostSync(host, gen).catch(() => {});
  });
  const task = reconcileAndPersist(model, gen);
  _queue = task.catch(() => {}).then(() => {});
  task.then((next) => {
    if (gen !== _generation2 || _host !== host)
      return;
    _persistOsBootOverride = null;
    if (next !== model)
      commitModel(next);
    _bootstrapping = false;
    if (_worldSyncPending) {
      _worldSyncPending = false;
      enqueueHostSync(host, gen).catch(() => {});
    }
  }, () => {
    if (gen === _generation2 && _host === host) {
      _persistOsBootOverride = null;
      _bootstrapping = false;
    }
  });
}
function enqueueHostSync(host, generation) {
  const task = _queue.then(async () => {
    if (generation !== _generation2 || _host !== host || !_model)
      return;
    const observed = host.observe();
    if (_pendingLayout !== null && inventoryIsReady(observed) && observed.tabs.length > 0) {
      if (_restoringPending)
        return;
      if (Date.now() > _restoreDeadline) {
        dlog("[dispatch] pending-layout restore aborted (retry window expired)");
        _pendingLayout = null;
        _persistResolvedWhilePending = false;
        _persistOsBootOverride = null;
        return;
      }
      const rebuilt = buildModelFromLayout(_pendingLayout, (id) => host.findKey(id), observed.drawerSide);
      const expected = pendingLayoutTabCount(_pendingLayout);
      const resolvedAll = rebuilt.primary.length + rebuilt.secondary.length >= expected;
      const merged = mergeResolvedInto(_model, rebuilt);
      if (resolvedAll) {
        _pendingLayout = null;
        _persistResolvedWhilePending = false;
        _pendingWindowUserState = false;
      }
      if (merged !== _model) {
        _restoringPending = true;
        try {
          if (generation === _generation2) {
            commitModel(await reconcileAndPersist(merged, generation));
          }
        } finally {
          _restoringPending = false;
        }
      }
      return;
    }
    const next = reduce(_model, { t: "syncFromHost", observed });
    if (!inventoryIsReady(observed)) {
      dlog("[dispatch] host-sync skipped non-ready inventory", {
        inventory: observed.inventory
      });
      return;
    }
    if (observed.tabs.length === 0 && (_model.primary.length > 0 || _model.secondary.length > 0)) {
      dlog("[dispatch] host-sync skipped empty observed world", {
        before: { primary: _model.primary, secondary: _model.secondary }
      });
      return;
    }
    dlog("[dispatch] host-sync", {
      observed: observed.tabs.map((t) => `${t.liveId}:${t.location}`),
      observedDrawerSide: observed.drawerSide,
      before: { primary: _model.primary, secondary: _model.secondary, side: _model.side },
      after: { primary: next.primary, secondary: next.secondary, side: next.side }
    });
    if (next.side !== _model.side) {
      dlog('[dispatch] host drawer side adopted (Lumiverse "Drawer side" setting toggled)', {
        observed: observed.drawerSide,
        modelBefore: _model.side,
        modelAfter: next.side
      });
    }
    if (next === _model)
      return;
    const result = await reconcileAndPersist(next, generation);
    if (generation === _generation2)
      commitModel(result);
  });
  _queue = task.catch(() => {});
  return task;
}
function shutdown() {
  _generation2++;
  _unsubscribeWorldChanged?.();
  _unsubscribeWorldChanged = null;
  _bootstrapping = false;
  _worldSyncPending = false;
  _trackedSyncScheduled = false;
  _trackedSyncQueued = false;
  _host = null;
  _model = null;
  _version = "unknown";
  _pendingLayout = null;
  _persistResolvedWhilePending = false;
  _persistOsOverride = null;
  _persistOsBootOverride = null;
  _restoringPending = false;
  _restoreDeadline = 0;
  _pendingWindowUserState = false;
  _bootPlacementPass = null;
  _lastPersistedLayout = null;
  _queue = Promise.resolve();
}
function getModel() {
  return _model;
}
function getHost() {
  return _host;
}
function snapshotOwnedModelLayout() {
  const host = _host;
  const model = _model;
  if (!host || !model)
    return null;
  return serializeModelToLayout(model, (key) => host.resolve(key), _version);
}
function buildPersistedBlob(model, resolve) {
  const layout = serializeModelToLayout(model, resolve, _version);
  const isDual = model.secondary.length > 0;
  const os = _persistOsOverride ?? _persistOsBootOverride ?? isOsModeEnabled();
  const base = os ? layout : { ...layout, closedTabIds: [], menuHiddenTabIds: [] };
  const s = getSettings();
  const lastPrimary = getLastLoadedLayout()?.primary ?? null;
  const basePrimary = base.primary ?? {};
  const lastOpen = lastPrimary?.open;
  const lastWidth = lastPrimary?.width;
  const frozenOpen = typeof lastOpen === "boolean" ? lastOpen : basePrimary.open;
  const frozenWidth = typeof lastWidth === "number" ? lastWidth : basePrimary.width;
  return {
    ...base,
    primary: {
      ...basePrimary,
      open: s.persistDrawerOpenState ? basePrimary.open : frozenOpen,
      width: s.persistDrawerWidth ? basePrimary.width : frozenWidth
    },
    dualLayout: os ? getDualLayoutSlot() : isDual ? base : getDualLayoutSlot(),
    singleLayout: os ? getSingleLayoutSlot() : isDual ? getSingleLayoutSlot() : base,
    osDualLayout: isDual ? os ? base : getOsDualLayoutSlot() : getOsDualLayoutSlot(),
    osSingleLayout: isDual ? getOsSingleLayoutSlot() : os ? base : getOsSingleLayoutSlot()
  };
}
function refreshDualProfileAfterExplicitMove(before, after, intents, resolve) {
  if (!getSettings().secondSidebarEnabled)
    return null;
  const movedTargets = new Map;
  for (const intent of intents) {
    if (intent.t !== "move")
      continue;
    const from = sideOfKey(before, intent.key);
    const to = sideOfKey(after, intent.key);
    if (from && to && from !== to && to === intent.to)
      movedTargets.set(intent.key, to);
  }
  if (movedTargets.size === 0)
    return null;
  const movedIds = new Set([...movedTargets.keys()].map(resolve).filter((id) => id !== null));
  if (movedIds.size === 0)
    return null;
  const os = _persistOsOverride ?? _persistOsBootOverride ?? isOsModeEnabled();
  if (_pendingLayout !== null && typeof _pendingLayout === "object") {
    const patchLayout = (source) => {
      const primary = { ...source.primary };
      const secondary = { ...source.secondary };
      const activePrimaryId = after.active.primary ? resolve(after.active.primary) : null;
      if (activePrimaryId)
        primary.tabId = activePrimaryId;
      else if (primary.tabId && movedIds.has(primary.tabId))
        delete primary.tabId;
      const activeSecondaryId = after.active.secondary ? resolve(after.active.secondary) : null;
      if (activeSecondaryId)
        secondary.activeTabId = activeSecondaryId;
      else if (secondary.activeTabId && movedIds.has(secondary.activeTabId))
        delete secondary.activeTabId;
      const serializedAfter = serializeModelToLayout(after, resolve, _version);
      const detachedTabs = (source.detachedTabs ?? []).filter((tab) => !movedIds.has(tab.tabId));
      for (const [key, target] of movedTargets) {
        if (target !== "secondary")
          continue;
        const id = resolve(key);
        if (!id || detachedTabs.some((tab) => tab.tabId === id))
          continue;
        const serializedTab = serializedAfter.detachedTabs?.find((tab) => tab.tabId === id);
        detachedTabs.push(serializedTab ?? { tabId: id, tabTitle: key, sidebar: "secondary" });
      }
      return {
        ...source,
        primary,
        secondary,
        detachedTabs
      };
    };
    const pending = _pendingLayout;
    const next = patchLayout(pending);
    if (os) {
      const profile = patchLayout(getOsDualLayoutSlot() ?? pending.osDualLayout ?? pending);
      next.osDualLayout = profile;
      setOsDualLayoutSlot(profile);
    } else {
      const profile = patchLayout(getDualLayoutSlot() ?? pending.dualLayout ?? pending);
      next.dualLayout = profile;
      setDualLayoutSlot(profile);
    }
    _pendingLayout = next;
    return next;
  }
  const movedFinalTabToPrimary = [...movedTargets].some(([key, target]) => target === "primary" && before.secondary.includes(key) && after.secondary.length === 0);
  if (!movedFinalTabToPrimary)
    return null;
  const layout = serializeModelToLayout(after, resolve, _version);
  const profile = os ? layout : { ...layout, closedTabIds: [], menuHiddenTabIds: [] };
  if (os)
    setOsDualLayoutSlot(profile);
  else
    setDualLayoutSlot(profile);
  return null;
}
async function persistPendingUserMove(layout) {
  const json = JSON.stringify(layout);
  if (json === _lastPersistedLayout)
    return;
  _lastPersistedLayout = json;
  try {
    const result = await saveLayoutToDisk(layout);
    if (result.status === "error") {
      if (_lastPersistedLayout === json)
        _lastPersistedLayout = null;
      console.warn("[canvas] saveLayoutToDisk failed:", result.reason);
    }
  } catch (err) {
    if (_lastPersistedLayout === json)
      _lastPersistedLayout = null;
    console.warn("[canvas] saveLayoutToDisk rejected:", err);
  }
}
function persistModel(model) {
  const host = _host;
  if (!host)
    return;
  const layout = buildPersistedBlob(model, (key) => host.resolve(key));
  const json = JSON.stringify(layout);
  if (json === _lastPersistedLayout) {
    dlog("[dispatch] persist layout skipped (byte-identical)");
    return;
  }
  _lastPersistedLayout = json;
  const persistedTabs = Array.isArray(layout.tabOrder) ? layout.tabOrder.length : 0;
  const persistedSecondary = Array.isArray(layout.detachedTabs) ? layout.detachedTabs.length : 0;
  dlog("[dispatch] persist layout", {
    drawerSide: layout.drawerSide,
    primary: persistedTabs - persistedSecondary,
    secondary: persistedSecondary,
    hidden: Array.isArray(layout.hiddenTabIds) ? layout.hiddenTabIds.length : 0,
    activePrimary: layout.primary?.tabId ?? null,
    activeSecondary: layout.secondary?.activeTabId ?? null,
    singleSlot: layout.singleLayout != null,
    dualSlot: layout.dualLayout != null,
    bytes: json.length
  });
  saveLayoutToDisk(layout).then((r) => {
    if (r.status === "error") {
      if (_lastPersistedLayout === json)
        _lastPersistedLayout = null;
      console.warn("[canvas] saveLayoutToDisk failed:", r.reason);
    }
  }).catch((err) => {
    if (_lastPersistedLayout === json)
      _lastPersistedLayout = null;
    console.warn("[canvas] saveLayoutToDisk rejected:", err);
  });
}
async function reconcileAndPersist(model, generation = _generation2) {
  const host = _host;
  if (!host || generation !== _generation2)
    return model;
  const report = await reconcile(model, host);
  if (report.modelSideCorrection !== undefined && model.side !== report.modelSideCorrection) {
    model = { ...model, side: report.modelSideCorrection };
  }
  const hasTabs = model.primary.length > 0 || model.secondary.length > 0;
  const persistAllowed = _pendingLayout === null || _persistResolvedWhilePending;
  if (generation === _generation2 && _host === host && persistAllowed && hasTabs) {
    persistModel(model);
  }
  return model;
}
function dispatch(intent) {
  const gen = _generation2;
  const host = _host;
  if (host)
    dlog("[dispatch] intent", { t: intent.t, intent });
  if (!host)
    return Promise.resolve();
  const task = _queue.then(async () => {
    if (gen !== _generation2)
      return;
    if (!_model || !_host)
      return;
    markPendingWindowUserIntent(intent);
    const next = reduce(_model, intent);
    if (next === _model) {
      dlog("[dispatch] no-op (reduce returned same model)", { t: intent.t });
      return;
    }
    const pendingLayout = refreshDualProfileAfterExplicitMove(_model, next, [intent], (key) => host.resolve(key));
    commitModel(next);
    commitModel(await reconcileAndPersist(next, gen));
    if (pendingLayout && gen === _generation2 && _host === host)
      await persistPendingUserMove(pendingLayout);
  });
  _queue = task.catch(() => {});
  return task;
}
function dispatchBatch(intents) {
  const gen = _generation2;
  const host = _host;
  if (!host)
    return Promise.resolve();
  const task = _queue.then(async () => {
    if (gen !== _generation2)
      return;
    if (!_model || !_host)
      return;
    for (const intent of intents)
      markPendingWindowUserIntent(intent);
    const next = foldIntents(_model, intents);
    dlog("[dispatch] batch", {
      intents,
      before: { primary: _model.primary, secondary: _model.secondary },
      after: { primary: next.primary, secondary: next.secondary }
    });
    if (next === _model)
      return;
    const pendingLayout = refreshDualProfileAfterExplicitMove(_model, next, intents, (key) => host.resolve(key));
    commitModel(next);
    commitModel(await reconcileAndPersist(next, gen));
    if (pendingLayout && gen === _generation2 && _host === host)
      await persistPendingUserMove(pendingLayout);
  });
  _queue = task.catch(() => {});
  return task;
}
function dispatchMoveByLiveId(liveId, activateDest = true, visibleIndex) {
  const host = _host;
  const model = _model;
  if (!host || !model)
    return Promise.resolve();
  const key = host.findKey(liveId);
  if (!key)
    return Promise.resolve();
  let from = sideOfKey(model, key);
  if (!from) {
    return dispatch({ t: "syncFromHost", observed: host.observe() }).then(() => {
      const nextModel = _model;
      if (!nextModel)
        return;
      const nextFrom = sideOfKey(nextModel, key);
      if (!nextFrom)
        return;
      const nextTo = nextFrom === "primary" ? "secondary" : "primary";
      const destVisible = visibleKeys(nextModel, nextTo).length;
      return dispatch({
        t: "move",
        key,
        to: nextTo,
        index: visibleIndex ?? destVisible,
        activateDest
      });
    });
  }
  const to = from === "primary" ? "secondary" : "primary";
  const destVisible = visibleKeys(model, to).length;
  return dispatch({
    t: "move",
    key,
    to,
    index: visibleIndex ?? destVisible,
    activateDest
  });
}
function dispatchActivateByLiveId(liveId, side) {
  const host = _host;
  if (!host)
    return Promise.resolve();
  const key = host.findKey(liveId);
  if (!key) {
    dlog("[dispatch] dispatchActivateByLiveId: findKey returned null", { liveId, side });
    return Promise.resolve();
  }
  return dispatch({ t: "activate", key, side });
}
async function dispatchTrackedActiveSync() {
  if (_trackedSyncScheduled) {
    _trackedSyncQueued = true;
    return;
  }
  _trackedSyncScheduled = true;
  try {
    do {
      _trackedSyncQueued = false;
      await dispatchTrackedActiveSyncInner();
    } while (_trackedSyncQueued);
  } finally {
    _trackedSyncScheduled = false;
  }
}
async function dispatchTrackedActiveSyncInner() {
  const host = _host;
  if (!host)
    return;
  if (_bootstrapping || _restoringPending) {
    dlog("[dispatch] dispatchTrackedActiveSync skipped (model mid-boot/restore)");
    return;
  }
  const active = await Promise.resolve().then(() => (init_active_tab(), {}));
  const primaryId = resolvePrimaryActiveTabId();
  const secondaryId = getActiveSecondaryTabId();
  const primary = primaryId ? host.findKey(primaryId) : null;
  const secondary = secondaryId ? host.findKey(secondaryId) : null;
  if (!primary && !secondary) {
    dlog("[dispatch] dispatchTrackedActiveSync: nothing resolvable", { primaryId, secondaryId });
    return;
  }
  await dispatch({ t: "syncActive", primary, secondary });
}
async function captureMainMirrorMoveChrome(liveId, target) {
  return { neighborBtn: null, reassertId: null };
}
async function applyMainMirrorMoveChrome(chrome, liveId) {
  const model = _model;
  const host = _host;
  if (!model || !host)
    return;
  const key = model.active.primary;
  if (!key)
    return;
  const id = host.resolve(key);
  if (!id || id === liveId)
    return;
  await Promise.resolve().then(() => init_buttons());
  const btn = findMainTabButton(id);
  if (btn && btn.isConnected) {
    dlog(`[tabmove] apply chrome: re-asserting model active content (${id})`);
    try {
      btn.click();
    } catch {}
  } else {
    dlog("[tabmove] apply chrome: re-assert button not found in main sidebar", { id });
  }
}
async function captureSecondaryNeighborForMove(liveId) {
  if (getModel()?.drawers.secondary.open !== true)
    return { neighborBtn: null };
  await Promise.resolve().then(() => init_active_tab());
  if (getActiveSecondaryTabId() !== liveId)
    return { neighborBtn: null };
  await Promise.resolve().then(() => init_buttons());
  const neighborBtn = findNeighborSecondaryButtonFor(liveId);
  if (neighborBtn) {
    dlog("[tabmove] capture secondary chrome: active tab moved — neighbor target", {
      liveId,
      neighbor: neighborBtn.getAttribute("title") || neighborBtn.getAttribute("data-tab-id")
    });
  }
  return { neighborBtn };
}
async function applySecondaryNeighborHandoff(chrome, liveId) {
  const { neighborBtn } = chrome;
  if (!neighborBtn)
    return;
  const neighborId = neighborBtn.getAttribute("data-tab-id");
  if (!neighborId)
    return;
  const title = neighborBtn.getAttribute("title") || neighborBtn.getAttribute("aria-label") || undefined;
  dlog(`[tabmove] apply secondary chrome: activating neighbor (${title ?? neighborId})`);
  if (neighborBtn.isConnected) {
    try {
      const drawer = await Promise.resolve().then(() => (init_secondary_drawer(), {}));
      activateSecondaryTab(neighborId);
    } catch {}
  }
  const neighborKey = _host?.findKey(neighborId);
  if (neighborKey && _model?.active.secondary !== neighborKey) {
    dlog(`[tabmove] apply secondary chrome: converging model active to neighbor (${neighborKey})`);
    dispatch({ t: "activate", key: neighborKey, side: "secondary" }).catch((err) => {
      dwarn("[tabmove] apply secondary chrome: neighbor activate dispatch failed:", err);
    });
  }
}
async function placementFirstMoveByLiveId(liveId, target) {
  const host = _host;
  if (!host) {
    dlog("[tabmove] placementFirstMove: no host, bailing", { liveId, target });
    return;
  }
  const chrome = await captureMainMirrorMoveChrome(liveId, target);
  const secondaryChrome = target === "primary" ? await captureSecondaryNeighborForMove(liveId) : { neighborBtn: null };
  let placed = false;
  try {
    const sidebar = await Promise.resolve().then(() => (init_secondary_drawer(), {}));
    if (target === "secondary") {
      const facadeKey = host.findKey(liveId);
      await assignToSecondary(liveId, facadeKey ? { facadeKey } : undefined);
      if (facadeKey && isExtensionKey(facadeKey)) {
        await Promise.resolve().then(() => init_secondary());
        const content = getSecondaryWrapper()?.querySelector(".sidebar-ux-panel-content");
        const rootPresent = !!content?.querySelector(`[data-canvas-moved="${CSS.escape(liveId)}"]`);
        if (!rootPresent) {
          dwarn("[tabmove] extension placement returned without secondary root", {
            liveId,
            facadeKey,
            secondaryContentFound: !!content
          });
          return;
        }
      }
    } else {
      await unassignFromSecondary(liveId);
    }
    placed = true;
  } catch (err) {
    dwarn("[tabmove] placementFirstMove: placement threw", { liveId, target, err: String(err) });
  }
  if (!placed) {
    dlog("[tabmove] placementFirstMove: placement did not complete; skipping model update", { liveId, target });
    return;
  }
  if (target === "secondary") {
    const secondary = await Promise.resolve().then(() => (init_secondary(), {}));
    if (!isSecondarySidebarOpen()) {
      await Promise.resolve().then(() => init_mobile_exclusion());
      if (!isMobileViewport()) {
        dlog("[tabmove] placementFirstMove: secondary drawer not open; opening explicitly");
        openSecondarySidebar();
      } else {
        dlog("[tabmove] placementFirstMove: mobile — drawer left closed (no auto-open on move)");
      }
    }
  }
  const key = host.findKey(liveId);
  if (!key) {
    dlog("[tabmove] placementFirstMove: findKey returned null after placement", { liveId, target });
    return;
  }
  const model = _model;
  if (!model) {
    dlog("[tabmove] placementFirstMove: no model after placement", { liveId, target });
    return;
  }
  const from = sideOfKey(model, key);
  if (from !== target) {
    const neighborId = secondaryChrome.neighborBtn?.getAttribute("data-tab-id") ?? null;
    const neighborKey = neighborId ? host.findKey(neighborId) : null;
    if (neighborKey) {
      dlog("[tabmove] placementFirstMove: dispatching move + secondary neighbor activate", {
        liveId,
        key,
        from,
        to: target,
        neighbor: neighborKey
      });
      await dispatchBatch([
        { t: "move", key, to: target, index: -1, activateDest: false },
        { t: "activate", key: neighborKey, side: "secondary" }
      ]);
    } else {
      dlog("[tabmove] placementFirstMove: dispatching move", { liveId, key, from, to: target });
      await dispatch({ t: "move", key, to: target, index: -1, activateDest: false });
    }
  } else {
    dlog("[tabmove] placementFirstMove: model already in target", { liveId, key, target });
  }
  if (target === "primary") {
    await applySecondaryNeighborHandoff(secondaryChrome, liveId);
  }
  if (target === "secondary") {
    await applyMainMirrorMoveChrome(chrome, liveId);
  }
}
function bootstrapFromLayout(layout, host, version, opts) {
  let model = buildModelFromLayout(layout, (id) => host.findKey(id));
  if (!(opts?.osActive ?? isOsModeEnabled()) && model.closed.length > 0) {
    dlog("[dispatch] dropped OS closed-set on non-OS boot/restore", {
      closed: model.closed.length
    });
    model = { ...model, closed: [] };
  }
  if (!(opts?.osActive ?? isOsModeEnabled()) && model.menuHidden.length > 0) {
    dlog("[dispatch] dropped OS menu-hidden set on non-OS boot/restore", {
      menuHidden: model.menuHidden.length
    });
    model = { ...model, menuHidden: [] };
  }
  if (pendingLayoutTabCount(layout) === 0) {
    const observed = host.observe();
    if (inventoryIsReady(observed) && observed.tabs.length > 0) {
      model = reduce(model, { t: "syncFromHost", observed });
    }
  }
  _restoringPending = false;
  _pendingWindowUserState = false;
  const expected = pendingLayoutTabCount(layout);
  const resolved = model.primary.length + model.secondary.length;
  _restoreDeadline = Date.now() + RESTORE_RETRY_WINDOW_MS;
  _persistResolvedWhilePending = opts?.persistWhilePending === true;
  _persistOsBootOverride = opts?.osActive === undefined ? null : opts.osActive;
  _pendingLayout = layout != null && resolved < expected ? layout : null;
  if (_pendingLayout !== null) {
    dlog("[dispatch] pending-layout armed", {
      expected,
      resolved,
      persistWhilePending: _persistResolvedWhilePending
    });
  }
  bootstrap(model, host, version);
  const passGen = _generation2;
  const savedLayout = layout ?? {};
  dlog("[dispatch] boot restore", {
    expectedTabs: expected,
    resolvedTabs: resolved,
    pendingRetry: _pendingLayout !== null,
    savedDrawerSide: savedLayout.drawerSide ?? null,
    savedSecondary: Array.isArray(savedLayout.detachedTabs) ? savedLayout.detachedTabs.length : 0,
    modelSide: model.side,
    modelPrimary: model.primary.length,
    modelSecondary: model.secondary.length
  });
  const primaryBootKey = model.active.primary;
  const primaryBootLiveId = primaryBootKey !== null && model.secondary.length > 0 && !model.secondary.includes(primaryBootKey) ? host.resolve(primaryBootKey) : null;
  const restorePending = _pendingLayout !== null;
  _bootPlacementPass = (async () => {
    if (passGen !== _generation2)
      return;
    let gate = null;
    let gateReleased = false;
    let gateSafety = null;
    const releaseGate = () => {
      if (gateReleased)
        return;
      gateReleased = true;
      try {
        gate?.releaseSecondaryPlacementReveal();
      } catch {}
    };
    if (passGen !== _generation2)
      return;
    try {
      gate = await Promise.resolve().then(() => (init_main_persist(), exports_main_persist));
      gate.holdSecondaryPlacementReveal();
      gateSafety = setTimeout(releaseGate, 5000);
    } catch {}
    try {
      const m = await Promise.resolve().then(() => (init_secondary(), {}));
      if (passGen !== _generation2)
        return;
      await reassignSecondaryTabsFromModel({
        openOnClosed: false,
        setActiveWhenReady: false,
        activateKey: model.active.secondary ?? null
      });
      if (!restorePending) {
        if (passGen !== _generation2)
          return;
        try {
          await unassignSecondaryTabsNotInModel();
        } catch (err) {
          dwarn("[bootstrap] unassignSecondaryTabsNotInModel failed:", err);
        }
      }
      if (primaryBootLiveId === null)
        return;
      const reassertPrimary = async () => {
        let mp = null;
        let mm = null;
        try {
          mp = await Promise.resolve().then(() => (init_main_persist(), exports_main_persist));
        } catch {}
        try {
          mm = await Promise.resolve().then(() => (init_main_mirror_drawer(), exports_main_mirror_drawer));
        } catch {}
        if (passGen !== _generation2)
          return;
        try {
          mp?.ensureRestoredPrimaryTab(primaryBootLiveId);
        } catch {}
        try {
          mm?.ensureHostContentParkedPublic();
        } catch {}
      };
      if (passGen !== _generation2)
        return;
      await reassertPrimary();
      if (passGen !== _generation2)
        return;
      try {
        const mm = await Promise.resolve().then(() => (init_main_mirror_drawer(), {}));
        if (isMainMirrorActive()) {
          setTimeout(() => {
            if (passGen !== _generation2)
              return;
            reassertPrimary();
          }, 500);
        }
      } catch {}
    } catch (err) {
      dwarn("[bootstrap] reassignSecondaryTabsFromModel failed:", err);
    } finally {
      if (gateSafety)
        clearTimeout(gateSafety);
      releaseGate();
    }
  })();
}
function bootPlacementDone() {
  return _bootPlacementPass ?? Promise.resolve();
}
function flush() {
  return _queue;
}
function __getPendingRestoreFlagsForTest() {
  return {
    persistResolvedWhilePending: _persistResolvedWhilePending,
    pendingWindowUserState: _pendingWindowUserState
  };
}
var _host = null, _model = null, _queue, _generation2 = 0, _version = "unknown", _unsubscribeWorldChanged = null, _bootstrapping = false, _worldSyncPending = false, _pendingLayout = null, _persistOsOverride = null, _persistOsBootOverride = null, _persistResolvedWhilePending = false, _pendingWindowUserState = false, _restoringPending = false, _trackedSyncScheduled = false, _trackedSyncQueued = false, _restoreDeadline = 0, RESTORE_RETRY_WINDOW_MS = 30000, _bootPlacementPass = null, _modelSubscribers, _lastPersistedLayout = null;
var init_dispatch = __esm(() => {
  init_reduce();
  init_reconcile();
  init_layout_model();
  init_layout_repo();
  init_state();
  init_log();
  _queue = Promise.resolve();
  _modelSubscribers = new Set;
});

// src/settings/mode-reveal.ts
function beginModeReveal(prev, next) {
  if (prev.osMode === next.osMode && pinned(prev) === pinned(next) && prev.drawerLocation === next.drawerLocation)
    return;
  if (typeof document === "undefined" || !document.head || !document.documentElement?.classList || !isInstanceActive())
    return;
  if (_fadeTimer !== null)
    clearTimeout(_fadeTimer);
  _fadeTimer = null;
  injectStyles(STYLE_ID4, CSS2);
  document.documentElement.classList.remove(REVEAL);
  if (!_session) {
    document.documentElement.classList.remove(STRIP_CHANGE);
    let end;
    const ended = new Promise((resolve) => {
      end = resolve;
    });
    _session = { revision: 0, work: new Set, finishing: null, timer: null, ended, end, reflow: null };
  }
  const session = _session;
  session.revision++;
  document.documentElement.classList.add(PENDING);
  if (pinned(prev) !== pinned(next) || prev.drawerLocation !== next.drawerLocation) {
    document.documentElement.classList.add(STRIP_CHANGE);
  }
  if (session.timer !== null)
    clearTimeout(session.timer);
  session.timer = setTimeout(() => {
    if (_session !== session)
      return;
    dwarn("[mode-reveal] restore timed out; releasing the visual guard");
    release(session, false);
  }, MAX_HOLD_MS);
  session.timer.unref?.();
}
function trackModeRevealWork(work) {
  const session = _session;
  if (!session)
    return;
  session.revision++;
  const settled = work.then(() => {}, () => {});
  session.work.add(settled);
  settled.then(() => {
    session.work.delete(settled);
  });
}
function deferModeRevealReflow(reflow) {
  if (!_session)
    return false;
  _session.reflow = reflow;
  return true;
}
function frame() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function")
      requestAnimationFrame(() => resolve());
    else
      resolve();
  });
}
function finishModeReveal() {
  const session = _session;
  if (!session)
    return Promise.resolve();
  if (session.finishing)
    return session.finishing;
  session.finishing = (async () => {
    try {
      while (_session === session) {
        const revision = session.revision;
        await Promise.race([Promise.all([...session.work]), session.ended]);
        if (_session !== session)
          return;
        const [dispatch, main] = await Promise.all([
          Promise.resolve().then(() => (init_dispatch(), {})),
          Promise.resolve().then(() => (init_main_persist(), {}))
        ]);
        if (_session !== session)
          return;
        await Promise.race([bootPlacementDone(), session.ended]);
        if (_session !== session)
          return;
        await Promise.race([flush(), session.ended]);
        if (_session !== session)
          return;
        await Promise.race([waitForMainContentSettled(1000), session.ended]);
        if (_session !== session)
          return;
        if (revision !== session.revision || session.work.size > 0)
          continue;
        const [drawer, sync, chrome] = await Promise.all([
          Promise.resolve().then(() => (init_drawer_location(), {})),
          Promise.resolve().then(() => (init_drawer_sync(), {})),
          Promise.resolve().then(() => (init_chrome_locations(), {}))
        ]);
        if (_session !== session)
          return;
        reconcileDrawerLocation({ force: true });
        syncDrawerTabSettings();
        reconcileChromeLocations();
        await Promise.race([frame().then(frame), session.ended]);
        if (_session !== session)
          return;
        if (revision !== session.revision || session.work.size > 0)
          continue;
        release(session, true);
      }
    } catch (err) {
      dwarn("[mode-reveal] settle failed:", err);
      if (_session === session)
        release(session, false);
    }
  })();
  return session.finishing;
}
function release(session, animate, reflow = true) {
  if (_session !== session)
    return;
  _session = null;
  if (session.timer !== null)
    clearTimeout(session.timer);
  session.end();
  document.documentElement.classList.remove(PENDING);
  if (animate) {
    document.documentElement.classList.add(REVEAL);
    _fadeTimer = setTimeout(() => {
      _fadeTimer = null;
      document.documentElement.classList.remove(REVEAL, STRIP_CHANGE);
    }, FADE_MS + 60);
  } else {
    document.documentElement.classList.remove(REVEAL, STRIP_CHANGE);
  }
  if (reflow && isInstanceActive())
    session.reflow?.();
}
function cancelModeReveal() {
  if (_session)
    release(_session, false, false);
  if (_fadeTimer !== null)
    clearTimeout(_fadeTimer);
  _fadeTimer = null;
  if (typeof document !== "undefined") {
    document.documentElement?.classList?.remove(PENDING, REVEAL, STRIP_CHANGE);
    document.getElementById?.(STYLE_ID4)?.remove();
  }
}
var STYLE_ID4 = "canvas-mode-reveal-styles", PENDING = "sidebar-ux-mode-switch-pending", REVEAL = "sidebar-ux-mode-switch-reveal", STRIP_CHANGE = "sidebar-ux-mode-switch-strip-change", FADE_MS = 180, MAX_HOLD_MS = 15000, SURFACES, MAIN_STRIP = '.sidebar-ux-tab-list-pin-host[data-pin-owner="main"]', scoped = (classes, selectors) => selectors.map((selector) => `html.${classes} ${selector}`).join(`,
`), CSS2, pinned = (s) => !!s.taskbarMode && !!s.moveControlsToOuterEdge, _session = null, _fadeTimer = null;
var init_mode_reveal = __esm(() => {
  init_log();
  SURFACES = [
    '[class*="_wrapper_"]:has([data-spindle-mount="sidebar"])',
    ".sidebar-ux-main-mirror-wrapper",
    ".sidebar-ux-secondary-wrapper",
    '.sidebar-ux-tab-list-pin-host[data-pin-owner="secondary"]'
  ];
  CSS2 = `
  ${scoped(PENDING, SURFACES)},
  ${scoped(`${PENDING}.${STRIP_CHANGE}`, [MAIN_STRIP])},
  html.${PENDING} [class*="_panelContent_"],
  html.${PENDING} [data-canvas-main-panel-content] {
    visibility: hidden !important;
    opacity: 0 !important;
    pointer-events: none !important;
    animation: none !important;
    transition: none !important;
  }
  ${scoped(REVEAL, SURFACES)},
  ${scoped(`${REVEAL}.${STRIP_CHANGE}`, [MAIN_STRIP])} {
    animation: canvas-mode-reveal ${FADE_MS}ms ease-out both !important;
  }
  @keyframes canvas-mode-reveal {
    from { opacity: 0; }
    to { opacity: 1; }
  }
  @media (prefers-reduced-motion: reduce) {
    ${scoped(REVEAL, SURFACES)},
    ${scoped(`${REVEAL}.${STRIP_CHANGE}`, [MAIN_STRIP])} {
      animation: none !important;
    }
  }
`;
});

// src/chat/reflow.ts
function setChatMargin(side, px) {
  const chat = getChatColumn();
  if (!chat)
    return;
  const varName = side === "left" ? "--sidebar-ux-chat-ml" : "--sidebar-ux-chat-mr";
  chat.style.setProperty(varName, `${px}px`);
}
function setWelcomeMargin(side, px) {
  const landing = getLandingPage();
  if (!landing)
    return;
  const varName = side === "left" ? "--sidebar-ux-welcome-ml" : "--sidebar-ux-welcome-mr";
  landing.style.setProperty(varName, `${px}px`);
}
function clearChatMargins() {
  const chat = getChatColumn();
  if (chat) {
    chat.style.removeProperty("--sidebar-ux-chat-ml");
    chat.style.removeProperty("--sidebar-ux-chat-mr");
  }
  const root = document.documentElement;
  root.style.removeProperty("--sidebar-ux-chat-ml");
  root.style.removeProperty("--sidebar-ux-chat-mr");
  _lastReflowedChat = null;
}
function clearWelcomeReflow() {
  if (typeof document === "undefined")
    return;
  document.documentElement.classList.remove(WELCOME_REFLOW_CLASS);
  const landing = getLandingPage();
  if (landing) {
    landing.style.removeProperty("--sidebar-ux-welcome-ml");
    landing.style.removeProperty("--sidebar-ux-welcome-mr");
    landing.removeAttribute(REFLOW_INSTANT_ATTR);
  }
  _lastReflowedLanding = null;
}
function applyWelcomeReflow(insets) {
  if (!getSettings().welcomeReflow) {
    clearWelcomeReflow();
    return;
  }
  document.documentElement.classList.add(WELCOME_REFLOW_CLASS);
  const landing = getLandingPage();
  if (!landing)
    return;
  const instant = landing !== _lastReflowedLanding;
  if (instant)
    landing.setAttribute(REFLOW_INSTANT_ATTR, "1");
  setWelcomeMargin("right", insets.right);
  setWelcomeMargin("left", insets.left);
  if (instant) {
    _lastReflowedLanding = landing;
    const dropInstant = () => landing.removeAttribute(REFLOW_INSTANT_ATTR);
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => requestAnimationFrame(dropInstant));
    } else {
      dropInstant();
    }
  }
}
function injectReflowStyles() {
  injectStyles("sidebar-ux-reflow", `
    [class*="_chatColumn_"] {
      margin-left: var(--sidebar-ux-chat-ml, 0px) !important;
      margin-right: var(--sidebar-ux-chat-mr, 0px) !important;
      transition: margin 0.35s cubic-bezier(0.4, 0, 0.2, 1) !important;
    }
    /* First application for a given chat element: snap the margins. The chat
       column can mount AFTER the drawer is already open (boot restore / SPA
       navigation into a chat); an animated first application reads as a
       load-time layout slide. The attr is set by updateChatReflow's first pass
       for a new chat element and dropped a painted frame later (double rAF),
       so user open/close margins still animate. */
    [class*="_chatColumn_"][data-canvas-reflow-instant] {
      transition: none !important;
    }
    /* Top/Bottom: match the 270ms rail bloom (PANEL_OPEN_MS/PANEL_CLOSE_MS) so
       the chat edge settles with the panel instead of lingering. */
    html.sidebar-ux-location-top [class*="_chatColumn_"],
    html.sidebar-ux-location-bottom [class*="_chatColumn_"] {
      transition-duration: 0.27s !important;
    }
    /* Welcome/Landing: same insets, independent setting. The two ID guards are
       the TS-authority specificity tier — the strip-gutter sheet
       (html.sidebar-ux-strip-gutters [data-component="LandingPage"], same
       class+attr weight and possibly injected later) and Theme Studio's
       ":where(...) !important" overrides would otherwise beat this rule on
       ties. Do not remove them. */
    html.sidebar-ux-welcome-reflow [data-component="LandingPage"]:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__) {
      margin-left: var(--sidebar-ux-welcome-ml, 0px) !important;
      margin-right: var(--sidebar-ux-welcome-mr, 0px) !important;
      transition: margin 0.35s cubic-bezier(0.4, 0, 0.2, 1) !important;
    }
    html.sidebar-ux-welcome-reflow [data-component="LandingPage"]:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__)[data-canvas-reflow-instant] {
      transition: none !important;
    }
    html.sidebar-ux-welcome-reflow.sidebar-ux-location-top [data-component="LandingPage"]:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__),
    html.sidebar-ux-welcome-reflow.sidebar-ux-location-bottom [data-component="LandingPage"]:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__) {
      transition-duration: 0.27s !important;
    }
    @media (max-width: 600px) {
      [class*="_chatColumn_"] {
        margin-left: 0 !important;
        margin-right: 0 !important;
        transition: none !important;
      }
      html.sidebar-ux-welcome-reflow [data-component="LandingPage"]:not(#__theme_studio_authority_a__):not(#__theme_studio_authority_b__) {
        margin-left: 0 !important;
        margin-right: 0 !important;
        transition: none !important;
      }
    }
  `);
}
function computeContentLaneInsets() {
  if (isMobileViewport()) {
    return { left: 0, right: 0, openLeft: false, openRight: false };
  }
  const mainSide = getMainDrawerSide();
  const dock = getDockInsets();
  const mirrorActive = isMainMirrorActive();
  const mainOpen = mirrorActive ? isCanvasMainOpen() : isMainDrawerOpen();
  const mainDrawerW = mainOpen ? mirrorActive ? parseFloat(document.documentElement.style.getPropertyValue(MAIN_MIRROR_WIDTH_VAR)) || 420 : getMainDrawerWidth() : 0;
  const mainStrip = !isHorizontalStrip() && !mainOpen && isMainTabListPinActive() ? TAB_LIST_WIDTH_PX : 0;
  const secOpen = isSecondarySidebarOpen();
  const secDrawerW = secOpen ? parseFloat(document.documentElement.style.getPropertyValue(SECONDARY_WIDTH_VAR)) || 420 : 0;
  const secStrip = !isHorizontalStrip() && !secOpen && isTaskbarModeEnabled() && getSecondaryTabList() ? TAB_LIST_WIDTH_PX : 0;
  const leftMargin = Math.max(mainSide === "left" ? mainStrip : secStrip, mainSide === "left" ? mainOpen ? Math.max(0, mainDrawerW - dock.left) : 0 : secOpen ? Math.max(0, secDrawerW - dock.left) : 0);
  const rightMargin = Math.max(mainSide === "right" ? mainStrip : secStrip, mainSide === "right" ? mainOpen ? Math.max(0, mainDrawerW - dock.right) : 0 : secOpen ? Math.max(0, secDrawerW - dock.right) : 0);
  const mainOnLeft = mainSide === "left";
  return {
    left: leftMargin,
    right: rightMargin,
    openLeft: mainOpen && mainOnLeft || secOpen && !mainOnLeft,
    openRight: mainOpen && !mainOnLeft || secOpen && mainOnLeft
  };
}
function publishContentLaneInsets() {
  const insets = computeContentLaneInsets();
  const root = document.documentElement;
  root.style.setProperty(CONTENT_INSET_L_VAR, `${insets.left}px`);
  root.style.setProperty(CONTENT_INSET_R_VAR, `${insets.right}px`);
}
function scheduleReflow() {
  if (_reflowRaf !== null) {
    return;
  }
  _reflowRaf = requestAnimationFrame(() => {
    _reflowRaf = null;
    updateChatReflow();
  });
}
function updateChatReflow() {
  if (deferModeRevealReflow(updateChatReflow))
    return;
  if (isMobileViewport()) {
    clearChatMargins();
    clearWelcomeReflow();
    publishContentLaneInsets();
    return;
  }
  const insets = computeContentLaneInsets();
  if (getSettings().chatReflow) {
    const chat = getChatColumn();
    const instant = !!chat && chat !== _lastReflowedChat;
    if (instant && chat) {
      chat.setAttribute(REFLOW_INSTANT_ATTR, "1");
    }
    setChatMargin("right", insets.right);
    setChatMargin("left", insets.left);
    if (instant && chat) {
      _lastReflowedChat = chat;
      const dropInstant = () => chat.removeAttribute(REFLOW_INSTANT_ATTR);
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => requestAnimationFrame(dropInstant));
      } else {
        dropInstant();
      }
    }
  } else {
    clearChatMargins();
  }
  applyWelcomeReflow(insets);
  publishContentLaneInsets();
}
function _onMediaChangeImpl(e) {
  if (e.matches) {
    clearChatMargins();
    clearWelcomeReflow();
    publishContentLaneInsets();
  } else {
    updateChatReflow();
  }
}
function startReflowObserver() {
  injectReflowStyles();
  let cancelled = false;
  const observer = new MutationObserver(() => {
    scheduleReflow();
  });
  waitForElement(getMainWrapper, "main wrapper").then((wrapper) => {
    if (wrapper && !cancelled) {
      observer.observe(wrapper, { attributes: true, attributeFilter: ["class", "style"] });
      updateChatReflow();
    }
  });
  const appEl = document.querySelector("[data-app-root]");
  if (appEl && !cancelled) {
    observer.observe(appEl, { attributes: true, attributeFilter: ["style"] });
  }
  let _chatObserver = null;
  const _appElForChat = document.querySelector("[data-app-root]");
  if (_appElForChat && !cancelled) {
    _chatObserver = new MutationObserver(() => {
      if (!cancelled && (getChatColumn() || getLandingPage())) {
        scheduleReflow();
      }
    });
    _chatObserver.observe(_appElForChat, { childList: true, subtree: true });
    if (getChatColumn() || getLandingPage()) {
      scheduleReflow();
    }
  }
  const stopTagObserver = startTagObserver();
  _mediaQuery2 = window.matchMedia("(max-width: 600px)");
  _onMediaChange2 = _onMediaChangeImpl;
  _mediaQuery2.addEventListener("change", _onMediaChange2);
  return () => {
    cancelled = true;
    observer.disconnect();
    _chatObserver?.disconnect();
    _chatObserver = null;
    if (_reflowRaf !== null) {
      cancelAnimationFrame(_reflowRaf);
      _reflowRaf = null;
    }
    stopTagObserver();
    if (_mediaQuery2 && _onMediaChange2) {
      _mediaQuery2.removeEventListener("change", _onMediaChange2);
    }
    _mediaQuery2 = null;
    _onMediaChange2 = null;
  };
}
var CONTENT_INSET_L_VAR = "--sidebar-ux-content-inset-l", CONTENT_INSET_R_VAR = "--sidebar-ux-content-inset-r", REFLOW_INSTANT_ATTR = "data-canvas-reflow-instant", WELCOME_REFLOW_CLASS = "sidebar-ux-welcome-reflow", _lastReflowedChat = null, _lastReflowedLanding = null, _reflowRaf = null, _mediaQuery2 = null, _onMediaChange2 = null;
var init_reflow = __esm(() => {
  init_store();
  init_secondary();
  init_tag_buttons();
  init_mode_reveal();
  init_dock_offset();
  init_wait_for();
  init_mobile_exclusion();
  init_state();
  init_styles();
  init_main_mirror_drawer();
  init_main_tab_pin();
});

// src/resize/handles.ts
function isPointerResizeActive() {
  return window.matchMedia("(pointer: coarse)").matches;
}
function createResizeHandle(direction, onResize, onResizeEnd, enabled) {
  const handle = document.createElement("div");
  handle.className = "sidebar-ux-resize-handle";
  handle.style.cssText = `
    position: absolute;
    top: 0; bottom: 0;
    width: 8px;
    cursor: col-resize;
    z-index: 99999;
    touch-action: none;
    background: transparent;
    transition: background 0.15s ease;
  `;
  handle.addEventListener("mouseenter", () => {
    handle.style.background = "var(--lumiverse-primary-015, rgba(255, 255, 255, 0.06))";
  });
  handle.addEventListener("mouseleave", () => {
    if (!_resizeDragging)
      handle.style.background = "transparent";
  });
  let startX = 0;
  let startWidth = 0;
  handle.addEventListener("pointerdown", (e) => {
    if (enabled && !enabled())
      return;
    e.preventDefault();
    e.stopPropagation();
    startX = e.clientX;
    startWidth = handle.parentElement?.getBoundingClientRect().width || 420;
    const dragDirection = typeof direction === "function" ? direction() : direction;
    _resizeDragging = true;
    handle.style.background = "var(--lumiverse-primary-020, rgba(255, 255, 255, 0.1))";
    let dragOverlay = null;
    const drawer = handle.closest(".sidebar-ux-drawer");
    const contentArea = drawer?.querySelector(".sidebar-ux-panel-content");
    if (contentArea) {
      dragOverlay = document.createElement("div");
      dragOverlay.style.cssText = `
        position: absolute;
        inset: 0;
        z-index: 99999;
        cursor: col-resize;
        pointer-events: auto;
        background: transparent;
      `;
      contentArea.appendChild(dragOverlay);
    }
    const onMove = (e) => {
      const delta = dragDirection === "right" ? e.clientX - startX : startX - e.clientX;
      onResize(startWidth, delta);
    };
    let finished = false;
    const onFinish = () => {
      if (finished)
        return;
      finished = true;
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onFinish);
      document.removeEventListener("pointercancel", onFinish);
      window.removeEventListener("blur", onFinish);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      _resizeDragging = false;
      handle.style.background = "transparent";
      dragOverlay?.remove();
      onResizeEnd();
    };
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onFinish);
    document.addEventListener("pointercancel", onFinish);
    window.addEventListener("blur", onFinish);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  });
  return handle;
}
function positionCanvasHandle(handle, drawerSide) {
  handle.style.left = "";
  handle.style.right = "";
  if (drawerSide === "left") {
    handle.style.right = "-4px";
  } else {
    handle.style.left = "-4px";
  }
}
function positionHostMainHandle(handle, mainSide) {
  handle.style.left = "";
  handle.style.right = "";
  if (mainSide === "left") {
    handle.style.left = "calc(var(--drawer-panel-w, 420px) - 4px)";
  } else {
    handle.style.right = "calc(var(--drawer-panel-w, 420px) - 4px)";
  }
}
function persistResizeWidth(side, widthPx) {
  if (!isFinite(widthPx) || widthPx <= 0)
    return;
  const width = clampSidebarWidth(widthPx);
  Promise.resolve().then(() => (init_dispatch(), {})).then((m) => dispatch({ t: "setDrawer", side, width })).catch((err) => {
    dwarn(`[resize] setDrawer(${side}) width persist failed:`, err);
  });
}
function mountResizeHandles() {
  if (isPointerResizeActive())
    return;
  if (isMainMirrorActive()) {
    const mirrorDrawer = getMainMirrorDrawer();
    if (mirrorDrawer) {
      const existing = mirrorDrawer.querySelector(".sidebar-ux-resize-handle");
      const mainSide = getMainDrawerSide();
      if (existing) {
        positionCanvasHandle(existing, mainSide);
      } else {
        const handle = createResizeHandle(() => getMainDrawerSide() === "left" ? "right" : "left", (startWidth, delta) => {
          const newWidth = clampSidebarWidth(startWidth + delta);
          document.documentElement.style.setProperty(MAIN_MIRROR_WIDTH_VAR, `${newWidth}px`);
          scheduleReflow();
        }, () => {
          persistResizeWidth("primary", readWidthCssVar(MAIN_MIRROR_WIDTH_VAR, 420));
        }, () => isCanvasMainOpen());
        positionCanvasHandle(handle, mainSide);
        mirrorDrawer.appendChild(handle);
        applyTabListPosition(getSettings().moveControlsToOuterEdge, {
          mainDrawer: mirrorDrawer,
          mainTabList: mirrorDrawer.querySelector(".sidebar-ux-tab-list") ?? document.querySelector('.sidebar-ux-tab-list-pin-host[data-pin-owner="main"] .sidebar-ux-tab-list'),
          mainPanel: mirrorDrawer.querySelector(".sidebar-ux-panel")
        });
      }
    }
  } else {
    const mainDrawer = getMainDrawer();
    if (mainDrawer) {
      const existing = mainDrawer.querySelector(".sidebar-ux-resize-handle");
      const mainSide = getMainDrawerSide();
      if (existing) {
        positionHostMainHandle(existing, mainSide);
      } else {
        const handle = createResizeHandle(() => getMainDrawerSide() === "left" ? "right" : "left", (startWidth, delta) => {
          const newWidth = clampSidebarWidth(startWidth + delta);
          const drawer = getMainDrawer();
          const wrapper = getMainWrapper();
          if (drawer) {
            drawer.style.width = `${newWidth}px`;
          }
          if (wrapper) {
            wrapper.style.setProperty("--drawer-panel-w", `${newWidth}px`, "important");
          }
          scheduleReflow();
        }, () => {
          persistResizeWidth("primary", getMainDrawerWidth());
        }, () => isMainDrawerOpen());
        positionHostMainHandle(handle, mainSide);
        mainDrawer.appendChild(handle);
        applyTabListPosition(getSettings().moveControlsToOuterEdge, {
          mainDrawer,
          mainTabList: getMainSidebar()
        });
      }
    }
  }
  const secondaryWrapper = getSecondaryWrapper();
  if (secondaryWrapper) {
    const secondaryDrawer = secondaryWrapper.querySelector(".sidebar-ux-drawer");
    if (secondaryDrawer) {
      const mainSide = getMainDrawerSide();
      const secondarySide = mainSide === "left" ? "right" : "left";
      const existing = secondaryDrawer.querySelector(".sidebar-ux-resize-handle");
      if (existing) {
        positionCanvasHandle(existing, secondarySide);
      } else {
        const handle = createResizeHandle(() => getMainDrawerSide() === "left" ? "left" : "right", (startWidth, delta) => {
          const newWidth = clampSidebarWidth(startWidth + delta);
          document.documentElement.style.setProperty(SECONDARY_WIDTH_VAR, `${newWidth}px`);
          scheduleReflow();
        }, () => {
          persistResizeWidth("secondary", readWidthCssVar(SECONDARY_WIDTH_VAR, 420));
        }, () => isSecondarySidebarOpen());
        positionCanvasHandle(handle, secondarySide);
        secondaryDrawer.appendChild(handle);
        applyTabListPosition(getSettings().moveControlsToOuterEdge, {
          drawer: secondaryDrawer,
          tabList: secondaryDrawer.querySelector(".sidebar-ux-tab-list"),
          handle
        });
      }
    }
  }
}
function refreshResizeHandles() {
  if (isPointerResizeActive())
    return;
  const mainDrawer = getMainDrawer();
  const existingMain = mainDrawer?.querySelector(".sidebar-ux-resize-handle");
  if (getSettings().resizeSidebars) {
    if (mainDrawer && !existingMain) {
      mountResizeHandles();
    }
  } else {
    if (existingMain)
      existingMain.remove();
    const mirrorDrawer = getMainMirrorDrawer();
    mirrorDrawer?.querySelector(".sidebar-ux-resize-handle")?.remove();
  }
  const secondaryWrapper = getSecondaryWrapper();
  const secondaryDrawer = secondaryWrapper?.querySelector(".sidebar-ux-drawer");
  const existingSecondary = secondaryDrawer?.querySelector(".sidebar-ux-resize-handle");
  if (getSettings().resizeSidebars) {
    if (secondaryDrawer && !existingSecondary) {
      mountResizeHandles();
    }
  } else {
    if (existingSecondary)
      existingSecondary.remove();
  }
}
var _resizeDragging = false;
var init_handles = __esm(() => {
  init_store();
  init_reflow();
  init_secondary();
  init_main_mirror_drawer();
  init_drawer_shell();
  init_state();
  init_tab_position();
  init_log();
});

// src/sidebar/persist-polling.ts
function _cleanupDomPoll() {
  if (_domPollObserver) {
    _domPollObserver.disconnect();
    _domPollObserver = null;
  }
  if (_domPollTimer) {
    clearTimeout(_domPollTimer);
    _domPollTimer = null;
  }
}
function waitForDrawerDOM(stoppedRef, initObservers) {
  if (_domPollObserver || _domPollTimer)
    return;
  const initIfReady = () => {
    const drawer = getMainDrawer();
    if (!drawer || stoppedRef.value)
      return false;
    _cleanupDomPoll();
    dlog("main-persist: host DOM appeared, initializing observers");
    initObservers(drawer);
    return true;
  };
  if (initIfReady())
    return;
  _domPollObserver = new MutationObserver(() => {
    if (initIfReady()) {
      _domPollObserver?.disconnect();
      _domPollObserver = null;
    }
  });
  _domPollObserver.observe(document.body, { childList: true, subtree: true });
  _domPollTimer = setTimeout(() => {
    dlog("main-persist: DOM poll timed out; host drawer never appeared");
    _cleanupDomPoll();
  }, DOM_POLL_TIMEOUT_MS);
}
function cleanupDomPoll() {
  _cleanupDomPoll();
}
var DOM_POLL_TIMEOUT_MS = 5000, _domPollTimer = null, _domPollObserver = null;
var init_persist_polling = __esm(() => {
  init_log();
});

// src/sidebar/main-persist.ts
var exports_main_persist = {};
__export(exports_main_persist, {
  beginMainDrawerRestoreGuard: () => beginMainDrawerRestoreGuard,
  cleanupDomPoll: () => cleanupDomPoll,
  ensureRestoredPrimaryTab: () => ensureRestoredPrimaryTab,
  findDrawerToggleButton: () => findDrawerToggleButton,
  holdMainDrawerReveal: () => holdMainDrawerReveal,
  holdSecondaryPlacementReveal: () => holdSecondaryPlacementReveal,
  isHostPrimaryTabActive: () => isHostPrimaryTabActive,
  isMainDrawerRestorePending: () => isMainDrawerRestorePending,
  isMainDrawerRevealHeld: () => isMainDrawerRevealHeld,
  isMainDrawerVisualGuardActive: () => isMainDrawerVisualGuardActive,
  releaseMainDrawerReveal: () => releaseMainDrawerReveal,
  releaseSecondaryPlacementReveal: () => releaseSecondaryPlacementReveal,
  restoreMainDrawerFromDom: () => restoreMainDrawerFromDom,
  stampPanelBodyHide: () => stampPanelBodyHide,
  startMainDrawerPersistence: () => startMainDrawerPersistence,
  stopMainDrawerPersistence: () => stopMainDrawerPersistence,
  suppressMainDrawer: () => suppressMainDrawer,
  unsuppressMainDrawer: () => unsuppressMainDrawer,
  waitForDrawerDOM: () => waitForDrawerDOM,
  waitForMainContentSettled: () => waitForMainContentSettled
});
function readWrapperOpen(wrapper) {
  return wrapper.classList.toString().includes("wrapperOpen");
}
function ensureRestoreGuardStyles() {
  if (typeof document === "undefined")
    return;
  if (document.getElementById(RESTORE_GUARD_STYLE_ID))
    return;
  const el = document.createElement("style");
  el.id = RESTORE_GUARD_STYLE_ID;
  el.textContent = `
    html.${RESTORE_PENDING_CLASS} [class*="_wrapper_"]:has([data-spindle-mount="sidebar"]),
    html.${RESTORE_PENDING_CLASS} .sidebar-ux-main-mirror-wrapper,
    /* Secondary shell too (live-verify #5): features mount during the guard
     * window, so the second drawer's strip would otherwise be visible/populate
     * while the main restore is still running. Revealed with the main by the
     * same fade at unsuppress. */
    html.${RESTORE_PENDING_CLASS} .sidebar-ux-secondary-wrapper {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    /* Panel bodies anywhere — host tree, parked in shell, or mid-reparent. */
    html.${RESTORE_PENDING_CLASS} [class*="_panelContent_"],
    html.${RESTORE_PENDING_CLASS} [data-canvas-main-panel-content],
    html.${RESTORE_PENDING_CLASS} .sidebar-ux-main-mirror-wrapper .sidebar-ux-panel-content,
    html.${RESTORE_PENDING_CLASS} .sidebar-ux-main-mirror-wrapper .sidebar-ux-panel-content > * {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    html.${RESTORE_PENDING_CLASS} .sidebar-ux-tab-list-pin-host[data-pin-owner="main"],
    html.${RESTORE_PENDING_CLASS} .sidebar-ux-tab-list-pin-host[data-pin-owner="secondary"] {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    /* Mid-session mode-switch reveal hold (visual-only): hide BOTH Canvas
     * shells + every panel body while the enable placement pass churns host
     * tabs, so the drawers reveal once, settled. Same inline-stamp backup as
     * the restore guard (React can remount panel bodies). */
    html.${REVEAL_HOLD_CLASS} .sidebar-ux-main-mirror-wrapper,
    html.${REVEAL_HOLD_CLASS} .sidebar-ux-secondary-wrapper {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    html.${REVEAL_HOLD_CLASS} [class*="_panelContent_"],
    html.${REVEAL_HOLD_CLASS} [data-canvas-main-panel-content],
    html.${REVEAL_HOLD_CLASS} .sidebar-ux-main-mirror-wrapper .sidebar-ux-panel-content,
    html.${REVEAL_HOLD_CLASS} .sidebar-ux-main-mirror-wrapper .sidebar-ux-panel-content > *,
    html.${REVEAL_HOLD_CLASS} .sidebar-ux-secondary-wrapper .sidebar-ux-panel-content,
    html.${REVEAL_HOLD_CLASS} .sidebar-ux-secondary-wrapper .sidebar-ux-panel-content > * {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    /* Pinned secondary strip lives on a body-level host OUTSIDE the wrapper
     * (tab-position.ts) — without this rule the serial placement loop's
     * button-by-button appends are visible during the hold (live-verify #5).
     * The MAIN pin host is deliberately absent: its buttons are not rebuilt
     * during the pass, and hiding it would blink working chrome. */
    html.${REVEAL_HOLD_CLASS} .sidebar-ux-tab-list-pin-host[data-pin-owner="secondary"] {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    /* One-shot reveal fade after the hold lifts (live-verify #5): the settled
     * drawers + pinned secondary strip fade in instead of snapping. The class
     * is removed after the animation window (playRevealIn). The MAIN pin strip
     * is hidden only by the BOOT guard, so its fade rides the companion
     * boot-only class (live-verify #12) — adding it to the mid-session release
     * would restart a visible strip from opacity 0. */
    html.${REVEAL_IN_CLASS} .sidebar-ux-main-mirror-wrapper,
    html.${REVEAL_IN_CLASS} .sidebar-ux-secondary-wrapper,
    html.${REVEAL_IN_CLASS} .sidebar-ux-tab-list-pin-host[data-pin-owner="secondary"],
    html.${REVEAL_IN_MAIN_HOST_CLASS} .sidebar-ux-tab-list-pin-host[data-pin-owner="main"] {
      animation: sidebar-ux-reveal-fade-in ${REVEAL_IN_MS}ms ease-out both;
    }
    @keyframes sidebar-ux-reveal-fade-in {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    /* Secondary placement gate (live-verify #5 final): the boot placement pass
     * can outlive the main reveal (1.5s cap), so keep the second drawer + its
     * pinned strip hidden until placements settle — panel content must never
     * paint before its tab buttons. */
    html.${SECONDARY_PLACEMENT_HOLD_CLASS} .sidebar-ux-secondary-wrapper,
    html.${SECONDARY_PLACEMENT_HOLD_CLASS} .sidebar-ux-tab-list-pin-host[data-pin-owner="secondary"] {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    /* Late gate release (main already visible): secondary-only fade with the
     * shared keyframes, so the second drawer appears smoothly on its own. */
    html.${SECONDARY_REVEAL_IN_CLASS} .sidebar-ux-secondary-wrapper,
    html.${SECONDARY_REVEAL_IN_CLASS} .sidebar-ux-tab-list-pin-host[data-pin-owner="secondary"] {
      animation: sidebar-ux-reveal-fade-in ${REVEAL_IN_MS}ms ease-out both;
    }
  `;
  document.head.appendChild(el);
}
function isPanelBodyNode(el) {
  if (!(el instanceof HTMLElement))
    return false;
  const cls = String(el.className || "");
  if (cls.includes("_panelContent_"))
    return true;
  if (el.hasAttribute("data-canvas-main-panel-content"))
    return true;
  if (cls.includes("sidebar-ux-panel-content") && el.closest(".sidebar-ux-main-mirror-wrapper")) {
    return true;
  }
  return false;
}
function stampPanelBodyHide() {
  if (typeof document === "undefined")
    return;
  if (!isMainDrawerVisualGuardActive())
    return;
  const nodes = document.querySelectorAll(PANEL_BODY_HIDE_SELECTOR);
  for (const node of Array.from(nodes)) {
    const el = node;
    el.style.setProperty("visibility", "hidden", "important");
    el.style.setProperty("opacity", "0", "important");
    el.style.setProperty("pointer-events", "none", "important");
  }
}
function clearPanelBodyHide() {
  if (typeof document === "undefined")
    return;
  const nodes = document.querySelectorAll(PANEL_BODY_HIDE_SELECTOR);
  for (const node of Array.from(nodes)) {
    const el = node;
    el.style.removeProperty("visibility");
    el.style.removeProperty("opacity");
    el.style.removeProperty("pointer-events");
  }
}
function scheduleStampPanelBodyHide() {
  if (_panelHideRaf != null)
    return;
  _panelHideRaf = requestAnimationFrame(() => {
    _panelHideRaf = null;
    stampPanelBodyHide();
  });
}
function startPanelHideObserver() {
  if (typeof document === "undefined" || _panelHideObserver)
    return;
  stampPanelBodyHide();
  _panelHideObserver = new MutationObserver((mutations) => {
    if (!isMainDrawerVisualGuardActive())
      return;
    let needs = false;
    for (const m of mutations) {
      if (m.type === "childList") {
        for (const n of Array.from(m.addedNodes)) {
          if (n instanceof Element && (isPanelBodyNode(n) || n.querySelector?.('[class*="_panelContent_"], [data-canvas-main-panel-content]'))) {
            needs = true;
            break;
          }
        }
      }
      if (needs)
        break;
    }
    if (needs)
      scheduleStampPanelBodyHide();
  });
  _panelHideObserver.observe(document.documentElement, {
    childList: true,
    subtree: true
  });
}
function stopPanelHideObserver() {
  if (_panelHideObserver) {
    _panelHideObserver.disconnect();
    _panelHideObserver = null;
  }
  if (_panelHideRaf != null) {
    cancelAnimationFrame(_panelHideRaf);
    _panelHideRaf = null;
  }
}
function armUnsuppressTimeout() {
  if (_unsuppressTimer)
    clearTimeout(_unsuppressTimer);
  _unsuppressTimer = setTimeout(() => {
    unsuppressMainDrawer();
    dlog("main-persist: unsuppress timeout fired (restore may have failed)");
  }, UNSUPPRESS_TIMEOUT_MS);
}
function beginMainDrawerRestoreGuard() {
  ensureRestoreGuardStyles();
  document.documentElement.classList.add(RESTORE_PENDING_CLASS);
  startPanelHideObserver();
  stampPanelBodyHide();
  armUnsuppressTimeout();
}
function suppressMainDrawer() {
  beginMainDrawerRestoreGuard();
  stampPanelBodyHide();
}
function unsuppressMainDrawer() {
  if (_revealHolds > 0) {
    stampPanelBodyHide();
    return;
  }
  const wasPending = isMainDrawerRestorePending();
  if (_unsuppressTimer) {
    clearTimeout(_unsuppressTimer);
    _unsuppressTimer = null;
  }
  stopContentSettleWatch();
  stopPanelHideObserver();
  clearPanelBodyHide();
  document.documentElement.classList.remove(RESTORE_PENDING_CLASS);
  if (wasPending && !_stopped)
    playRevealIn({ mainPinHost: true });
}
function isMainDrawerRestorePending() {
  return typeof document !== "undefined" && document.documentElement.classList.contains(RESTORE_PENDING_CLASS);
}
function isMainDrawerRevealHeld() {
  return _revealHolds > 0;
}
function isMainDrawerVisualGuardActive() {
  if (typeof document === "undefined")
    return false;
  try {
    const cl = document.documentElement.classList;
    return cl.contains(RESTORE_PENDING_CLASS) || cl.contains(REVEAL_HOLD_CLASS);
  } catch {
    return false;
  }
}
function holdMainDrawerReveal() {
  if (typeof document === "undefined")
    return;
  _revealHolds++;
  if (_revealHolds !== 1)
    return;
  try {
    ensureRestoreGuardStyles();
    document.documentElement.classList.add(REVEAL_HOLD_CLASS);
    startPanelHideObserver();
    stampPanelBodyHide();
    dlog("main-persist: reveal hold ON (mode switch)");
  } catch (err) {
    dwarn(`main-persist: holdMainDrawerReveal failed: ${err}`);
  }
}
function playRevealIn(opts) {
  if (typeof document === "undefined")
    return;
  try {
    document.documentElement.classList.add(REVEAL_IN_CLASS);
    if (opts?.mainPinHost) {
      document.documentElement.classList.add(REVEAL_IN_MAIN_HOST_CLASS);
    }
    dlog(`main-persist: reveal fade-in ON (${REVEAL_IN_MS}ms)${opts?.mainPinHost ? " + main pin strip" : ""}`);
    if (_revealInTimer)
      clearTimeout(_revealInTimer);
    _revealInTimer = setTimeout(() => {
      _revealInTimer = null;
      try {
        document.documentElement.classList.remove(REVEAL_IN_CLASS);
        document.documentElement.classList.remove(REVEAL_IN_MAIN_HOST_CLASS);
      } catch {}
    }, REVEAL_IN_MS + 60);
  } catch (err) {
    dwarn(`main-persist: playRevealIn failed: ${err}`);
  }
}
function releaseMainDrawerReveal() {
  if (_revealHolds === 0)
    return;
  _revealHolds--;
  if (_revealHolds > 0)
    return;
  if (typeof document === "undefined")
    return;
  try {
    document.documentElement.classList.remove(REVEAL_HOLD_CLASS);
    dlog("main-persist: reveal hold OFF (mode switch)");
    if (!isMainDrawerRestorePending()) {
      stopPanelHideObserver();
      clearPanelBodyHide();
      playRevealIn();
    }
  } catch (err) {
    dwarn(`main-persist: releaseMainDrawerReveal failed: ${err}`);
  }
}
function playSecondaryRevealIn() {
  if (typeof document === "undefined")
    return;
  try {
    document.documentElement.classList.add(SECONDARY_REVEAL_IN_CLASS);
    dlog(`main-persist: secondary reveal fade-in ON (${REVEAL_IN_MS}ms)`);
    if (_secondaryRevealTimer)
      clearTimeout(_secondaryRevealTimer);
    _secondaryRevealTimer = setTimeout(() => {
      _secondaryRevealTimer = null;
      try {
        document.documentElement.classList.remove(SECONDARY_REVEAL_IN_CLASS);
      } catch {}
    }, REVEAL_IN_MS + 60);
  } catch (err) {
    dwarn(`main-persist: playSecondaryRevealIn failed: ${err}`);
  }
}
function holdSecondaryPlacementReveal() {
  if (typeof document === "undefined")
    return;
  _secondaryPlacementHolds++;
  if (_secondaryPlacementHolds !== 1)
    return;
  try {
    ensureRestoreGuardStyles();
    document.documentElement.classList.add(SECONDARY_PLACEMENT_HOLD_CLASS);
    dlog("main-persist: secondary placement gate ON");
  } catch (err) {
    dwarn(`main-persist: holdSecondaryPlacementReveal failed: ${err}`);
  }
}
function releaseSecondaryPlacementReveal() {
  if (_secondaryPlacementHolds === 0)
    return;
  _secondaryPlacementHolds--;
  if (_secondaryPlacementHolds > 0)
    return;
  if (typeof document === "undefined")
    return;
  try {
    document.documentElement.classList.remove(SECONDARY_PLACEMENT_HOLD_CLASS);
    dlog("main-persist: secondary placement gate OFF");
    if (!isMainDrawerRestorePending() && !isMainDrawerRevealHeld()) {
      playSecondaryRevealIn();
    }
  } catch (err) {
    dwarn(`main-persist: releaseSecondaryPlacementReveal failed: ${err}`);
  }
}
function isHostPrimaryTabActive(targetTabId) {
  const sidebar = document.querySelector('[data-spindle-mount="sidebar"]');
  const active = sidebar?.querySelector('button.tabBtnActive, button[class*="tabBtnActive"]');
  if (!active)
    return false;
  const id = active.getAttribute("data-tab-id") || "";
  const title = active.getAttribute("title") || "";
  if (id === targetTabId || title === targetTabId)
    return true;
  if (id && (targetTabId.endsWith(`:${id}`) || targetTabId.includes(`:tab:${id}`))) {
    return true;
  }
  return false;
}
function resolveMainPanelBody() {
  if (typeof document === "undefined")
    return null;
  const marked = document.querySelector("[data-canvas-main-panel-content]");
  if (marked)
    return marked;
  const shellPanel = document.querySelector('.sidebar-ux-main-mirror-wrapper .sidebar-ux-panel-content [class*="_panelContent_"],' + ".sidebar-ux-main-mirror-wrapper .sidebar-ux-panel-content > [data-canvas-main-panel-content]," + '.sidebar-ux-main-mirror-wrapper [class*="_panelContent_"]');
  if (shellPanel)
    return shellPanel;
  return document.querySelector('[class*="_panelContent_"]');
}
function stopContentSettleWatch() {
  if (_contentSettleObserver) {
    _contentSettleObserver.disconnect();
    _contentSettleObserver = null;
  }
  if (_contentQuietTimer != null) {
    clearTimeout(_contentQuietTimer);
    _contentQuietTimer = null;
  }
  if (_contentFallbackTimer != null) {
    clearTimeout(_contentFallbackTimer);
    _contentFallbackTimer = null;
  }
}
function resolveContentSettleRoot() {
  if (typeof document === "undefined")
    return null;
  const shellSlot = document.querySelector(".sidebar-ux-main-mirror-wrapper .sidebar-ux-panel-content");
  if (shellSlot)
    return shellSlot;
  const panel = resolveMainPanelBody();
  if (panel?.parentElement instanceof HTMLElement)
    return panel.parentElement;
  return panel;
}
function startContentSettleWatch(onSettled) {
  stopContentSettleWatch();
  let settled = false;
  const settle = (reason) => {
    if (settled)
      return;
    settled = true;
    stopContentSettleWatch();
    onSettled(reason);
  };
  const root = resolveContentSettleRoot();
  if (!root) {
    _contentFallbackTimer = setTimeout(() => settle("fallback"), RESTORE_CONTENT_FALLBACK_MS);
    return;
  }
  let sawMutation = false;
  _contentSettleObserver = new MutationObserver(() => {
    if (!isMainDrawerVisualGuardActive())
      return;
    sawMutation = true;
    if (_contentQuietTimer != null)
      clearTimeout(_contentQuietTimer);
    if (_contentFallbackTimer != null) {
      clearTimeout(_contentFallbackTimer);
      _contentFallbackTimer = null;
    }
    _contentQuietTimer = setTimeout(() => settle("mutation-quiet"), RESTORE_CONTENT_QUIET_MS);
    stampPanelBodyHide();
    Promise.resolve().then(() => (init_main_mirror_drawer(), {})).then((m) => {
      ensureHostContentParkedPublic();
    }).catch(() => {});
  });
  _contentSettleObserver.observe(root, { childList: true, subtree: true });
  _contentFallbackTimer = setTimeout(() => {
    if (!sawMutation)
      settle("fallback");
  }, RESTORE_CONTENT_FALLBACK_MS);
}
function waitForSettle(timeout) {
  return new Promise((resolve) => {
    if (_stopped) {
      resolve();
      return;
    }
    let settled = false;
    let hardTimer = null;
    const settle = () => {
      if (settled)
        return;
      settled = true;
      if (hardTimer != null)
        clearTimeout(hardTimer);
      stopContentSettleWatch();
      resolve();
    };
    startContentSettleWatch(() => settle());
    hardTimer = setTimeout(() => settle(), Math.max(0, timeout));
  });
}
function waitForMainContentSettled(timeoutMs = 1000) {
  return waitForSettle(timeoutMs);
}
function unsuppressAfterTwoPaints() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        unsuppressMainDrawer();
        resolve();
      });
    });
  });
}
function delayMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
async function restoreTab(targetTabId, preferMirror, timeout, opts) {
  if (_stopped)
    return;
  if (!targetTabId) {
    opts?.repark?.();
    await unsuppressAfterTwoPaints();
    return;
  }
  const repark = opts?.repark;
  const isMirrorMode = opts?.isMirrorMode ?? false;
  const deadline = Date.now() + timeout;
  let polls = 0;
  let stable = 0;
  while (!_stopped && Date.now() < deadline) {
    if (isHostPrimaryTabActive(targetTabId)) {
      stable++;
      if (stable >= RESTORE_HOST_STABLE_POLLS)
        break;
    } else {
      stable = 0;
      if (polls % 3 === 0) {
        clickRestoredPrimaryTab(targetTabId, preferMirror);
      }
    }
    if (!isMirrorMode) {
      stampPanelBodyHide();
    }
    repark?.();
    polls++;
    await delayMs(RESTORE_TAB_POLL_MS);
  }
  if (!_stopped) {
    const remaining = Math.max(0, deadline - Date.now());
    await waitForSettle(remaining > 0 ? remaining : RESTORE_CONTENT_FALLBACK_MS);
  }
  if (!isMirrorMode) {
    stampPanelBodyHide();
  }
  repark?.();
  await unsuppressAfterTwoPaints();
}
function clickRestoredPrimaryTab(targetTabId, preferMirror, opts) {
  if (!targetTabId)
    return false;
  const sidebar = document.querySelector('[data-spindle-mount="sidebar"]');
  let tabBtn = sidebar?.querySelector(`button[data-tab-id="${CSS.escape(targetTabId)}"]`);
  if (!tabBtn) {
    tabBtn = sidebar?.querySelector(`button[title="${CSS.escape(targetTabId)}"]`);
  }
  if (!tabBtn && targetTabId.includes(":")) {
    const bare = targetTabId.replace(/:\d+$/, "").split(":").pop();
    if (bare) {
      tabBtn = sidebar?.querySelector(`button[data-tab-id="${CSS.escape(bare)}"]`);
    }
  }
  if (preferMirror || document.documentElement.classList.contains("sidebar-ux-canvas-main-active")) {
    Promise.resolve().then(() => (init_main_tab_pin(), {})).then((m) => {
      const title = tabBtn?.getAttribute("title") || tabBtn?.getAttribute("aria-label") || targetTabId;
      activateMainMirrorFromRestore(tabBtn, title, opts);
    }).catch((err) => {
      dlog(`main-persist restore: activateMainMirrorFromRestore failed: ${err}`);
      if (tabBtn) {
        try {
          tabBtn.click();
        } catch {}
      }
    });
    if (tabBtn || document.querySelector(".sidebar-ux-main-tab-mirror-btn")) {
      return true;
    }
  }
  if (!tabBtn) {
    dlog(`main-persist restore: no button for tabId="${targetTabId}"`);
    return false;
  }
  try {
    tabBtn.click();
    return true;
  } catch (err) {
    dlog(`main-persist restore: tab click threw: ${err}`);
    return false;
  }
}
function scheduleRestoreTabThenUnsuppress(targetTabId, preferMirror, fallbackClickFirstHostTab = false) {
  const run = async () => {
    if (_stopped) {
      unsuppressMainDrawer();
      return;
    }
    let mirrorMod = null;
    let mirrorLoaded = false;
    Promise.resolve().then(() => (init_main_mirror_drawer(), exports_main_mirror_drawer)).then((m) => {
      mirrorMod = m;
      mirrorLoaded = true;
      m.ensureHostContentParkedPublic();
    }).catch(() => {});
    const reparkIfNeeded = () => {
      if (mirrorLoaded && mirrorMod) {
        mirrorMod.ensureHostContentParkedPublic();
      }
    };
    const isMirrorMode = preferMirror || document.documentElement.classList.contains("sidebar-ux-canvas-main-active");
    if (!isMirrorMode) {
      stampPanelBodyHide();
    }
    if (targetTabId) {
      if (!isHostPrimaryTabActive(targetTabId)) {
        clickRestoredPrimaryTab(targetTabId, preferMirror);
      }
    } else if (fallbackClickFirstHostTab) {
      const sidebar = document.querySelector('[data-spindle-mount="sidebar"]');
      const first = sidebar?.querySelector('button[class*="tabBtn"]');
      if (first) {
        try {
          first.click();
        } catch (err) {
          dlog(`main-persist restore: first-tab click threw: ${err}`);
        }
      }
    }
    const timeout = RESTORE_TAB_POLL_MAX * RESTORE_TAB_POLL_MS;
    await restoreTab(targetTabId, preferMirror, timeout, {
      repark: reparkIfNeeded,
      isMirrorMode
    });
    dlog("main-persist restore: unsuppress (host-stable + content settle)");
  };
  if (RESTORE_TAB_CLICK_MS > 0) {
    setTimeout(run, RESTORE_TAB_CLICK_MS);
  } else {
    run();
  }
}
function findDrawerToggleButton(wrapper) {
  const buttons = wrapper.querySelectorAll(":scope > button");
  for (const btn of buttons) {
    if (/drawerTab/i.test(btn.className)) {
      return btn;
    }
  }
  return null;
}
function _initObservers(drawer) {
  let wrapper = drawer;
  const parent = drawer.parentElement;
  if (parent && parent.classList.toString().match(/wrapper/i)) {
    wrapper = parent;
  }
  const grandparent = parent?.parentElement;
  if (grandparent && grandparent.classList.toString().match(/wrapper/i)) {
    wrapper = grandparent;
  }
  _wrapper = wrapper;
  suppressMainDrawer();
  _classObserver = new MutationObserver((mutations) => {
    if (_stopped)
      return;
    for (const m of mutations) {
      if (m.type === "attributes" && m.attributeName === "class") {
        if (wrapper) {
          if (isMainMirrorActive()) {
            dlog("[main-persist] classObserver: shell owns surface — host wrapper class ignored");
            break;
          }
          const isOpen = readWrapperOpen(wrapper);
          enforceExclusionOnOpen("primary");
          setMobileOpenClass("primary", isOpen);
        }
        break;
      }
    }
  });
  _classObserver.observe(wrapper, { attributes: true, attributeFilter: ["class"] });
}
function startMainDrawerPersistence() {
  if (!_stopped)
    return;
  _stopped = false;
  const drawer = getMainDrawer();
  if (!drawer) {
    waitForDrawerDOM({ get value() {
      return _stopped;
    } }, _initObservers);
    return;
  }
  _initObservers(drawer);
}
function ensureRestoredPrimaryTab(targetTabId) {
  if (!targetTabId || _stopped)
    return;
  clickRestoredPrimaryTab(targetTabId, isMainMirrorActive(), { open: false });
}
function restoreMainDrawerFromDom(targetOpen, targetTabId, targetWidthPx, opts) {
  if (_stopped)
    return;
  const restoreOpen = opts?.restoreOpen !== false;
  const restoreWidth = opts?.restoreWidth !== false;
  const drawer = getMainDrawer();
  const wrapper = _wrapper || drawer;
  if (!wrapper) {
    dlog("main-persist restore: no wrapper in DOM, cannot restore");
    unsuppressMainDrawer();
    return;
  }
  const clampedWidth = restoreWidth && typeof targetWidthPx === "number" && targetWidthPx > 0 ? clampSidebarWidth(targetWidthPx) : null;
  const mirrorActive = isMainMirrorActive();
  const isHostMobile = isHostMobileDrawerViewport();
  if (mirrorActive) {
    Promise.resolve().then(() => (init_main_mirror_drawer(), {})).then((m) => {
      if (_stopped) {
        unsuppressMainDrawer();
        return;
      }
      if (clampedWidth !== null && !isMobileViewport()) {
        applyMainMirrorRestoredWidth(clampedWidth);
      }
      if (!restoreOpen) {
        unsuppressMainDrawer();
        return;
      }
      if (targetOpen) {
        openCanvasMainDrawer();
        scheduleRestoreTabThenUnsuppress(targetTabId, true);
      } else {
        closeCanvasMainDrawer();
        unsuppressMainDrawer();
        persistCanvasMainOpenState();
      }
    });
    return;
  }
  if (isHostMobile && drawer) {
    drawer.style.removeProperty("width");
    wrapper.style.removeProperty("--drawer-panel-w");
    if (!isMobileViewport()) {
      wrapper.style.setProperty("--drawer-panel-w", "calc(var(--app-scaled-viewport-width, calc(100vw / var(--lumiverse-ui-scale, 1))) + 1px)", "important");
    }
  }
  if (!restoreOpen) {
    const currentOpen = readWrapperOpen(wrapper);
    if (currentOpen && clampedWidth !== null && drawer && !isHostMobile) {
      if (!isPointerResizeActive()) {
        drawer.style.width = `${clampedWidth}px`;
        wrapper.style.setProperty("--drawer-panel-w", `${clampedWidth}px`, "important");
      }
    }
    unsuppressMainDrawer();
    return;
  }
  const currentOpen = readWrapperOpen(wrapper);
  if (currentOpen === targetOpen) {
    if (targetOpen && clampedWidth !== null && drawer && !isHostMobile) {
      if (!isPointerResizeActive()) {
        drawer.style.width = `${clampedWidth}px`;
        wrapper.style.setProperty("--drawer-panel-w", `${clampedWidth}px`, "important");
      }
    }
    if (targetOpen) {
      scheduleRestoreTabThenUnsuppress(targetTabId, false);
    } else {
      unsuppressMainDrawer();
    }
    return;
  }
  if (targetOpen) {
    if (clampedWidth !== null && drawer && !isHostMobile) {
      if (!isPointerResizeActive()) {
        drawer.style.width = `${clampedWidth}px`;
        wrapper.style.setProperty("--drawer-panel-w", `${clampedWidth}px`, "important");
      }
    }
    scheduleRestoreTabThenUnsuppress(targetTabId, false, true);
  } else {
    const toggleBtn = findDrawerToggleButton(wrapper);
    if (toggleBtn) {
      try {
        toggleBtn.click();
      } catch (err) {
        dlog(`main-persist restore: toggleBtn.click() threw: ${err}`);
      }
    }
    unsuppressMainDrawer();
  }
}
function stopMainDrawerPersistence() {
  if (_stopped)
    return;
  _stopped = true;
  if (_classObserver) {
    _classObserver.disconnect();
    _classObserver = null;
  }
  cleanupDomPoll();
  _revealHolds = 0;
  _secondaryPlacementHolds = 0;
  if (typeof document !== "undefined") {
    document.documentElement.classList.remove(REVEAL_HOLD_CLASS);
    if (_revealInTimer) {
      clearTimeout(_revealInTimer);
      _revealInTimer = null;
    }
    document.documentElement.classList.remove(REVEAL_IN_CLASS);
    document.documentElement.classList.remove(REVEAL_IN_MAIN_HOST_CLASS);
    document.documentElement.classList.remove(SECONDARY_PLACEMENT_HOLD_CLASS);
    if (_secondaryRevealTimer) {
      clearTimeout(_secondaryRevealTimer);
      _secondaryRevealTimer = null;
    }
    document.documentElement.classList.remove(SECONDARY_REVEAL_IN_CLASS);
  }
  unsuppressMainDrawer();
  document.getElementById(RESTORE_GUARD_STYLE_ID)?.remove();
  _wrapper = null;
}
var UNSUPPRESS_TIMEOUT_MS = 3000, RESTORE_TAB_CLICK_MS = 0, RESTORE_PENDING_CLASS = "sidebar-ux-main-restore-pending", RESTORE_GUARD_STYLE_ID = "sidebar-ux-main-restore-guard", REVEAL_HOLD_CLASS = "sidebar-ux-main-reveal-hold", REVEAL_IN_CLASS = "sidebar-ux-main-reveal-in", REVEAL_IN_MAIN_HOST_CLASS = "sidebar-ux-main-reveal-in-host", REVEAL_IN_MS = 180, _revealHolds = 0, _revealInTimer = null, SECONDARY_PLACEMENT_HOLD_CLASS = "sidebar-ux-secondary-placement-hold", SECONDARY_REVEAL_IN_CLASS = "sidebar-ux-secondary-reveal-in", _secondaryPlacementHolds = 0, _secondaryRevealTimer = null, RESTORE_HOST_STABLE_POLLS = 2, RESTORE_CONTENT_QUIET_MS = 40, RESTORE_CONTENT_FALLBACK_MS = 50, _wrapper = null, _classObserver = null, _stopped = true, _unsuppressTimer = null, _panelHideObserver = null, _panelHideRaf = null, _contentSettleObserver = null, _contentQuietTimer = null, _contentFallbackTimer = null, PANEL_BODY_HIDE_SELECTOR, RESTORE_TAB_POLL_MAX = 50, RESTORE_TAB_POLL_MS = 16;
var init_main_persist = __esm(() => {
  init_log();
  init_handles();
  init_mobile_exclusion();
  init_persist_polling();
  init_main_mirror_drawer();
  init_persist_polling();
  PANEL_BODY_HIDE_SELECTOR = '[class*="_panelContent_"],' + "[data-canvas-main-panel-content]," + ".sidebar-ux-main-mirror-wrapper .sidebar-ux-panel-content," + ".sidebar-ux-main-mirror-wrapper .sidebar-ux-panel-content > *";
});

// src/sidebar/mobile-exclusion.ts
function syncCssVarToDrawerWidth() {
  const el = document.documentElement;
  if (isMobileViewport()) {
    const current = parseFloat(el.style.getPropertyValue(SECONDARY_WIDTH_VAR));
    if (isFinite(current) && _desktopCssVarValue === null) {
      _desktopCssVarValue = current;
    }
    const drawer = getSecondaryDrawer();
    const measured = drawer?.offsetWidth ?? 0;
    if (measured > 0) {
      el.style.setProperty(SECONDARY_WIDTH_VAR, `${measured}px`);
    } else {
      const uiScale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--lumiverse-ui-scale")) || 1;
      el.style.setProperty(SECONDARY_WIDTH_VAR, `${Math.round(window.innerWidth / uiScale)}px`);
    }
  } else {
    if (_desktopCssVarValue !== null) {
      el.style.setProperty(SECONDARY_WIDTH_VAR, `${_desktopCssVarValue}px`);
      _desktopCssVarValue = null;
    } else {
      el.style.removeProperty(SECONDARY_WIDTH_VAR);
    }
  }
}
function isMobileViewport() {
  return window.matchMedia("(max-width: 600px)").matches;
}
function isHostMobileDrawerViewport() {
  if (isMobileViewport())
    return true;
  return window.matchMedia("(pointer: coarse)").matches;
}
function syncHostMainDrawerToMobileWidth() {
  const wrapper = getMainWrapper();
  const drawer = getMainDrawer();
  if (!wrapper || !drawer)
    return;
  if (isMobileViewport()) {
    drawer.style.removeProperty("width");
    wrapper.style.removeProperty("--drawer-panel-w");
  } else if (window.matchMedia("(pointer: coarse)").matches) {
    const fullWidth = "calc(var(--app-scaled-viewport-width, calc(100vw / var(--lumiverse-ui-scale, 1))) + 1px)";
    drawer.style.removeProperty("width");
    wrapper.style.setProperty("--drawer-panel-w", fullWidth, "important");
  } else {
    const current = wrapper.style.getPropertyValue("--drawer-panel-w");
    if (current && current.includes("app-scaled-viewport-width")) {
      wrapper.style.removeProperty("--drawer-panel-w");
    }
  }
}
function _logDiag(event) {
  const now = Date.now();
  if (now - _lastDiagLog < DIAG_THROTTLE_MS)
    return;
  _lastDiagLog = now;
  dlog(`mobile-exclusion ${event} | innerWidth=${window.innerWidth} ` + `isMobile=${isMobileViewport()} ` + `sidebarOpen=${isSecondarySidebarOpen()} ` + `cssVar=${document.documentElement.style.getPropertyValue(SECONDARY_WIDTH_VAR)} ` + `transform=${getSecondaryWrapper()?.style.transform ?? "null"}`);
}
function setMobileOpenClass(which, open) {
  if (!isMobileViewport()) {
    document.body.classList.remove(BODY_CLASS_PRIMARY, BODY_CLASS_SECONDARY);
    return;
  }
  if (open) {
    document.body.classList.add(which === "primary" ? BODY_CLASS_PRIMARY : BODY_CLASS_SECONDARY);
  } else {
    document.body.classList.remove(which === "primary" ? BODY_CLASS_PRIMARY : BODY_CLASS_SECONDARY);
  }
}
function _closeMainDrawer() {
  Promise.resolve().then(() => (init_main_mirror_drawer(), {})).then((m) => {
    if (isMainMirrorActive()) {
      closeCanvasMainDrawer();
      return;
    }
    const wrapper = getMainWrapper();
    if (!wrapper)
      return;
    if (!wrapper.classList.toString().includes("wrapperOpen"))
      return;
    const btn = findDrawerToggleButton(wrapper);
    if (btn) {
      try {
        btn.click();
      } catch {}
    }
  }).catch(() => {});
}
function enforceExclusionOnOpen(which) {
  if (!isMobileViewport())
    return;
  if (which === "secondary") {
    _closeMainDrawer();
  } else {
    syncCssVarToDrawerWidth();
    if (isSecondarySidebarOpen()) {
      closeSecondarySidebar({ silent: true });
    }
  }
}
function startMobileExclusion(onViewportChange) {
  _mediaQuery3 = window.matchMedia("(max-width: 600px)");
  onViewportChange?.(_mediaQuery3.matches);
  function _updateDrawerWidth() {
    const wrapper = getSecondaryWrapper();
    if (wrapper)
      cancelWrapperAnimation(wrapper);
    const drawer = wrapper?.querySelector(".sidebar-ux-drawer");
    if (!drawer)
      return;
    if (isMobileViewport()) {
      drawer.style.width = "calc(var(--app-scaled-viewport-width, calc(100vw / var(--lumiverse-ui-scale, 1))) + 1px)";
    } else {
      drawer.style.width = `var(${SECONDARY_WIDTH_VAR}, 420px)`;
    }
    syncCssVarToDrawerWidth();
    if (wrapper) {
      const closedPx = getClosedTransformPx();
      wrapper.style.transform = isSecondarySidebarOpen() ? "translateX(0)" : `translateX(${closedPx}px)`;
    }
    syncHostMainDrawerToMobileWidth();
  }
  _onMediaChange3 = (e) => {
    onViewportChange?.(e.matches);
    Promise.resolve().then(() => (init_main_mirror_drawer(), {})).then((m) => syncMainMirrorToViewport()).catch(() => {});
    if (e.matches) {
      _updateDrawerWidth();
      if (isSecondarySidebarOpen()) {
        closeSecondarySidebar({ silent: true });
        setMobileOpenClass("secondary", false);
      }
      Promise.resolve().then(() => (init_main_mirror_drawer(), {})).then((m) => {
        if (isMainMirrorActive()) {
          setMobileOpenClass("primary", isCanvasMainOpen());
          return;
        }
        const wrapper = getMainWrapper();
        if (wrapper) {
          setMobileOpenClass("primary", wrapper.classList.toString().includes("wrapperOpen"));
        }
      }).catch(() => {});
      Promise.resolve().then(() => (init_tab_position(), {})).then((m) => reconcileTabListPin());
      Promise.resolve().then(() => (init_main_tab_pin(), {})).then((m) => reconcileMainTabListPin());
    } else {
      _updateDrawerWidth();
      document.body.classList.remove(BODY_CLASS_PRIMARY, BODY_CLASS_SECONDARY);
      Promise.resolve().then(() => (init_tab_position(), {})).then((m) => reconcileTabListPin());
      Promise.resolve().then(() => (init_main_tab_pin(), {})).then((m) => reconcileMainTabListPin());
    }
    Promise.resolve().then(() => (init_drawer_location(), {})).then((m) => reconcileDrawerLocation()).catch(() => {});
    Promise.resolve().then(() => (init_tab_list_dnd(), {})).then((m) => invalidateDndGeometry()).catch(() => {});
    Promise.resolve().then(() => (init_buttons(), {})).then((m) => updateDrawerTabVisibility());
    Promise.resolve().then(() => (init_main_mirror_drawer(), {})).then((m) => updateMainMirrorDrawerTabVisibility());
    Promise.resolve().then(() => (init_os_mode(), {})).then((m) => syncOsMobileDrawerMode()).catch(() => {});
    Promise.resolve().then(() => (init_state(), {})).then((m) => refreshSettingsPanel()).catch(() => {});
  };
  _mediaQuery3.addEventListener("change", _onMediaChange3);
  const _onResize = () => {
    syncHostMainDrawerToMobileWidth();
    Promise.resolve().then(() => (init_main_mirror_drawer(), {})).then((m) => syncMainMirrorToViewport()).catch(() => {});
    if (!isMobileViewport())
      return;
    if (_resizeRafId !== null)
      return;
    _resizeRafId = requestAnimationFrame(() => {
      _resizeRafId = null;
      _logDiag("resize-tick");
      _updateDrawerWidth();
    });
  };
  window.addEventListener("resize", _onResize);
  syncHostMainDrawerToMobileWidth();
  if (isMobileViewport()) {
    _updateDrawerWidth();
  }
  Promise.resolve().then(() => (init_main_mirror_drawer(), {})).then((m) => syncMainMirrorToViewport()).catch(() => {});
  if (isMobileViewport() && isSecondarySidebarOpen()) {
    closeSecondarySidebar({ silent: true });
    setMobileOpenClass("secondary", false);
  }
  Promise.resolve().then(() => (init_main_mirror_drawer(), {})).then((m) => {
    if (isMainMirrorActive()) {
      setMobileOpenClass("primary", isCanvasMainOpen());
      return;
    }
    const wrapper = getMainWrapper();
    if (wrapper) {
      setMobileOpenClass("primary", wrapper.classList.toString().includes("wrapperOpen"));
    }
  }).catch(() => {});
  return () => {
    if (_resizeRafId !== null) {
      cancelAnimationFrame(_resizeRafId);
      _resizeRafId = null;
    }
    window.removeEventListener("resize", _onResize);
    if (_mediaQuery3 && _onMediaChange3) {
      _mediaQuery3.removeEventListener("change", _onMediaChange3);
    }
    _mediaQuery3 = null;
    _onMediaChange3 = null;
    document.getElementById("canvas-ux-secondary-mobile")?.remove();
    document.body.classList.remove(BODY_CLASS_PRIMARY, BODY_CLASS_SECONDARY);
  };
}
var _desktopCssVarValue = null, _resizeRafId = null, _lastDiagLog = 0, DIAG_THROTTLE_MS = 500, BODY_CLASS_PRIMARY = "canvas-ux-mobile-primary-open", BODY_CLASS_SECONDARY = "canvas-ux-mobile-secondary-open", _mediaQuery3 = null, _onMediaChange3 = null;
var init_mobile_exclusion = __esm(() => {
  init_log();
  init_main_persist();
  init_secondary();
  init_animation();
});

// src/tabs/activation-handoff.ts
var init_activation_handoff = __esm(() => {
  init_log();
});

// src/tabs/assignment.ts
function _resolvedKey(liveId) {
  const host = getHost();
  if (host) {
    const key = host.findKey(liveId);
    if (key)
      return key;
  }
  const stripped = stripTabIdSuffix(liveId);
  if (!stripped.includes(":"))
    return `builtin:${stripped}`;
  return null;
}
function _readFromModel() {
  const model = getModel();
  if (!model)
    return null;
  const out = new Map;
  for (const key of model.primary)
    out.set(key, "primary");
  for (const key of model.secondary)
    out.set(key, "secondary");
  return out;
}
function getTabAssignments() {
  const fromModel = _readFromModel();
  if (fromModel)
    return fromModel;
  return _tabAssignments;
}
function clearTabAssignments() {
  _tabAssignments.clear();
}
function hasSecondaryAssignedTabs() {
  const fromModel = _readFromModel();
  if (fromModel) {
    for (const side of fromModel.values()) {
      if (side === "secondary")
        return true;
    }
    return false;
  }
  for (const side of _tabAssignments.values()) {
    if (side === "secondary")
      return true;
  }
  return false;
}
function setTabAssignment(tabId, panelId) {
  if (getModel())
    return;
  _tabAssignments.set(tabId, panelId);
}
function deleteTabAssignment(tabId) {
  if (getModel())
    return;
  _tabAssignments.delete(tabId);
}
function getTabSidebar(tabId) {
  const fromModel = _readFromModel();
  if (fromModel) {
    if (fromModel.has(tabId))
      return fromModel.get(tabId);
    const key = _resolvedKey(tabId);
    if (key && fromModel.has(key))
      return fromModel.get(key);
  }
  return _tabAssignments.get(tabId) || "primary";
}
function getLiveIdAssignments(tabs = drawerObserver.getAllTabs()) {
  const fromModel = _readFromModel();
  if (!fromModel)
    return _tabAssignments;
  const out = new Map;
  for (const [key, side] of fromModel) {
    const liveId = liveIdForFacadeKey(key, tabs);
    out.set(liveId ?? key, side);
  }
  return out;
}
function getLiveIdAssignmentEntries(tabs = drawerObserver.getAllTabs()) {
  const fromModel = _readFromModel();
  if (!fromModel)
    return [];
  const out = [];
  for (const [key, side] of fromModel) {
    const liveId = liveIdForFacadeKey(key, tabs);
    out.push({ key, liveId: liveId ?? key, side });
  }
  return out;
}
async function ensureBuiltInTabActiveInMain(tabId, h = {}) {
  const _isActive = h.isTabActiveInMainDrawer ?? isTabActiveInMainDrawer;
  const _findBtn = h.findMainTabButton ?? findMainTabButton;
  const _isMobile = h.isMobileViewport ?? isMobileViewport;
  const _getRoot = h.getBuiltInTabRoot ?? (() => {
    return;
  });
  const _dlog = h.dlog ?? (() => {});
  _dlog(`[canvas-debug] ENSURE_ACTIVE_BEGIN tab=${tabId} isActive=${_isActive(tabId)} mobile=${_isMobile()}`);
  const _isActiveResult = _isActive(tabId);
  if (_isActiveResult)
    return;
  const _isMobileResult = _isMobile();
  if (_isMobileResult) {
    _dlog(`[tabmove] ensure-active: mobile, skipping pre-activation for "${tabId}"`);
    return;
  }
  const btn = _findBtn(tabId);
  if (!btn) {
    _dlog(`[tabmove] ensure-active: main button-not-found for "${tabId}", ` + `relying on host lazy-mount`);
    return;
  }
  _dlog(`[canvas-debug] ENSURE_ACTIVE_CLICK tab=${tabId}`);
  btn.click();
  await new Promise((r) => requestAnimationFrame(() => r()));
  const root = _getRoot(tabId);
  _dlog(`[canvas-debug] ENSURE_ACTIVE_DONE tab=${tabId} rootAfter=${root?.tagName ?? "null"}`);
  if (!root) {
    _dlog(`[tabmove] ensure-active: post-click root still null for "${tabId}"; ` + `move will fall through to host lazy-mount`);
  }
}
var _tabAssignments;
var init_assignment = __esm(() => {
  init_log();
  init_mobile_exclusion();
  init_state();
  init_secondary();
  init_buttons();
  init_activation_handoff();
  init_active_tab();
  init_dispatch();
  init_drawer_observer();
  init_secondary();
  _tabAssignments = new Map;
});

// src/sidebar/cleanup.ts
function registerCleanup(fn) {
  _cleanupFns.push(fn);
}
function cleanupAll() {
  for (const fn of _cleanupFns) {
    try {
      fn();
    } catch (err) {
      dwarn("Cleanup error:", err);
    }
  }
  _cleanupFns.length = 0;
  try {
    clearTabAssignments();
  } catch (err) {
    dwarn("clearTabAssignments error:", err);
  }
}
var _cleanupFns;
var init_cleanup = __esm(() => {
  init_log();
  init_assignment();
  _cleanupFns = [];
});

// src/sidebar/drawer-observer.ts
function parseExtensionId(tabId, existingId, isExtensionBtn) {
  const parts = tabId.split(":");
  return existingId ? parts[1] || "unknown" : isExtensionBtn ? parts[1] || "unknown" : "";
}
function keyForTabShape(tabId, extensionId, title) {
  const extId = extensionId && extensionId !== "unknown" ? extensionId : "";
  if (!extId && !tabId.includes(":"))
    return builtinKey(tabId);
  return extensionKey(extId || "unknown", title);
}

class DrawerObserver {
  observer = null;
  tabs = new Map;
  tabHandlers = [];
  unregHandlers = [];
  revision = 0;
  started = false;
  start() {
    if (this.started)
      return;
    const sidebar = getMainSidebar();
    if (!sidebar) {
      console.warn("[DrawerObserver] main sidebar not found");
      return;
    }
    this.started = true;
    this.scanExistingTabs(sidebar);
    this.observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "attributes") {
          const target = mutation.target;
          if (target instanceof HTMLElement)
            this.registerTab(target);
          continue;
        }
        for (const node of mutation.addedNodes ?? []) {
          if (node instanceof HTMLElement)
            this.handleAddedNode(node);
        }
      }
      this.scanExistingTabs(sidebar);
      this.removeDetachedTabs();
      this.revision++;
    });
    this.observer.observe(sidebar, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-tab-id", "title", "class"]
    });
    this.scanExistingTabs(sidebar);
    registerCleanup(() => this.stop());
    const stale = Array.from(this.tabs.entries()).filter(([, t]) => t.extensionId === "unknown" && !t.key.startsWith("builtin:"));
    if (stale.length > 0) {
      dlog("[DrawerObserver] post-start scan: extension entries still title-keyed", {
        stale: stale.map(([id, t]) => ({ id, key: t.key, title: t.title }))
      });
    }
  }
  stop() {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    this.tabs.clear();
    this.started = false;
    this.revision++;
  }
  onTabRegistered(handler) {
    this.tabHandlers.push(handler);
    return () => {
      const idx = this.tabHandlers.indexOf(handler);
      if (idx >= 0)
        this.tabHandlers.splice(idx, 1);
    };
  }
  onTabUnregistered(handler) {
    this.unregHandlers.push(handler);
    return () => {
      const idx = this.unregHandlers.indexOf(handler);
      if (idx >= 0)
        this.unregHandlers.splice(idx, 1);
    };
  }
  getTab(tabId) {
    return this.tabs.get(tabId) || null;
  }
  getAllTabs() {
    return Array.from(this.tabs.values()).sort((a, b) => {
      if (typeof a.button.compareDocumentPosition !== "function")
        return 0;
      const relation = a.button.compareDocumentPosition(b.button);
      return relation & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
  }
  getSnapshot() {
    const tabs = this.getAllTabs();
    return {
      status: !this.started ? "empty" : tabs.length === 0 ? "partial" : "ready",
      revision: this.revision,
      tabs
    };
  }
  scanExistingTabs(sidebar) {
    const buttons = sidebar.querySelectorAll('[data-tab-id], button[class*="tabBtnExtension"]');
    for (const btn of buttons) {
      if (btn instanceof HTMLElement) {
        this.registerTab(btn);
      }
    }
  }
  removeDetachedTabs() {
    for (const [tabId, tab] of this.tabs) {
      if (tab.button.isConnected === false) {
        let moved = null;
        if (typeof document !== "undefined") {
          try {
            moved = document.querySelector(`[data-canvas-moved="${CSS.escape(tabId)}"]`);
          } catch {
            moved = null;
          }
        }
        if (moved)
          continue;
        this.tabs.delete(tabId);
        for (const h of this.unregHandlers)
          h(tabId);
      }
    }
  }
  handleAddedNode(node) {
    if (node.hasAttribute?.("data-tab-id") || String(node.className || "").includes("tabBtnExtension")) {
      this.registerTab(node);
    }
    const buttons = node.querySelectorAll?.('[data-tab-id], button[class*="tabBtnExtension"]');
    if (buttons) {
      for (const btn of buttons) {
        if (btn instanceof HTMLElement) {
          this.registerTab(btn);
        }
      }
    }
  }
  handleRemovedNode(node) {
    if (node instanceof HTMLElement && node.hasAttribute?.("data-tab-id")) {
      const tabId = node.getAttribute("data-tab-id") || "";
      if (this.tabs.has(tabId)) {
        this.tabs.delete(tabId);
        for (const h of this.unregHandlers)
          h(tabId);
      }
    }
    const buttons = node.querySelectorAll?.("[data-tab-id]");
    if (buttons) {
      for (const btn of buttons) {
        if (btn instanceof HTMLElement) {
          const tabId = btn.getAttribute("data-tab-id") || "";
          if (this.tabs.has(tabId)) {
            this.tabs.delete(tabId);
            for (const h of this.unregHandlers)
              h(tabId);
          }
        }
      }
    }
  }
  entryForButton(button) {
    for (const tab of this.tabs.values()) {
      if (tab.button === button)
        return tab;
    }
    return null;
  }
  registerTab(button) {
    const existingId = button.getAttribute("data-tab-id") || "";
    const isExtensionBtn = String(button.className || "").includes("tabBtnExtension");
    if (!existingId && !isExtensionBtn)
      return;
    const tabId = existingId || button.getAttribute("title") || button.getAttribute("aria-label") || "";
    if (!tabId)
      return;
    const existing = this.entryForButton(button);
    if (existing) {
      this.updateEntry(existing, button, tabId, existingId, isExtensionBtn);
      return;
    }
    if (this.tabs.has(tabId))
      return;
    const title = button.getAttribute("title") || button.textContent?.trim() || tabId;
    const tab = {
      tabId,
      button,
      extensionId: parseExtensionId(tabId, existingId, isExtensionBtn),
      title,
      key: this.freezeKey(tabId, isExtensionBtn, title),
      titles: new Set([title])
    };
    this.tabs.set(tabId, tab);
    for (const h of this.tabHandlers)
      h(tab);
  }
  updateEntry(entry, button, tabId, existingId, isExtensionBtn) {
    const title = button.getAttribute("title") || button.textContent?.trim() || tabId;
    const nextExtensionId = parseExtensionId(tabId, existingId, isExtensionBtn);
    if (entry.tabId === tabId && entry.title === title && entry.extensionId === nextExtensionId) {
      return;
    }
    if (entry.tabId !== tabId) {
      dlog("[DrawerObserver] entry address upgraded", {
        from: entry.tabId,
        to: tabId,
        extFrom: entry.extensionId,
        extTo: nextExtensionId
      });
    }
    entry.tabId = tabId;
    entry.title = title;
    entry.extensionId = nextExtensionId;
    if (!entry.titles.has(title)) {
      entry.titles = new Set(entry.titles).add(title);
    }
    for (const [key, tab] of this.tabs) {
      if (tab === entry) {
        if (key !== tabId) {
          this.tabs.delete(key);
          this.tabs.set(tabId, entry);
        }
        break;
      }
    }
  }
  freezeKey(tabId, isExtensionBtn, title) {
    if (!isExtensionBtn && !tabId.includes(":"))
      return builtinKey(tabId);
    const extensionId = tabId.split(":")[1] || "unknown";
    const base = extensionKey(extensionId || "unknown", title);
    if (!this.hasKey(base))
      return base;
    let n = 2;
    while (this.hasKey(`${base}@${n}`))
      n++;
    return `${base}@${n}`;
  }
  hasKey(key) {
    for (const tab of this.tabs.values()) {
      if (tab.key === key)
        return true;
    }
    return false;
  }
}
var drawerObserver;
var init_drawer_observer = __esm(() => {
  init_cleanup();
  init_log();
  drawerObserver = new DrawerObserver;
});

// src/store/index.ts
var exports_store = {};
__export(exports_store, {
  __setDrawerTabsForTest: () => __setDrawerTabsForTest,
  __setStoreSnapshotForTest: () => __setStoreSnapshotForTest,
  asDrawerStore: () => asDrawerStore,
  callHostStoreAction: () => callHostStoreAction,
  findHostStoreApi: () => findHostStoreApi,
  findStoreData: () => findStoreData,
  getActiveModal: () => getActiveModal,
  getDrawerTabs: () => getDrawerTabs,
  getHostStoreTabs: () => getHostStoreTabs,
  getMainDrawerSide: () => getMainDrawerSide,
  getMainDrawerSideOverride: () => getMainDrawerSideOverride,
  getStoreSnapshot: () => getStoreSnapshot,
  isMainDrawerOpen: () => isMainDrawerOpen,
  setMainDrawerSideOverride: () => setMainDrawerSideOverride
});
function asDrawerStore(store) {
  return store;
}
function getActiveModal(force = false) {
  if (force)
    findStoreData(true);
  else
    findStoreData();
  const store = _storeSnapshotCache;
  if (!store)
    return null;
  const v = store["activeModal"];
  if (typeof v === "string")
    return v;
  return null;
}
function scanForStoreData(fiber, depth, maxDepth, visited, force) {
  if (!fiber || depth > maxDepth || visited.has(fiber))
    return;
  visited.add(fiber);
  let hook = fiber.memoizedState;
  let hookIdx = 0;
  while (hook && hookIdx < 30) {
    const state = hook.memoizedState;
    if ((force || !_drawerTabsCache) && Array.isArray(state) && state.length > 0 && state[0] && typeof state[0] === "object") {
      const firstKeys = Object.keys(state[0]);
      if (firstKeys.includes("id") && firstKeys.includes("title") && firstKeys.includes("root") && firstKeys.includes("badge") && !firstKeys.includes("edge") && !firstKeys.includes("x")) {
        _drawerTabsCache = state;
      }
    }
    if ((force || !_storeSnapshotCache) && state && typeof state === "object" && !Array.isArray(state)) {
      const keys = Object.keys(state);
      if (keys.includes("drawerOpen") || keys.includes("drawerTabs")) {
        _storeSnapshotCache = state;
      }
    }
    if (!force && _drawerTabsCache && _storeSnapshotCache) {
      _cacheTimestamp2 = Date.now();
      return;
    }
    hook = hook.next;
    hookIdx++;
  }
  scanForStoreData(fiber.child, depth + 1, maxDepth, visited, force);
  scanForStoreData(fiber.sibling, depth, maxDepth, visited, force);
}
function findStoreData(force = false) {
  const now = Date.now();
  if (!force && _drawerTabsCache && _storeSnapshotCache && now - _cacheTimestamp2 < CACHE_TTL_MS2)
    return;
  if (typeof document === "undefined")
    return;
  const sidebar = getMainSidebar();
  if (!sidebar)
    return;
  const rootFiber = getFiberFromElement(sidebar);
  if (!rootFiber)
    return;
  let fiber = rootFiber;
  const ancestors = [];
  while (fiber) {
    ancestors.push(fiber);
    fiber = fiber.return;
  }
  if (force) {
    const visited = new Set;
    for (let i = ancestors.length - 1;i >= Math.max(0, ancestors.length - 5); i--) {
      scanForStoreData(ancestors[i], 0, 30, visited, true);
    }
    _cacheTimestamp2 = Date.now();
    return;
  }
  const visited = new Set;
  for (let i = ancestors.length - 1;i >= Math.max(0, ancestors.length - 5); i--) {
    scanForStoreData(ancestors[i], 0, 30, visited, false);
    if (_drawerTabsCache && _storeSnapshotCache) {
      _cacheTimestamp2 = Date.now();
      break;
    }
  }
}
function getDrawerTabs() {
  if (_testDrawerTabsOverride && _drawerTabsCache)
    return _drawerTabsCache;
  const observed = drawerObserver.getAllTabs();
  if (observed.length > 0) {
    return observed.map((tab) => ({
      id: tab.tabId,
      title: tab.title,
      root: tab.button,
      iconSvg: "",
      extensionId: tab.extensionId === "unknown" ? "" : tab.extensionId
    }));
  }
  findStoreData();
  if (_drawerTabsCache)
    return _drawerTabsCache;
  dlog("getDrawerTabs: no host inventory available");
  return [];
}
function getHostStoreTabs() {
  try {
    const liveTabs = findHostStoreApi()?.getState?.()?.drawerTabs;
    if (Array.isArray(liveTabs))
      return liveTabs;
  } catch {}
  findStoreData(true);
  return _drawerTabsCache ? [..._drawerTabsCache] : [];
}
function getStoreSnapshot() {
  findStoreData();
  return _storeSnapshotCache;
}
function looksLikeStoreApi(v) {
  if (!v || typeof v !== "object" && typeof v !== "function")
    return false;
  const rec = v;
  return typeof rec.getState === "function" && typeof rec.setState === "function";
}
function findStoreApiIn(value, depth) {
  if (depth < 0 || value == null)
    return null;
  const t = typeof value;
  if (t !== "object" && t !== "function")
    return null;
  if (looksLikeStoreApi(value))
    return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = findStoreApiIn(item, depth - 1);
      if (hit)
        return hit;
    }
  }
  return null;
}
function scanFiberForStoreApi(fiber, depth, maxDepth, visited) {
  if (!fiber || depth > maxDepth || visited.has(fiber))
    return null;
  visited.add(fiber);
  let hook = fiber.memoizedState;
  let hookIdx = 0;
  while (hook && hookIdx < 60) {
    const hit = findStoreApiIn(hook.memoizedState, 3);
    if (hit) {
      try {
        const state = hit.getState?.();
        if (state && typeof state === "object" && (("unregisterContainer" in state) || ("drawerTabs" in state))) {
          return hit;
        }
      } catch {}
    }
    hook = hook.next;
    hookIdx++;
  }
  return scanFiberForStoreApi(fiber.child, depth + 1, maxDepth, visited) ?? scanFiberForStoreApi(fiber.sibling, depth, maxDepth, visited);
}
function findHostStoreApi() {
  if (typeof document === "undefined")
    return null;
  const anchors = [];
  try {
    anchors.push(getMainSidebar(), document.getElementById?.("root") ?? null, document.getElementById?.("app") ?? null, document.body ?? null);
  } catch {}
  for (const el of anchors) {
    if (!el)
      continue;
    const fiber = getFiberFromElement(el);
    if (!fiber)
      continue;
    let root = fiber;
    while (root?.return)
      root = root.return;
    const hit = scanFiberForStoreApi(root, 0, 90, new Set);
    if (hit)
      return hit;
  }
  return null;
}
function callHostStoreAction(name, ...args) {
  const api = findHostStoreApi();
  if (api?.getState) {
    try {
      const state = api.getState();
      const fn = state?.[name];
      if (typeof fn === "function") {
        fn.apply(state, args);
        return true;
      }
    } catch {}
  }
  findStoreData(true);
  const snapFn = _storeSnapshotCache?.[name];
  if (typeof snapFn !== "function")
    return false;
  try {
    snapFn(...args);
    return true;
  } catch {
    return false;
  }
}
function isMainDrawerOpen() {
  const wrapper = getMainWrapper();
  if (wrapper) {
    return wrapper.classList.toString().includes("wrapperOpen");
  }
  const store = getStoreSnapshot();
  if (store) {
    const snapshot = asDrawerStore(store);
    if (typeof snapshot.drawerOpen === "boolean") {
      return snapshot.drawerOpen;
    }
  }
  return false;
}
function setMainDrawerSideOverride(side) {
  _mainDrawerSideOverride = side;
}
function getMainDrawerSideOverride() {
  return _mainDrawerSideOverride;
}
function getMainDrawerSide() {
  if (_mainDrawerSideOverride === "left" || _mainDrawerSideOverride === "right") {
    return _mainDrawerSideOverride;
  }
  const wrapper = getMainWrapper();
  if (wrapper) {
    return wrapper.classList.toString().includes("wrapperLeft") ? "left" : "right";
  }
  const store = getStoreSnapshot();
  if (store) {
    const snapshot = asDrawerStore(store);
    if (snapshot.drawerSettings) {
      return snapshot.drawerSettings.side || "right";
    }
  }
  return "right";
}
function __setStoreSnapshotForTest(snap, timestamp = Date.now()) {
  _storeSnapshotCache = snap;
  _cacheTimestamp2 = timestamp;
}
function __setDrawerTabsForTest(tabs) {
  _drawerTabsCache = tabs;
  _testDrawerTabsOverride = tabs !== null;
  _cacheTimestamp2 = Date.now();
}
var _drawerTabsCache = null, _testDrawerTabsOverride = false, _storeSnapshotCache = null, _cacheTimestamp2 = 0, CACHE_TTL_MS2 = 3000, _mainDrawerSideOverride = null;
var init_store = __esm(() => {
  init_fiber();
  init_log();
  init_drawer_observer();
});

// src/os/panel-chrome.ts
function minimizeButtonHtml() {
  return `<button type="button" aria-label="Minimize" title="Minimize" ${MINIMIZE_ATTR}="1" style="width:32px;height:32px;flex-shrink:0;background:transparent;border:none;border-radius:8px;color:var(--lumiverse-text-muted);cursor:pointer;padding:0;display:flex;align-items:center;justify-content:center;transition:background 0.15s ease, color 0.15s ease;"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14"/></svg></button>`;
}
function resolveHeaderSurface(side) {
  const wrapper = side === "primary" ? getMainMirrorWrapper() : getSecondaryWrapper();
  const header = wrapper?.querySelector(".sidebar-ux-panel-header");
  if (!header || !header.isConnected)
    return null;
  const closeBtn = header.querySelector(".sidebar-ux-close-btn");
  const actions = header.querySelector(`.${HEADER_ACTIONS_CLASS}`);
  if (!closeBtn || !actions)
    return null;
  return { header, closeBtn, actions };
}
function setHeaderHidden(el, hidden) {
  if (hidden)
    el.setAttribute(HIDDEN_ATTR, "1");
  else
    el.removeAttribute(HIDDEN_ATTR);
}
function clearTitle(header) {
  const title = header.querySelector(".sidebar-ux-panel-title");
  if (title)
    title.textContent = "";
}
function whenPanelParkingReady(side, apply) {
  const wrapper = side === "primary" ? getMainMirrorWrapper() : getSecondaryWrapper();
  if (!wrapper) {
    apply();
    return;
  }
  const check = () => {
    if (isPanelAnimating(wrapper))
      whenPanelMotionSettles(wrapper, apply);
    else
      apply();
  };
  if (typeof requestAnimationFrame === "function")
    requestAnimationFrame(check);
  else
    check();
}
function applyNoActiveParking(side) {
  if (!_active4 || !isOsModeEnabled())
    return;
  if (getDisplayedLiveId(side))
    return;
  if (side === "primary")
    setCanvasMainNoActive(true);
  const surface = resolveHeaderSurface(side);
  if (!surface)
    return;
  if (side === "secondary")
    clearTitle(surface.header);
  setHeaderHidden(surface.closeBtn, true);
  const minBtn = surface.actions.querySelector(`button[${MINIMIZE_ATTR}]`);
  if (minBtn)
    setHeaderHidden(minBtn, true);
}
function ensureChromeForSide(side) {
  const surface = resolveHeaderSurface(side);
  if (!surface)
    return;
  ensureHeaderObserved(surface.header);
  const displayed = getDisplayedLiveId(side);
  if (displayed) {
    if (side === "primary")
      setCanvasMainNoActive(false);
    setHeaderHidden(surface.closeBtn, false);
  } else {
    whenPanelParkingReady(side, () => applyNoActiveParking(side));
  }
  const showMinimize = displayed && !!getSettings().osWindowControls;
  let minBtn = surface.actions.querySelector(`button[${MINIMIZE_ATTR}]`);
  if (showMinimize && !minBtn) {
    const template = document.createElement("template");
    template.innerHTML = minimizeButtonHtml().trim();
    minBtn = template.content.firstElementChild;
    surface.actions.insertBefore(minBtn, surface.closeBtn);
    minBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const liveId = getDisplayedLiveId(side);
      if (!liveId)
        return;
      minimizeWindowByLiveId(liveId, side);
    });
    dlog("[os] header chrome: minimize button injected", { side });
  }
  if (!getSettings().osWindowControls && minBtn) {
    minBtn.remove();
    minBtn = null;
  }
  if (minBtn && displayed)
    setHeaderHidden(minBtn, false);
}
function resolveClosedLiveIds() {
  const host = getHost();
  const model = getModel();
  if (!host || !model)
    return new Set;
  const out = new Set;
  for (const key of model.closed) {
    const liveId = host.resolve(key);
    if (liveId)
      out.add(liveId);
  }
  return out;
}
function reapplyOsClosedVisibility() {
  if (!isOsModeEnabled())
    return;
  try {
    closedLiveIdsCache = resolveClosedLiveIds();
    applyHiddenTabIdsToSecondary(new Set(mergeHiddenTabIdLists(getHostDrawerSettings()?.hiddenTabIds, [...getCanvasHiddenTabIds(), ...closedLiveIdsCache])));
  } catch (err) {
    dwarn("[os] reapply closed visibility failed:", err instanceof Error ? err.message : err);
  }
}
function refreshOsVisibility() {
  reapplyOsClosedVisibility();
  ensureChromeBoth();
}
function ensureHeaderObserved(header) {
  if (!_headerObserver || _observedHeaders.has(header))
    return;
  _headerObserver.observe(header, { childList: true });
  _observedHeaders.add(header);
}
function scheduleEnsure() {
  if (_ensureRaf)
    return;
  _ensureRaf = requestAnimationFrame(() => {
    _ensureRaf = 0;
    ensureChromeBoth();
  });
}
function ensureChromeBoth() {
  ensureChromeForSide("primary");
  if (isOsModeEnabled())
    ensureChromeForSide("secondary");
}
function applyOsWindowControlsChange() {
  if (!isOsModeEnabled() || !_active4)
    return;
  ensureChromeBoth();
}
function mountPanelChrome() {
  if (_active4)
    return;
  _active4 = true;
  setPanelHeaderCloseHandler((side) => {
    if (!isOsModeEnabled())
      return false;
    const liveId = getDisplayedLiveId(side);
    if (!liveId)
      return false;
    if (getSettings().osWindowControls) {
      dlog("[os] header X intercepted → close window", { side, liveId });
      closeWindowByLiveId(liveId);
    } else {
      dlog("[os] header X intercepted → minimize window (osWindowControls off)", { side, liveId });
      minimizeWindowByLiveId(liveId, side);
    }
    return true;
  });
  if (typeof MutationObserver !== "undefined") {
    _headerObserver = new MutationObserver(scheduleEnsure);
  }
  if (typeof window !== "undefined") {
    window.addEventListener(DRAWER_SHELL_CREATED_EVENT, scheduleEnsure);
  }
  if (!_unsubModelChanged3) {
    _unsubModelChanged3 = onModelChanged(refreshOsVisibility);
  }
  ensureChromeBoth();
  refreshOsVisibility();
  dlog("[os] panel chrome mounted");
}
function teardownPanelChrome() {
  if (!_active4)
    return;
  _active4 = false;
  setPanelHeaderCloseHandler(null);
  if (typeof window !== "undefined") {
    window.removeEventListener(DRAWER_SHELL_CREATED_EVENT, scheduleEnsure);
  }
  _headerObserver?.disconnect();
  _headerObserver = null;
  _observedHeaders = new WeakSet;
  if (_ensureRaf) {
    cancelAnimationFrame(_ensureRaf);
    _ensureRaf = 0;
  }
  _unsubModelChanged3?.();
  _unsubModelChanged3 = null;
  closedLiveIdsCache = new Set;
  for (const side of ["primary", "secondary"]) {
    const surface = resolveHeaderSurface(side);
    if (!surface)
      continue;
    surface.actions.querySelector(`button[${MINIMIZE_ATTR}]`)?.remove();
    surface.closeBtn.removeAttribute(HIDDEN_ATTR);
  }
  setCanvasMainNoActive(false);
  applyHiddenTabIdsToSecondary(new Set(mergeHiddenTabIdLists(getHostDrawerSettings()?.hiddenTabIds, [...getCanvasHiddenTabIds()])));
  dlog("[os] panel chrome unmounted");
}
var MINIMIZE_ATTR = "data-canvas-os-minimize", HIDDEN_ATTR = "data-canvas-os-hidden", _active4 = false, _headerObserver = null, _observedHeaders, _ensureRaf = 0, closedLiveIdsCache, _unsubModelChanged3 = null;
var init_panel_chrome = __esm(() => {
  init_drawer_shell();
  init_main_mirror_drawer();
  init_secondary();
  init_animation();
  init_host_settings();
  init_state();
  init_actions();
  init_dispatch();
  init_buttons();
  init_canvas_hidden();
  init_log();
  _observedHeaders = new WeakSet;
  closedLiveIdsCache = new Set;
  Promise.resolve().then(() => (init_cleanup(), {})).then((m) => registerCleanup(teardownPanelChrome));
});

// src/sidebar/secondary.tsx
function syncPanelHeaderFromMain2() {
  syncPanelHeaderFromMain(() => _secondaryWrapper);
}
function getSecondaryWrapper() {
  return _secondaryWrapper;
}
function getSecondaryDrawer() {
  return _secondaryWrapper?.querySelector(".sidebar-ux-drawer");
}
function getSecondaryTabList() {
  if (!_secondaryWrapper)
    return null;
  const inWrapper = _secondaryWrapper.querySelector(".sidebar-ux-tab-list");
  if (inWrapper)
    return inWrapper;
  return getPinnedTabList();
}
function getSecondaryPanel() {
  return _secondaryWrapper?.querySelector(".sidebar-ux-panel");
}
function isSecondarySidebarOpen() {
  return _secondarySidebarOpen;
}
function createSecondarySidebar(options) {
  const side = getMainDrawerSide() === "left" ? "right" : "left";
  const onMobile = isMobileViewport();
  const shell = createDrawerShell({
    owner: "secondary",
    side,
    widthCssVar: SECONDARY_WIDTH_VAR,
    defaultWidth: 420,
    initialWidth: options?.initialWidth,
    initialOpen: options?.initialOpen === true,
    fullViewportWidth: onMobile,
    title: "Second drawer",
    drawerTabDisplay: "none",
    stripEdge: getStripEdge(),
    onDrawerTabClick: () => {
      if (_secondarySidebarOpen)
        closeSecondarySidebar();
      else
        openSecondarySidebar();
    },
    onHeaderClose: () => {
      if (!handlePanelHeaderClose("secondary"))
        closeSecondarySidebar();
    }
  });
  try {
    const wSpindle = getHostBridge();
    const wContainers = wSpindle?.containers;
    if (!wContainers?.registerContainer) {
      dwarn(`[tabmove] createSecondarySidebar: registerContainer SKIPPED — ` + `host bridge containers.registerContainer not available ` + `(setup ctx / window.spindle missing). Built-in tab moves will ` + `silently fail (ContainerTabContent Pass 3 resets to main-drawer).`);
    }
  } catch (err) {
    dwarn(`[tabmove] createSecondarySidebar: registerContainer THREW:`, err);
  }
  _secondaryDrawer = shell.drawer;
  return shell.wrapper;
}
function sweepOrphanSecondaryWrappers() {
  if (typeof document === "undefined" || !document.querySelectorAll)
    return;
  const all = document.querySelectorAll(".sidebar-ux-secondary-wrapper");
  for (const el of Array.from(all)) {
    if (el !== _secondaryWrapper) {
      try {
        el.remove();
      } catch {}
    }
  }
}
function liveIdForFacadeKey(key, tabs) {
  return liveIdForKey(key, tabs.map((t) => ({
    id: t.tabId,
    extensionId: t.extensionId,
    title: t.title
  })));
}
function secondaryTabsAllPlaced(modelSecondaryKeys, tabs, listIds) {
  const present = new Set(listIds);
  return modelSecondaryKeys.every((key) => {
    const liveId = liveIdForFacadeKey(key, tabs);
    return liveId === null || present.has(liveId);
  });
}
function secondaryTabsToUnassign(modelSecondaryKeys, listLiveIds, findKey) {
  const wanted = new Set(modelSecondaryKeys);
  const out = [];
  for (const liveId of listLiveIds) {
    const key = findKey(liveId);
    if (key === null)
      continue;
    if (wanted.has(key))
      continue;
    out.push(liveId);
  }
  return out;
}
function secondaryHasDisplayedRoot() {
  const content = getSecondaryWrapper()?.querySelector(".sidebar-ux-panel-content");
  return !!content?.querySelector("[data-canvas-moved][data-canvas-active]");
}
function mergeReassignOpts(prev, next) {
  if (!prev)
    return next;
  if (!next)
    return prev;
  return {
    openOnClosed: prev.openOnClosed === false || next.openOnClosed === false ? false : next.openOnClosed ?? prev.openOnClosed,
    setActiveWhenReady: prev.setActiveWhenReady === false || next.setActiveWhenReady === false ? false : next.setActiveWhenReady ?? prev.setActiveWhenReady,
    activateKey: next.activateKey !== undefined ? next.activateKey : prev.activateKey
  };
}
function runReassign(opts) {
  return Promise.resolve().then(() => (init_secondary_drawer(), {})).then(async ({}) => {
    setSuppressAutoActivation(true);
    const tabs = drawerObserver.getAllTabs();
    const modelSecondaryKeys = Array.from(getTabAssignments()).filter(([, side]) => side === "secondary").map(([key]) => key);
    const listIds = getSecondaryTabList() ? Array.from(getSecondaryTabList().querySelectorAll("button[data-tab-id]")).map((el) => el.getAttribute("data-tab-id")).filter((id) => !!id) : [];
    const tailCanShow = !secondaryHasDisplayedRoot();
    const preferredLive = opts?.activateKey ? liveIdForFacadeKey(opts.activateKey, tabs) : getActiveSecondaryTabId();
    const osNoFallback = isOsModeEnabled();
    if (secondaryTabsAllPlaced(modelSecondaryKeys, tabs, listIds)) {
      dlog(`[secondary] open loop: all ${modelSecondaryKeys.length} secondary tabs already placed; skipping`);
      if (isSecondarySidebarOpen() && tailCanShow && listIds.length > 0) {
        const target = preferredLive && listIds.includes(preferredLive) ? preferredLive : osNoFallback ? null : listIds[0];
        if (target) {
          dlog(`[secondary] open loop: showing "${target}" (placed, no active)`);
          setActiveSecondaryTabId(target);
          activateSecondaryTab(target);
        }
      }
      setSuppressAutoActivation(false);
      return;
    }
    const placed = [];
    for (const [tabKey] of Array.from(getTabAssignments()).filter(([, side]) => side === "secondary")) {
      const liveId = liveIdForFacadeKey(tabKey, tabs);
      dlog(`[secondary] open loop: resolving ${tabKey} → liveId ${liveId}`);
      if (!liveId) {
        dlog(`[secondary] open loop: no live tab for facade key "${tabKey}"`);
        continue;
      }
      const placementOpts = { ...opts, facadeKey: tabKey };
      const ok = await assignToSecondary(liveId, placementOpts).then(() => true).catch(() => false);
      if (ok)
        placed.push(liveId);
    }
    setSuppressAutoActivation(false);
    if (isSecondarySidebarOpen() && tailCanShow && placed.length > 0) {
      const target = preferredLive && placed.includes(preferredLive) ? preferredLive : osNoFallback ? null : placed[0];
      if (target) {
        dlog(`[secondary] open loop: showing "${target}"${preferredLive && preferredLive !== target ? " (preferred missing)" : ""}`);
        setActiveSecondaryTabId(target);
        activateSecondaryTab(target);
      }
    }
  });
}
function reassignSecondaryTabsFromModel(opts) {
  if (_reassignDraining) {
    _reassignQueued = true;
    _reassignQueuedOpts = mergeReassignOpts(_reassignQueuedOpts, opts);
    dlog("[secondary] reassign coalesced — awaiting drain");
    return new Promise((resolve) => {
      _reassignWaiters.push(resolve);
    });
  }
  _reassignDraining = true;
  const drain = (async () => {
    let current = opts;
    let runs = 0;
    for (;; ) {
      try {
        await runReassign(current);
      } catch (err) {
        dwarn("[secondary] reassign: run failed:", err);
      }
      runs++;
      if (!_reassignQueued)
        break;
      _reassignQueued = false;
      current = _reassignQueuedOpts;
      _reassignQueuedOpts = undefined;
    }
    if (isOsModeEnabled()) {
      try {
        const osChrome = await Promise.resolve().then(() => (init_panel_chrome(), {}));
        reapplyOsClosedVisibility();
      } catch (err) {
        dwarn("[secondary] OS closed-visibility re-apply failed:", err);
      }
    }
    _reassignDraining = false;
    dlog(`[secondary] reassign drain settled (${runs} run${runs === 1 ? "" : "s"})`);
    for (const resolve of _reassignWaiters.splice(0))
      resolve();
  })();
  return drain;
}
async function unassignSecondaryTabsNotInModel() {
  if (!getSettings().secondSidebarEnabled)
    return;
  if (!isSecondaryShellLive())
    return;
  const list = getSecondaryTabList();
  if (!list)
    return;
  const dispatch = await Promise.resolve().then(() => (init_dispatch(), {}));
  const host = getHost();
  const model = getModel();
  if (!host || !model)
    return;
  const liveIds = [];
  for (const btn of Array.from(list.children)) {
    if (btn.tagName !== "BUTTON")
      continue;
    if (btn.hasAttribute("data-canvas-os-start"))
      continue;
    const id = btn.getAttribute("data-tab-id");
    if (id)
      liveIds.push(id);
  }
  const stale = secondaryTabsToUnassign(model.secondary, liveIds, (liveId) => host.findKey(liveId));
  if (stale.length === 0)
    return;
  dlog("[secondary] unassign sweep: stale secondary buttons", { stale, modelSecondary: model.secondary.length });
  await Promise.resolve().then(() => init_secondary_drawer());
  for (const liveId of stale) {
    try {
      await unassignFromSecondary(liveId);
    } catch (err) {
      dwarn("[secondary] unassign sweep: failed for", liveId, err);
    }
  }
}
function persistSecondaryDrawerOpen(open) {
  Promise.resolve().then(() => (init_dispatch(), {})).then((m) => {
    dispatch({ t: "setDrawer", side: "secondary", open }).catch((err) => {
      dwarn("[secondary] persist secondary open state failed:", err);
    });
  });
}
function openSecondarySidebar() {
  dlog("[secondary] openSecondarySidebar:enter", {
    shellLive: isSecondaryShellLive(),
    drawerConnected: !!_secondaryDrawer?.isConnected,
    alreadyOpen: _secondarySidebarOpen,
    hasWrapper: !!_secondaryWrapper,
    enabled: getSettings().secondSidebarEnabled
  });
  if (!isSecondaryShellLive() || !_secondaryDrawer?.isConnected) {
    if (getSettings().secondSidebarEnabled) {
      ensureSecondaryShellMounted({ initialOpen: false });
    }
  }
  if (!isSecondaryShellLive() || !_secondaryDrawer?.isConnected) {
    dlog("[secondary] openSecondarySidebar:BAIL shell-not-live", {
      shellLive: isSecondaryShellLive(),
      drawerConnected: !!_secondaryDrawer?.isConnected
    });
    return;
  }
  if (_secondarySidebarOpen) {
    dlog("[secondary] openSecondarySidebar:BAIL already-open");
    reassignSecondaryTabsFromModel();
    return;
  }
  const wrapper = _secondaryWrapper;
  if (!wrapper) {
    dlog("[secondary] openSecondarySidebar:BAIL no-wrapper");
    return;
  }
  const drawer = _secondaryDrawer;
  if (!drawer) {
    dlog("[secondary] openSecondarySidebar:BAIL no-drawer");
    return;
  }
  dlog("[secondary] openSecondarySidebar:opening", { mobile: isMobileViewport() });
  enforceExclusionOnOpen("secondary");
  animateDrawerOpen(wrapper, drawer, "secondary");
  _secondarySidebarOpen = true;
  wrapper.dataset.drawerOpen = "true";
  markDrawerOpenState(true);
  syncDrawerTabSettings();
  updateDrawerTabVisibility();
  syncPanelHeaderFromMain2();
  updateChatReflow();
  reassignSecondaryTabsFromModel();
  persistSecondaryDrawerOpen(true);
  setMobileOpenClass("secondary", true);
}
function closeSecondarySidebar(options) {
  dlog("[secondary] closeSecondarySidebar", {
    silent: options?.silent,
    alreadyClosed: !_secondarySidebarOpen,
    caller: new Error("close callstack").stack?.split(`
`).slice(1, 4).join(" | ")
  });
  if (!_secondaryWrapper || !_secondaryDrawer)
    return;
  animateDrawerClose(_secondaryWrapper, _secondaryDrawer, getClosedTransformPx(), "secondary");
  _secondarySidebarOpen = false;
  _secondaryWrapper.dataset.drawerOpen = "false";
  markDrawerOpenState(false);
  syncDrawerTabSettings();
  updateDrawerTabVisibility();
  syncPanelHeaderFromMain2();
  updateChatReflow();
  for (const [tabId, sidebar] of getTabAssignments()) {
    if (sidebar === "secondary") {
      const tabs = getDrawerTabs();
      const tab = tabs.find((t) => t.id === tabId);
      if (tab?.root)
        tab.root.removeAttribute("data-canvas-active");
    }
  }
  const tabList = getSecondaryTabList();
  if (tabList) {
    for (const btn of tabList.querySelectorAll("button.sidebar-ux-tab-active")) {
      btn.classList.remove("sidebar-ux-tab-active");
    }
  }
  if (!options?.silent) {
    persistSecondaryDrawerOpen(false);
  }
  setMobileOpenClass("secondary", false);
}
function getClosedTransformPx() {
  const secondarySide = getMainDrawerSide() === "left" ? "right" : "left";
  const measured = getSecondaryDrawer()?.offsetWidth ?? 0;
  const fromVar = Math.ceil(readWidthCssVar(SECONDARY_WIDTH_VAR, 420));
  const w = Math.max(measured, fromVar);
  return closedTransformPx(secondarySide, w);
}
function restyleSecondaryShellSide(side) {
  if (!_secondaryWrapper || !_secondaryWrapper.isConnected)
    return;
  cancelWrapperAnimation(_secondaryWrapper);
  restyleShellSide(_secondaryWrapper, side);
  _secondaryWrapper.style.transform = _secondarySidebarOpen ? "translateX(0)" : `translateX(${getClosedTransformPx()}px)`;
}
function isSecondaryShellLive() {
  return !!(_secondaryWrapper && _secondaryWrapper.isConnected);
}
function ensureSecondaryShellMounted(options) {
  if (!getSettings().secondSidebarEnabled)
    return false;
  if (!isInstanceActive())
    return false;
  if (!getSettings().secondSidebarEnabled)
    return false;
  if (isSecondaryShellLive())
    return true;
  if (_secondaryWrapper && !_secondaryWrapper.isConnected) {
    _secondaryWrapper = null;
    _secondaryDrawer = null;
    _secondarySidebarOpen = false;
  }
  mountSecondarySidebar({
    initialWidth: options?.initialWidth,
    initialOpen: options?.initialOpen === true
  });
  return isSecondaryShellLive();
}
function mountSecondarySidebar(options) {
  if (!isInstanceActive())
    return;
  if (_secondaryWrapper?.isConnected)
    return;
  if (_secondaryWrapper && !_secondaryWrapper.isConnected) {
    _secondaryWrapper = null;
    _secondaryDrawer = null;
    _secondarySidebarOpen = false;
  }
  _secondaryWrapper = createSecondarySidebar(options);
  document.body.appendChild(_secondaryWrapper);
  try {
    const content = _secondaryWrapper.querySelector(".sidebar-ux-panel-content");
    const wContainers = getHostBridge()?.containers;
    if (wContainers?.registerContainer && content) {
      wContainers.registerContainer({
        id: "canvas-secondary-drawer",
        side: getMainDrawerSide() === "left" ? "right" : "left",
        element: content
      });
    } else {
      dwarn(`[tabmove] mountSecondarySidebar: registerContainer SKIPPED — ` + `host bridge containers.registerContainer not available (setup ctx / window.spindle missing). Built-in tab moves will silently fail (ContainerTabContent Pass 3 resets to main-drawer).`);
    }
  } catch (err) {
    dwarn(`[tabmove] mountSecondarySidebar: registerContainer THREW:`, err);
  }
  setTimeout(() => sweepOrphanSecondaryWrappers(), 0);
  applyTabListPosition(getSettings().moveControlsToOuterEdge, {
    drawer: _secondaryWrapper.querySelector(".sidebar-ux-drawer"),
    tabList: _secondaryWrapper.querySelector(".sidebar-ux-tab-list"),
    handle: _secondaryWrapper.querySelector(".sidebar-ux-resize-handle")
  });
  reconcileTabListPin();
  Promise.resolve().then(() => (init_strip_gutter(), {})).then((m) => updateStripGutters());
  if (options?.initialOpen === true) {
    _secondarySidebarOpen = true;
    markDrawerOpenState(true);
  } else {
    markDrawerOpenState(false);
  }
  syncDrawerTabSettings();
  syncPanelHeaderFromMain2();
  mountResizeHandles();
  Promise.resolve().then(() => (init_drawer_location(), {})).then((m) => reconcileDrawerLocation()).catch(() => {});
}
function tearDownSecondarySidebar() {
  applyTabListPin(false, { force: true });
  if (_secondaryWrapper) {
    const sidebar = getMainSidebar();
    if (sidebar) {
      const fallbackBtn = findSafeFallbackButton(sidebar);
      if (fallbackBtn) {
        for (const [tabId, side] of getTabAssignments()) {
          if (side === "secondary" && isTabActiveInMainDrawer(tabId)) {
            fallbackBtn.click();
            break;
          }
        }
      }
    }
    const _wSpindleUi = getHostBridge()?.ui;
    const _liveTabs = getDrawerTabs().map((t) => ({
      tabId: t.id,
      extensionId: t.extensionId,
      title: t.title
    }));
    for (const [assignedKey] of Array.from(getTabAssignments())) {
      try {
        const tabId = liveIdForFacadeKey(assignedKey, _liveTabs) ?? assignedKey;
        let _isBuiltIn = false;
        try {
          _isBuiltIn = _wSpindleUi?.getBuiltInTabRoot?.(tabId) != null;
        } catch {
          _isBuiltIn = false;
        }
        const _movedRoot = _secondaryWrapper?.querySelector(`.sidebar-ux-panel-content [data-canvas-moved="${CSS.escape(tabId)}"]:not([data-canvas-secondary])`);
        const _domPlaced = !!_movedRoot?.hasAttribute("data-canvas-dom-placed");
        if (_isBuiltIn) {
          try {
            requestHostTabToMain(tabId);
          } catch (err) {
            if (_wSpindleUi?.requestTabLocation) {
              try {
                _wSpindleUi.requestTabLocation(tabId, { kind: "main-drawer" });
              } catch (err2) {
                dwarn(`[tabmove] teardown: requestTabLocation failed for tabId=${tabId}:`, err2);
              }
            } else {
              dwarn(`[tabmove] teardown: requestHostTabToMain failed for tabId=${tabId}:`, err);
            }
          }
        }
        if (!_isBuiltIn || _domPlaced) {
          if (_domPlaced) {
            restoreDomPlacedBuiltInToMain(tabId, _movedRoot);
          } else {
            if (_movedRoot && _movedRoot.parentElement) {
              try {
                _movedRoot.parentElement.removeChild(_movedRoot);
              } catch {}
            }
            if (_movedRoot) {
              _movedRoot.removeAttribute("data-canvas-moved");
              _movedRoot.removeAttribute("data-canvas-active");
              _movedRoot.removeAttribute("data-canvas-dom-placed");
              _movedRoot.style.removeProperty("position");
              _movedRoot.style.removeProperty("inset");
              _movedRoot.style.removeProperty("display");
            }
          }
        }
        showMainTabButton(tabId);
      } catch (err) {
        dwarn(`[tabmove] teardown: restore failed for "${assignedKey}":`, err);
      }
    }
    let containerUnregistered = false;
    try {
      const wContainers = getHostBridge()?.containers;
      if (wContainers?.unregisterContainer) {
        wContainers.unregisterContainer(CANVAS_SECONDARY_CONTAINER_ID);
        containerUnregistered = true;
      }
    } catch (err) {
      dwarn("[tabmove] teardown: unregisterContainer failed:", err);
    }
    if (!containerUnregistered && callHostStoreAction("unregisterContainer", CANVAS_SECONDARY_CONTAINER_ID)) {
      containerUnregistered = true;
      dlog("[tabmove] teardown: unregisterContainer via raw store action");
    }
    if (!containerUnregistered) {
      dwarn("[tabmove] teardown: unregisterContainer unavailable — tabs mapped to " + `"${CANVAS_SECONDARY_CONTAINER_ID}" may not heal until the page reloads`);
    }
    _secondaryWrapper.querySelector(".sidebar-ux-resize-handle")?.remove();
    cancelWrapperAnimation(_secondaryWrapper);
    _secondaryWrapper.remove();
    _secondaryWrapper = null;
  }
  _secondaryDrawer = null;
  clearTabAssignments();
  _secondarySidebarOpen = false;
  setMobileOpenClass("secondary", false);
  updateChatReflow();
  Promise.resolve().then(() => (init_strip_gutter(), {})).then((m) => updateStripGutters());
  Promise.resolve().then(() => (init_main_tab_pin(), {})).then(async (m) => {
    const mirror = await Promise.resolve().then(() => (init_main_mirror_drawer(), {}));
    if (isMainMirrorActive())
      reconcileMainTabListPin();
  }).catch((err) => {
    dwarn("[tabmove] teardown: reconcileMainTabListPin failed:", err);
  });
  stopPanelHeaderObservers();
  resetPanelHeaderSyncCache();
  Promise.resolve().then(() => (init_drawer_location(), {})).then((m) => reconcileDrawerLocation()).catch(() => {});
}
var PUZZLE_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z"/></svg>`, _secondarySidebarOpen = false, _secondaryWrapper = null, _secondaryDrawer = null, _reassignDraining = false, _reassignQueued = false, _reassignQueuedOpts, _reassignWaiters;
var init_secondary = __esm(() => {
  init_store();
  init_reflow();
  init_drawer_sync();
  init_handles();
  init_assignment();
  init_buttons();
  init_host_tab_location();
  init_dom_placed_builtin();
  init_mobile_exclusion();
  init_animation();
  init_panel_motion();
  init_styles();
  init_tab_position();
  init_state();
  init_log();
  init_identity();
  init_drawer_observer();
  init_panel_header_sync();
  init_secondary_drawer();
  init_active_tab();
  init_drawer_shell();
  init_styles();
  init_animation();
  _reassignWaiters = [];
});

// src/layout/snapshot.ts
function isCanvasMainModeDom() {
  try {
    return typeof document !== "undefined" && document.documentElement.classList.contains(CANVAS_MAIN_ACTIVE_CLASS);
  } catch {
    return false;
  }
}
function readPrimaryOpen() {
  if (isCanvasMainModeDom()) {
    return document.documentElement.classList.contains(CANVAS_MAIN_OPEN_CLASS);
  }
  return false;
}
function readPrimaryWidth() {
  if (isCanvasMainModeDom()) {
    const fromVar = parseFloat(document.documentElement.style.getPropertyValue(MAIN_MIRROR_WIDTH_VAR));
    if (isFinite(fromVar) && fromVar > 0) {
      _lastKnownPrimaryWidth = fromVar;
      return fromVar;
    }
    if (_lastKnownPrimaryWidth != null && _lastKnownPrimaryWidth > 0) {
      return _lastKnownPrimaryWidth;
    }
    return 420;
  }
  const hostW = getMainDrawerWidth();
  if (hostW > 0) {
    _lastKnownPrimaryWidth = hostW;
    return hostW;
  }
  if (_lastKnownPrimaryWidth != null && _lastKnownPrimaryWidth > 0) {
    return _lastKnownPrimaryWidth;
  }
  return 420;
}
function readSecondaryWidth() {
  if (typeof document === "undefined")
    return 420;
  return parseFloat(document.documentElement.style.getPropertyValue(SECONDARY_WIDTH_VAR)) || 420;
}
function snapshotLayout() {
  const assignments = getLiveIdAssignmentEntries();
  const secondaryAssignments = assignments.filter((a) => a.side === "secondary");
  const drawerTabs = getDrawerTabs();
  return {
    version: CANVAS_VERSION,
    primary: {
      open: readPrimaryOpen(),
      width: readPrimaryWidth(),
      tabId: null
    },
    secondary: {
      open: isSecondarySidebarOpen(),
      width: readSecondaryWidth(),
      activeTabId: getActiveSecondaryTabId()
    },
    detachedTabs: secondaryAssignments.map(({ key, liveId }) => {
      const tab = drawerTabs.find((t) => t.id === liveId);
      return { tabId: liveId, tabTitle: key, sidebar: "secondary" };
    }),
    tabOrder: snapshotOwnedModelLayout()?.tabOrder ?? getHostDrawerSettings()?.tabOrder ?? [],
    hiddenTabIds: getCanvasHiddenTabIds()
  };
}
function hasDetachedTabs(layoutOrProfile) {
  if (!layoutOrProfile)
    return false;
  return Array.isArray(layoutOrProfile.detachedTabs) && layoutOrProfile.detachedTabs.length > 0;
}
function seedDualLayoutFromLive() {
  const live = snapshotLayout();
  const primaryWidth = live.primary?.width > 0 ? live.primary.width : 420;
  const seed = {
    version: live.version,
    primary: {
      open: live.primary?.open ?? false,
      width: primaryWidth,
      tabId: live.primary?.tabId ?? null
    },
    secondary: {
      open: false,
      width: primaryWidth,
      activeTabId: null
    },
    detachedTabs: [],
    hiddenTabIds: Array.isArray(live.hiddenTabIds) ? live.hiddenTabIds : getCanvasHiddenTabIds()
  };
  setLastLoadedLayout(seed);
}
function isOpenStatePersistenceEnabled() {
  return !!getSettings().persistDrawerOpenState;
}
function isWidthPersistenceEnabled() {
  return !!getSettings().persistDrawerWidth;
}
function buildPersistedLayout() {
  const live = snapshotLayout();
  const last = getLastLoadedLayout();
  const base = {
    primary: last?.primary ?? { open: false, width: 420 },
    secondary: last?.secondary ?? { open: false, width: 420 },
    detachedTabs: last?.detachedTabs ?? [],
    hiddenTabIds: Array.isArray(last?.hiddenTabIds) ? last.hiddenTabIds : []
  };
  const s = getSettings();
  const tabsLive = s.secondSidebarEnabled;
  return {
    version: live.version,
    primary: {
      open: s.persistDrawerOpenState ? live.primary.open : base.primary.open ?? false,
      width: s.persistDrawerWidth ? live.primary.width : base.primary.width ?? 420,
      tabId: s.persistDrawerOpenState ? live.primary.tabId : base.primary.tabId ?? null
    },
    secondary: {
      open: s.persistDrawerOpenState ? live.secondary.open : base.secondary.open ?? false,
      width: s.persistDrawerWidth ? live.secondary.width : base.secondary.width ?? 420,
      activeTabId: tabsLive ? live.secondary.activeTabId : base.secondary.activeTabId
    },
    detachedTabs: tabsLive ? live.detachedTabs : base.detachedTabs ?? [],
    hiddenTabIds: Array.isArray(live.hiddenTabIds) ? live.hiddenTabIds : base.hiddenTabIds ?? [],
    tabOrder: Array.isArray(live.tabOrder) ? live.tabOrder : []
  };
}
var _lastKnownPrimaryWidth = null;
var init_snapshot = __esm(() => {
  init_secondary();
  init_styles();
  init_assignment();
  init_active_tab();
  init_canvas_hidden();
  init_host_settings();
  init_dispatch();
  init_state();
  init_store();
});

// src/persist/settings-repo.ts
function setSettingsRepoBackendCtx(ctx) {
  _ctx2 = ctx;
}
function isSettingsRepoArmed() {
  return _armed2;
}
function armSettingsRepo() {
  _armed2 = true;
}
function disarmSettingsRepo() {
  _armed2 = false;
  for (const [id, { reject, timer }] of _pendingSaves2) {
    clearTimeout(timer);
    _pendingSaves2.delete(id);
    reject(new Error("settings repo disarmed"));
  }
}
function loadSettingsFromDisk() {
  const ctx = _ctx2;
  if (!ctx)
    return Promise.resolve({ status: "error", reason: "no backend" });
  return new Promise((resolve) => {
    let settled = false;
    let unsub = null;
    let attempts = 0;
    const startedAt = Date.now();
    function attempt() {
      if (settled)
        return;
      const handler = (payload) => {
        if (payload.type !== "SETTINGS_DATA")
          return;
        if (settled)
          return;
        settled = true;
        if (typeof unsub === "function")
          unsub();
        const result = payload && typeof payload === "object" && "result" in payload ? payload.result : null;
        if (result && typeof result === "object" && (result.status === "ok" || result.status === "empty" || result.status === "error")) {
          bootStep(`settings-load-resolved`, `attempt ${attempts} after ${Date.now() - startedAt}ms (${result.status})`);
          resolve(result);
        } else {
          resolve({ status: "error", reason: "malformed response" });
        }
      };
      unsub = ctx.onBackendMessage(handler);
      attempts++;
      ctx.sendToBackend({ type: "LOAD_SETTINGS" });
      setTimeout(() => {
        if (settled)
          return;
        const elapsed = Date.now() - startedAt;
        if (elapsed < getBootLoadWindowMs()) {
          if (typeof unsub === "function")
            unsub();
          if (attempts > 1 && attempts % 5 === 1) {
            bootWarn(`settings-load-still-pending`, `attempt ${attempts} no response after ${elapsed}ms — transport not ready (WS connecting or worker spawning)`);
          }
          attempt();
        } else {
          settled = true;
          if (typeof unsub === "function")
            unsub();
          const reason = `load timed out after ${attempts} attempts (${elapsed}ms)`;
          bootWarn(`settings-load-timeout`, reason);
          resolve({ status: "error", reason });
        }
      }, getBootLoadIntervalMs());
    }
    attempt();
  });
}
function saveSettingsToDisk(settings) {
  const ctx = _ctx2;
  if (!ctx)
    return Promise.resolve({ status: "error", reason: "no backend" });
  if (!_armed2)
    return Promise.resolve({ status: "error", reason: "not armed" });
  const id = ++_saveCounter2;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (_pendingSaves2.has(id)) {
        _pendingSaves2.delete(id);
        resolve({ status: "error", reason: "save timed out" });
      }
    }, 5000);
    _pendingSaves2.set(id, { resolve, reject, timer });
    ctx.sendToBackend({ type: "SAVE_SETTINGS", settings: { version: 2, settings }, saveId: id });
  });
}
function __resolveSettingsSave(saveId, result) {
  const pending = _pendingSaves2.get(saveId);
  if (!pending)
    return;
  _pendingSaves2.delete(saveId);
  clearTimeout(pending.timer);
  pending.resolve(result);
}
function bindSettingsSaveResultBridge() {
  const ctx = _ctx2;
  if (!ctx)
    return () => {};
  return ctx.onBackendMessage((payload) => {
    if (!payload || payload.type !== "SAVE_SETTINGS_RESULT")
      return;
    const saveId = typeof payload.saveId === "number" ? payload.saveId : 0;
    const result = payload.result;
    if (result && typeof result === "object" && (result.status === "ok" || result.status === "error")) {
      __resolveSettingsSave(saveId, result);
    }
  });
}
var _ctx2 = null, _armed2 = false, _saveCounter2 = 0, _pendingSaves2;
var init_settings_repo = __esm(() => {
  init_boot_diag();
  init_layout_repo();
  _pendingSaves2 = new Map;
});

// src/settings/state.ts
function getSettings() {
  return _settings;
}
function setLastLoadedLayout(layout) {
  _lastLoadedLayout = layout;
}
function getLastLoadedLayout() {
  return _lastLoadedLayout;
}
function getSingleLayoutSlot() {
  return _singleLayout;
}
function setSingleLayoutSlot(layout) {
  _singleLayout = layout;
}
function getDualLayoutSlot() {
  return _dualLayout;
}
function setDualLayoutSlot(layout) {
  _dualLayout = layout;
}
function getOsSingleLayoutSlot() {
  return _osSingleLayout;
}
function setOsSingleLayoutSlot(layout) {
  _osSingleLayout = layout;
}
function getOsDualLayoutSlot() {
  return _osDualLayout;
}
function setOsDualLayoutSlot(layout) {
  _osDualLayout = layout;
}
function hydrateModeLayoutSlots(layout) {
  _singleLayout = null;
  _dualLayout = null;
  _osSingleLayout = null;
  _osDualLayout = null;
  if (layout && typeof layout === "object") {
    if (layout.dualLayout !== undefined)
      _dualLayout = layout.dualLayout;
    if (layout.singleLayout !== undefined)
      _singleLayout = layout.singleLayout;
    if (layout.osDualLayout !== undefined)
      _osDualLayout = layout.osDualLayout;
    if (layout.osSingleLayout !== undefined)
      _osSingleLayout = layout.osSingleLayout;
    dlog("[settings] mode layout slots hydrated", {
      singleSlot: _singleLayout != null,
      singleTabs: Array.isArray(_singleLayout?.tabOrder) ? _singleLayout.tabOrder.length : 0,
      dualSlot: _dualLayout != null,
      dualTabs: Array.isArray(_dualLayout?.detachedTabs) ? _dualLayout.detachedTabs.length : 0,
      osSingleSlot: _osSingleLayout != null,
      osDualSlot: _osDualLayout != null,
      drawerSide: layout.drawerSide ?? null
    });
  }
}
function setPanelRefresh(fn) {
  _panelRefresh = fn;
}
function normalizeCanvasSettings(s) {
  return normalizeCanvasSettingsFields(s);
}
function isTaskbarModeEnabled(s = _settings) {
  return !!s.taskbarMode && !!s.moveControlsToOuterEdge;
}
function isOsModeEnabled(s = _settings) {
  return !!s.osMode;
}
function isHideDrawerOpenCloseButtonsEnabled(s = _settings) {
  return !!s.hideDrawerOpenCloseButtons && isTaskbarModeEnabled(s);
}
function isDragAndDropDrawerTabsEnabled(s = _settings) {
  return !!s.dragAndDropDrawerTabs;
}
function getDrawerLocation(s = _settings) {
  return s.drawerLocation;
}
function isHorizontalStrip(s = _settings) {
  return getDrawerLocation(s) !== "sides";
}
function getStripEdge(s = _settings) {
  const loc = getDrawerLocation(s);
  return loc === "top" ? "top" : loc === "bottom" ? "bottom" : null;
}
function isSettingsHydrated() {
  return _hydrated;
}
function hydrateSettings(raw) {
  const merged = mergeCanvasSettings(raw ?? null);
  if (_mobileViewportActive && isTaskbarModeEnabled(merged) && merged.drawerLocation === "sides") {
    merged.drawerLocation = merged.lastHorizontalDrawerLocation;
  }
  _settings = normalizeCanvasSettings(merged);
  _hydrated = true;
}
function setMobileViewportActive(active) {
  _mobileViewportActive = active;
  if (!active || !_hydrated || !isTaskbarModeEnabled() || _settings.drawerLocation !== "sides")
    return;
  setSettings({ drawerLocation: _settings.lastHorizontalDrawerLocation });
}
function setSettings(patch) {
  const prev = _settings;
  const next = { ...prev };
  for (const key of Object.keys(patch)) {
    const v = patch[key];
    if (v !== undefined)
      next[key] = v;
  }
  if (patch.drawerLocation === "top" || patch.drawerLocation === "bottom") {
    next.lastHorizontalDrawerLocation = patch.drawerLocation;
  }
  const chromeTouched = patch.taskbarMode !== undefined || patch.moveControlsToOuterEdge !== undefined;
  if (next.drawerLocation === "sides" && chromeTouched) {
    next.sidesChromePrefs = {
      taskbarMode: !!next.taskbarMode,
      moveControlsToOuterEdge: !!next.moveControlsToOuterEdge
    };
  }
  if (prev.drawerLocation !== "sides" && next.drawerLocation === "sides") {
    const prefs = next.sidesChromePrefs ?? {
      taskbarMode: DEFAULT_CANVAS_SETTINGS.taskbarMode,
      moveControlsToOuterEdge: DEFAULT_CANVAS_SETTINGS.moveControlsToOuterEdge
    };
    next.taskbarMode = prefs.taskbarMode;
    next.moveControlsToOuterEdge = prefs.moveControlsToOuterEdge;
    next.sidesChromePrefs = { ...prefs };
  }
  if (patch.osMode === true && prev.osMode !== true) {
    next.osChromePrefs = {
      taskbarMode: !!prev.taskbarMode,
      moveControlsToOuterEdge: !!prev.moveControlsToOuterEdge,
      coreTabsHidden: !!prev.coreTabsHidden
    };
  }
  if (patch.osMode === false && prev.osMode === true) {
    const prefs = next.osChromePrefs ?? {
      taskbarMode: DEFAULT_CANVAS_SETTINGS.taskbarMode,
      moveControlsToOuterEdge: DEFAULT_CANVAS_SETTINGS.moveControlsToOuterEdge,
      coreTabsHidden: DEFAULT_CANVAS_SETTINGS.coreTabsHidden
    };
    const chromePrefs = next.drawerLocation === "sides" ? next.sidesChromePrefs ?? prefs : prefs;
    next.taskbarMode = patch.taskbarMode ?? chromePrefs.taskbarMode;
    next.moveControlsToOuterEdge = patch.moveControlsToOuterEdge ?? chromePrefs.moveControlsToOuterEdge;
    next.coreTabsHidden = prefs.coreTabsHidden ?? DEFAULT_CANVAS_SETTINGS.coreTabsHidden;
    next.osChromePrefs = { ...prefs };
  }
  let normalized = normalizeCanvasSettings(next);
  if (_mobileViewportActive && isTaskbarModeEnabled(normalized) && normalized.drawerLocation === "sides") {
    normalized = normalizeCanvasSettings({
      ...normalized,
      drawerLocation: normalized.lastHorizontalDrawerLocation
    });
  }
  beginModeReveal(prev, normalized);
  _settings = normalized;
  setDebug(_settings.debugMode);
  try {
    applySettings(prev, _settings);
  } finally {
    finishModeReveal();
    refreshSettingsPanel();
    persistSettings();
  }
}
function refreshSettingsPanel() {
  if (_panelRefresh)
    _panelRefresh();
}
function fireSettingsSave() {
  _saveSettingsTimer = null;
  if (_settingsRetryTimer !== null) {
    clearTimeout(_settingsRetryTimer);
    _settingsRetryTimer = null;
  }
  if (!isSettingsRepoArmed()) {
    dlog("persistSettings: not armed at debounce fire, skipping");
    logPersistSave("persistSettings:debounce", null, { skipped: "not-armed" });
    return;
  }
  const layoutSnapshot = buildPersistedLayout();
  dlog(`persistSettings: debounced firing (open=${_settings.persistDrawerOpenState}, width=${_settings.persistDrawerWidth}, snapshot.primary.open=${layoutSnapshot.primary.open}, snapshot.secondary.open=${layoutSnapshot.secondary.open})`);
  const backendCtx = getBackendCtx();
  if (backendCtx) {
    syncPersistDebugToBackend((msg) => backendCtx.sendToBackend(msg));
  }
  logPersistSave("persistSettings:debounce", { settings: _settings }, {
    loadInProgress: isLoadInProgress()
  });
  saveSettingsToDisk(_settings).then((r) => {
    if (r.status === "error") {
      console.warn("[canvas] saveSettingsToDisk failed:", r.reason);
      scheduleSettingsRetry();
    } else {
      _settingsDirty = false;
      _settingsRetryCount = 0;
    }
  }).catch((err) => {
    console.warn("[canvas] saveSettingsToDisk rejected:", err);
    scheduleSettingsRetry();
  });
  setLastLoadedLayout({ ...layoutSnapshot, settings: _settings });
}
function scheduleSettingsRetry() {
  if (_settingsRetryTimer !== null)
    return;
  if (!isSettingsRepoArmed())
    return;
  if (_settingsRetryCount >= _maxSettingsSaveRetries) {
    console.warn("[canvas] settings save keeps failing; will retry on the next change or unload");
    return;
  }
  _settingsRetryCount++;
  const timer = setTimeout(() => {
    _settingsRetryTimer = null;
    fireSettingsSave();
  }, SETTINGS_RETRY_MS);
  timer.unref?.();
  _settingsRetryTimer = timer;
}
function persistSettings() {
  if (!isSettingsRepoArmed()) {
    dlog("persistSettings: not armed, skipping");
    logPersistSave("persistSettings", null, { skipped: "not-armed" });
    return;
  }
  if (isLoadInProgress()) {
    dlog("persistSettings: load in progress, skipping");
    logPersistSave("persistSettings", null, { skipped: "load-in-progress", loadInProgress: true });
    return;
  }
  _settingsDirty = true;
  _settingsRetryCount = 0;
  if (_saveSettingsTimer !== null) {
    clearTimeout(_saveSettingsTimer);
  }
  _saveSettingsTimer = setTimeout(fireSettingsSave, 100);
}
function flushSettingsSave() {
  if (_saveSettingsTimer !== null) {
    clearTimeout(_saveSettingsTimer);
    _saveSettingsTimer = null;
  }
  if (_settingsRetryTimer !== null) {
    clearTimeout(_settingsRetryTimer);
    _settingsRetryTimer = null;
  }
  if (_settingsDirty)
    fireSettingsSave();
}
function cancelSettingsSave() {
  if (_saveSettingsTimer !== null) {
    clearTimeout(_saveSettingsTimer);
    _saveSettingsTimer = null;
  }
  if (_settingsRetryTimer !== null) {
    clearTimeout(_settingsRetryTimer);
    _settingsRetryTimer = null;
  }
  _settingsDirty = false;
  _settingsRetryCount = 0;
}
var _settings, _lastLoadedLayout = null, _saveSettingsTimer = null, _hydrated = false, _mobileViewportActive = false, _settingsDirty = false, _settingsRetryTimer = null, _settingsRetryCount = 0, _maxSettingsSaveRetries = 2, SETTINGS_RETRY_MS = 1000, _singleLayout = null, _dualLayout = null, _osSingleLayout = null, _osDualLayout = null, _panelRefresh = null;
var init_state = __esm(() => {
  init_types();
  init_log();
  init_persist_debug();
  init_panel();
  init_snapshot();
  init_layout_load();
  init_settings_repo();
  init_mode_reveal();
  _settings = mergeCanvasSettings(null);
});

// src/debug/fiber-scan.ts
function installDebugEscapeHatch() {
  window.__canvasDebug = function() {
    try {
      Promise.all([
        Promise.resolve().then(() => (init_state(), {})),
        Promise.resolve().then(() => (init_secondary(), {})),
        Promise.resolve().then(() => (init_assignment(), {})),
        Promise.resolve().then(() => ({}))
      ]).then(([state, secondary, assignment, bridgeMod]) => {
        const s = getSettings();
        const wrap = getSecondaryWrapper();
        const live = typeof isSecondaryShellLive === "function" ? isSecondaryShellLive() : !!(wrap && wrap.isConnected);
        const regs = getHostBridge()?.containers?.registerContainer;
        const secondaryAssigned = [...getTabAssignments().entries()].filter(([, side]) => side === "secondary").map(([id]) => id);
        console.log("=== Canvas secondary / move diagnostics ===");
        console.log({
          secondSidebarEnabled: s.secondSidebarEnabled,
          taskbarMode: s.taskbarMode,
          shellLive: live,
          wrapperConnected: !!wrap?.isConnected,
          wrapperInDom: !!document.querySelector(".sidebar-ux-secondary-wrapper"),
          drawerOpen: isSecondarySidebarOpen(),
          tabList: !!getSecondaryTabList?.(),
          registerContainer: typeof regs === "function",
          secondaryAssigned
        });
      }).catch((err) => {
        console.warn("[__canvasDebug] secondary diagnostics failed:", err);
      });
    } catch (err) {
      console.warn("[__canvasDebug] secondary diagnostics setup failed:", err);
    }
    console.log("=== Canvas Fiber Scan ===");
    const sidebar = document.querySelector('[data-spindle-mount="sidebar"]');
    if (!sidebar) {
      console.log("No sidebar found");
      return;
    }
    const fiberKey = Object.keys(sidebar).find((k) => k.startsWith("__reactFiber$"));
    if (!fiberKey) {
      console.log("No fiber key");
      return;
    }
    const visited = new Set;
    function scan(fiber, depth, maxDepth) {
      if (!fiber || depth > maxDepth || visited.has(fiber))
        return;
      visited.add(fiber);
      let hook = fiber.memoizedState;
      let hookIdx = 0;
      while (hook && hookIdx < 30) {
        const state = hook.memoizedState;
        if (Array.isArray(state) && state.length > 0 && state[0] && typeof state[0] === "object") {
          const firstKeys = Object.keys(state[0]);
          if (firstKeys.includes("id") && firstKeys.includes("title") && firstKeys.includes("root")) {
            console.log(`*** FOUND drawerTabs at depth=${depth} hook=${hookIdx}: ${state.length} tabs ***`);
            state.forEach((t, i) => console.log(`  [${i}] id=${t.id} title=${t.title}`));
          }
        }
        if (state && typeof state === "object" && !Array.isArray(state)) {
          const keys = Object.keys(state);
          if (keys.includes("drawerOpen") || keys.includes("drawerTabs")) {
            console.log(`*** FOUND store snapshot at depth=${depth} hook=${hookIdx}: ${keys.length} keys ***`);
            console.log(keys.slice(0, 25));
          }
        }
        hook = hook.next;
        hookIdx++;
      }
      scan(fiber.child, depth + 1, maxDepth);
      scan(fiber.sibling, depth, maxDepth);
    }
    console.log("Walking UP from sidebar to find ancestors...");
    const rootFiber = getFiberFromElement(sidebar);
    let fiber = rootFiber;
    const ancestors = [];
    while (fiber) {
      ancestors.push(fiber);
      fiber = fiber.return;
    }
    console.log(`Found ${ancestors.length} ancestors`);
    for (let i = ancestors.length - 1;i >= Math.max(0, ancestors.length - 5); i--) {
      console.log(`Scanning down from ancestor at position ${i}...`);
      scan(ancestors[i], 0, 30);
    }
    console.log("Done");
  };
}
var init_fiber_scan = __esm(() => {
  init_fiber();
});

// src/slash/registry.ts
class CommandRegistry {
  commands = new Map;
  register(command) {
    this.commands.set(command.name, command);
    return () => {
      if (this.commands.get(command.name) === command) {
        this.commands.delete(command.name);
      }
    };
  }
  lookup(name) {
    return this.commands.get(name);
  }
  list() {
    return Array.from(this.commands.values()).sort((a, b) => a.name.localeCompare(b.name));
  }
  clear() {
    this.commands.clear();
  }
}

// src/slash/parse.ts
function parseCommand(input) {
  if (!input.startsWith("/"))
    return null;
  if (input.length === 1)
    return null;
  const match = /^\/(\S+)(?:\s+(.*))?$/.exec(input);
  if (!match)
    return null;
  const name = match[1];
  if (!/^[a-z][a-z0-9_-]*$/i.test(name))
    return null;
  return { name, args: match[2] ?? "" };
}

// src/slash/intent.ts
function setIntent(command, source) {
  _intent = { command, committedAt: Date.now(), source };
}
function getIntent() {
  if (!_intent)
    return null;
  if (Date.now() - _intent.committedAt > INTENT_TTL_MS) {
    _intent = null;
    return null;
  }
  return _intent;
}
function clearIntent() {
  _intent = null;
}
function reconcileWithTextarea(text) {
  if (!_intent)
    return;
  if (text.startsWith("/" + _intent.command.name))
    return;
  _intent = null;
}
var _intent = null, INTENT_TTL_MS;
var init_intent = __esm(() => {
  INTENT_TTL_MS = 5 * 60 * 1000;
});

// src/slash/positioning.ts
function position(el, anchor) {
  const rect = anchor.getBoundingClientRect();
  const spaceAbove = rect.top;
  const elHeight = el.offsetHeight;
  const top = spaceAbove > elHeight + VIEWPORT_MARGIN ? rect.top - elHeight - 4 : rect.bottom + 4;
  el.style.top = `${top}px`;
  const elWidth = el.offsetWidth;
  const maxLeft = window.innerWidth - elWidth - VIEWPORT_MARGIN;
  el.style.left = `${Math.max(VIEWPORT_MARGIN, Math.min(rect.left, maxLeft))}px`;
  el.style.minWidth = `${rect.width}px`;
}
function attachViewportListeners(getAnchor, getEl) {
  if (!visualViewportListener) {
    visualViewportListener = () => {
      const anchor = getAnchor();
      const el = getEl();
      if (anchor && el)
        position(el, anchor);
    };
    window.visualViewport?.addEventListener("resize", visualViewportListener);
  }
  if (!scrollListener) {
    scrollListener = () => {
      const anchor = getAnchor();
      const el = getEl();
      if (anchor && el)
        position(el, anchor);
    };
    window.addEventListener("scroll", scrollListener, true);
  }
  if (!resizeListener) {
    resizeListener = () => {
      const anchor = getAnchor();
      const el = getEl();
      if (anchor && el)
        position(el, anchor);
    };
    window.addEventListener("resize", resizeListener);
  }
}
function detachViewportListeners() {
  if (visualViewportListener) {
    window.visualViewport?.removeEventListener("resize", visualViewportListener);
    visualViewportListener = null;
  }
  if (scrollListener) {
    window.removeEventListener("scroll", scrollListener, true);
    scrollListener = null;
  }
  if (resizeListener) {
    window.removeEventListener("resize", resizeListener);
    resizeListener = null;
  }
}
var VIEWPORT_MARGIN = 8, visualViewportListener = null, scrollListener = null, resizeListener = null;

// src/slash/dom-utils.ts
function applySuggestion(ta, label) {
  const normalized = label.startsWith("/") ? label : `/${label}`;
  _skipNextTextChange = true;
  setControlledValue(ta, `${normalized} `);
  ta.setSelectionRange(ta.value.length, ta.value.length);
}
function suggestionLabel(cmd) {
  const u = cmd.usage?.trim();
  if (u && !/[<>]/.test(u)) {
    return u.startsWith("/") ? u : `/${u}`;
  }
  return `/${cmd.name}`;
}
function setControlledValue(ta, value) {
  const proto = Object.getPrototypeOf(ta);
  const desc = Object.getOwnPropertyDescriptor(proto, "value");
  if (desc?.set) {
    desc.set.call(ta, value);
  } else {
    ta.value = value;
  }
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}
function setSkipNextTextChange() {
  _skipNextTextChange = true;
}
function consumeSkipNextTextChange() {
  if (_skipNextTextChange) {
    _skipNextTextChange = false;
    return true;
  }
  return false;
}
function resetSkipNextTextChange() {
  _skipNextTextChange = false;
}
function isValidSlashContext(ta) {
  return ta.value.startsWith("/");
}
function findCompletionCandidateIndex(matches, text) {
  if (!text.includes(" "))
    return -1;
  const argPart = text.slice(text.indexOf(" ") + 1);
  if (argPart.trim().length === 0)
    return -1;
  const textLower = text.toLowerCase();
  for (let i = 0;i < matches.length; i++) {
    const usage = (matches[i].usage ?? `/${matches[i].name}`).toLowerCase();
    if (usage.length > textLower.length && usage.startsWith(textLower)) {
      return i;
    }
  }
  return -1;
}
function textareaHasUsage(ta, activeCmd) {
  const usage = (activeCmd.usage ?? `/${activeCmd.name}`).toLowerCase();
  const value = ta.value.toLowerCase();
  if (value.length > usage.length && value.startsWith(usage)) {
    const nextChar = ta.value[usage.length];
    return /\s/.test(nextChar);
  }
  return false;
}
function shouldHideForNonMatchingArgs(text, hasCompletionCandidate) {
  const spaceIdx = text.indexOf(" ");
  if (spaceIdx < 0)
    return false;
  const argPart = text.slice(spaceIdx + 1);
  if (argPart.trim().length === 0)
    return false;
  return !hasCompletionCandidate;
}
function resolveActiveIndex(matches, text, lastSticky) {
  const completionIdx = findCompletionCandidateIndex(matches, text);
  if (completionIdx >= 0) {
    return { activeIndex: completionIdx, nextSticky: completionIdx };
  }
  if (lastSticky != null && lastSticky >= 0 && lastSticky < matches.length && text.includes(" ") && text.slice(text.indexOf(" ") + 1).trim().length > 0) {
    return { activeIndex: lastSticky, nextSticky: lastSticky };
  }
  return { activeIndex: 0, nextSticky: null };
}
var _skipNextTextChange = false;

// src/slash/ghost-text.ts
function setGhost(ta, payload) {
  if (!payload) {
    hideGhost();
    return;
  }
  const suffix = ghostSuffixLocal(payload.fullArg, payload.typedPrefix);
  _ctx3 = {
    ta,
    fullArg: payload.fullArg,
    range: payload.range,
    typedPrefix: payload.typedPrefix,
    visible: false
  };
  if (!suffix) {
    removeOverlay();
    return;
  }
  injectGhostStyles();
  _ctx3.visible = true;
  renderGhostOverlay(ta, suffix, payload.range.end);
}
function hasGhost() {
  return _ctx3?.visible === true;
}
function acceptGhost(ta) {
  if (!_ctx3?.visible)
    return false;
  const { fullArg, range } = _ctx3;
  const value = ta.value;
  const start = Math.max(0, Math.min(range.start, value.length));
  const end = Math.max(start, Math.min(range.end, value.length));
  let next = value.slice(0, start) + fullArg + value.slice(end);
  if (!next.endsWith(" "))
    next += " ";
  setSkipNextTextChange();
  setControlledValue(ta, next);
  ta.setSelectionRange(next.length, next.length);
  hideGhost();
  return true;
}
function hideGhost() {
  _ctx3 = null;
  removeOverlay();
}
function removeOverlay() {
  const el = document.getElementById(GHOST_ID);
  if (el)
    el.remove();
}
function ghostSuffixLocal(full, typedPrefix) {
  if (!full.toLowerCase().startsWith(typedPrefix.toLowerCase()))
    return null;
  if (full.length <= typedPrefix.length)
    return null;
  return full.slice(typedPrefix.length);
}
function renderGhostOverlay(ta, suffix, caretPos) {
  let el = document.getElementById(GHOST_ID);
  if (!el) {
    el = document.createElement("div");
    el.id = GHOST_ID;
    el.setAttribute("data-canvas-slash", "ghost");
    el.setAttribute("aria-hidden", "true");
    document.body.appendChild(el);
  }
  const style = window.getComputedStyle(ta);
  const taRect = ta.getBoundingClientRect();
  const borderTop = parseFloat(style.borderTopWidth) || 0;
  const borderLeft = parseFloat(style.borderLeftWidth) || 0;
  el.style.left = `${taRect.left + borderLeft}px`;
  el.style.top = `${taRect.top + borderTop}px`;
  el.style.width = `${ta.clientWidth}px`;
  el.style.height = `${ta.clientHeight}px`;
  el.style.boxSizing = "border-box";
  el.style.margin = "0";
  el.style.border = "none";
  el.style.paddingTop = style.paddingTop;
  el.style.paddingRight = style.paddingRight;
  el.style.paddingBottom = style.paddingBottom;
  el.style.paddingLeft = style.paddingLeft;
  el.style.font = style.font;
  el.style.fontFamily = style.fontFamily;
  el.style.fontSize = style.fontSize;
  el.style.fontWeight = style.fontWeight;
  el.style.fontStyle = style.fontStyle;
  el.style.fontVariant = style.fontVariant;
  el.style.lineHeight = style.lineHeight;
  el.style.letterSpacing = style.letterSpacing;
  el.style.textTransform = style.textTransform;
  el.style.textAlign = style.textAlign;
  el.style.textIndent = style.textIndent;
  el.style.wordSpacing = style.wordSpacing;
  el.style.direction = style.direction;
  el.style.whiteSpace = "pre-wrap";
  el.style.wordWrap = "break-word";
  el.style.overflowWrap = style.overflowWrap || "break-word";
  el.style.wordBreak = style.wordBreak;
  el.style.tabSize = style.tabSize;
  el.style.MozTabSize = style.getPropertyValue("tab-size") || style.tabSize;
  el.style.overflow = "hidden";
  el.scrollTop = ta.scrollTop;
  el.scrollLeft = ta.scrollLeft;
  const clamped = Math.max(0, Math.min(caretPos, ta.value.length));
  const before = ta.value.slice(0, clamped);
  const pre = document.createElement("span");
  pre.className = "canvas-slash-ghost-pre";
  pre.textContent = before;
  const ghost = document.createElement("span");
  ghost.className = "canvas-slash-ghost-suffix";
  ghost.textContent = suffix;
  el.replaceChildren(pre, ghost);
}
function injectGhostStyles() {
  injectStyles(STYLE_ID5, `
    #${GHOST_ID} {
      position: fixed;
      z-index: 10004; /* below suggest (10005), above toast */
      pointer-events: none;
      user-select: none;
      color: transparent;
    }
    #${GHOST_ID} .canvas-slash-ghost-pre {
      color: transparent;
    }
    #${GHOST_ID} .canvas-slash-ghost-suffix {
      color: var(--lumiverse-text-muted, var(--lumiverse-text-dim, #888));
      opacity: 0.65;
    }
  `);
}
var GHOST_ID = "canvas-slash-ghost", STYLE_ID5 = "canvas-slash-ghost-styles", _ctx3 = null;
var init_ghost_text = () => {};

// src/slash/suggest.ts
function showSuggest(textarea, options, initialActiveIndex = 0, onActiveIndexChange) {
  if (options.length === 0) {
    hideSuggest();
    return makeNoopController();
  }
  injectSuggestStyles();
  applyTextareaAriaBaseline(textarea);
  const el = getOrCreate();
  el.setAttribute("role", "listbox");
  currentAnchor = textarea;
  currentEl = el;
  let currentOptions = options;
  let activeIndex = options.length > 0 ? Math.max(0, Math.min(options.length - 1, initialActiveIndex)) : 0;
  let visible = true;
  const notifyActive = () => {
    const cmd = activeIndex >= 0 && activeIndex < currentOptions.length ? currentOptions[activeIndex] : null;
    onActiveIndexChange?.(activeIndex, cmd);
  };
  const updateActiveDom = () => {
    const rows = el.querySelectorAll(".canvas-slash-opt");
    rows.forEach((row, i) => {
      const isActive = i === activeIndex;
      row.setAttribute("data-active", isActive ? "true" : "false");
      row.setAttribute("aria-selected", isActive ? "true" : "false");
    });
    textarea.setAttribute("aria-expanded", "true");
    if (activeIndex >= 0 && activeIndex < rows.length) {
      textarea.setAttribute("aria-activedescendant", `canvas-slash-opt-${activeIndex}`);
    } else {
      textarea.removeAttribute("aria-activedescendant");
    }
  };
  const renderRows = () => {
    el.innerHTML = currentOptions.map((c, i) => {
      const label = escapeHtml2(c.usage ?? "/" + c.name);
      const desc = escapeHtml2(c.description ?? "");
      const owner = escapeHtml2(c.owner);
      const isActive = i === activeIndex;
      return `<div id="canvas-slash-opt-${i}" class="canvas-slash-opt"` + ` role="option" aria-selected="${isActive}" data-active="${isActive}"` + ` data-cmd="${escapeAttr(c.name)}">` + `<span class="canvas-slash-opt-body">` + `<span class="canvas-slash-opt-name">${label}</span>` + `<span class="canvas-slash-opt-desc">${desc}</span>` + `</span>` + `<span class="canvas-slash-opt-source">${owner}</span>` + `</div>`;
    }).join("");
    el.querySelectorAll(".canvas-slash-opt").forEach((row, i) => {
      row.addEventListener("mousedown", (e) => {
        e.preventDefault();
      });
      row.addEventListener("mouseenter", () => setActiveIndex(i));
      row.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!currentAnchor)
          return;
        const cmd = currentOptions[i];
        if (!cmd)
          return;
        if (!isValidSlashContext(currentAnchor)) {
          hideSuggest();
          return;
        }
        if (textareaHasUsage(currentAnchor, cmd)) {
          hideSuggest();
          return;
        }
        const label = suggestionLabel(cmd);
        applySuggestion(currentAnchor, label);
        const parsed = parseCommand(label);
        if (parsed)
          setIntent(parsed, "click");
        hideSuggest();
        window.dispatchEvent(new CustomEvent("canvas:slash-completions-changed"));
      });
    });
    updateActiveDom();
  };
  const setActiveIndex = (i) => {
    if (currentOptions.length === 0) {
      activeIndex = -1;
      updateActiveDom();
      notifyActive();
      return;
    }
    const clamped = Math.max(0, Math.min(currentOptions.length - 1, i));
    if (clamped === activeIndex)
      return;
    activeIndex = clamped;
    updateActiveDom();
    scrollActiveIntoView();
    notifyActive();
  };
  const scrollActiveIntoView = () => {
    if (activeIndex < 0)
      return;
    const row = el.querySelector(`#canvas-slash-opt-${activeIndex}`);
    row?.scrollIntoView({ block: "nearest" });
  };
  const getActiveCommand = () => {
    if (activeIndex < 0 || activeIndex >= currentOptions.length)
      return null;
    return currentOptions[activeIndex];
  };
  renderRows();
  position(el, textarea);
  attachViewportListeners(() => currentAnchor, () => currentEl);
  attachOutsideDismiss();
  _currentController = {
    setActiveIndex,
    getActiveIndex: () => activeIndex,
    getActiveCommand,
    scrollActiveIntoView,
    isVisible: () => visible
  };
  return _currentController;
}
function hideSuggest() {
  const el = document.getElementById(SUGGEST_ID);
  if (el)
    el.remove();
  detachViewportListeners();
  detachOutsideDismiss();
  currentAnchor = null;
  currentEl = null;
  _currentController = null;
  hideGhost();
}
function isSuggestVisible() {
  return _currentController?.isVisible() === true;
}
function getSuggestController() {
  return _currentController;
}
function makeNoopController() {
  return {
    setActiveIndex: () => {},
    getActiveIndex: () => -1,
    getActiveCommand: () => null,
    scrollActiveIntoView: () => {},
    isVisible: () => false
  };
}
function getOrCreate() {
  let el = document.getElementById(SUGGEST_ID);
  if (el)
    return el;
  el = document.createElement("div");
  el.id = SUGGEST_ID;
  el.setAttribute("data-canvas-slash", "suggest");
  document.body.appendChild(el);
  return el;
}
function attachOutsideDismiss() {
  if (outsideDismissListener)
    return;
  outsideDismissListener = (e) => {
    if (!_currentController)
      return;
    const target = e.target;
    if (!(target instanceof Node))
      return;
    if (currentEl?.contains(target))
      return;
    hideSuggest();
  };
  document.addEventListener("mousedown", outsideDismissListener);
  document.addEventListener("pointerdown", outsideDismissListener);
  document.addEventListener("contextmenu", outsideDismissListener);
}
function detachOutsideDismiss() {
  if (!outsideDismissListener)
    return;
  document.removeEventListener("mousedown", outsideDismissListener);
  document.removeEventListener("pointerdown", outsideDismissListener);
  document.removeEventListener("contextmenu", outsideDismissListener);
  outsideDismissListener = null;
}
function applyTextareaAriaBaseline(textarea) {
  if (textarea.getAttribute("role") !== "combobox") {
    textarea.setAttribute("role", "combobox");
    textarea.setAttribute("aria-autocomplete", "list");
    textarea.setAttribute("aria-haspopup", "listbox");
    textarea.setAttribute("aria-controls", SUGGEST_ID);
  }
}
function injectSuggestStyles() {
  injectStyles(STYLE_ID6, `
    #${SUGGEST_ID} {
      position: fixed;
      z-index: 10005; /* above Lumiverse modals (10001-10003) and toast (10004) */
      background: var(--lumiverse-bg-elevated);
      border: 1px solid var(--lumiverse-border);
      border-radius: var(--lumiverse-radius-md);
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 200px;
      max-width: min(420px, calc(100vw - 16px));
      max-height: min(240px, calc(35vh / var(--lumiverse-ui-scale, 1)));
      overflow-y: auto;
      font-family: var(--lumiverse-font-family);
      color: var(--lumiverse-text);
      box-shadow: var(--lumiverse-shadow-md);
      animation: canvas-slash-suggest-fade 160ms cubic-bezier(0.4, 0, 0.2, 1);
    }
    #${SUGGEST_ID} .canvas-slash-opt {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      border-radius: var(--lumiverse-radius);
      font-size: calc(13px * var(--lumiverse-font-scale, 1));
      color: var(--lumiverse-text);
      cursor: pointer;
      user-select: none;
      transition: background 120ms ease;
    }
    #${SUGGEST_ID} .canvas-slash-opt:hover {
      background: var(--lumiverse-fill-subtle);
    }
    #${SUGGEST_ID} .canvas-slash-opt[data-active="true"] {
      background: var(--lumiverse-primary-020);
      color: var(--lumiverse-text);
    }
    #${SUGGEST_ID} .canvas-slash-opt[data-active="true"] .canvas-slash-opt-name {
      color: var(--lumiverse-primary);
    }
    #${SUGGEST_ID} .canvas-slash-opt-body {
      display: flex;
      flex-direction: column;
      gap: 1px;
      flex: 1;
      min-width: 0;
    }
    #${SUGGEST_ID} .canvas-slash-opt-name {
      font-size: calc(13px * var(--lumiverse-font-scale, 1));
      font-weight: 500;
      color: var(--lumiverse-text);
      line-height: 1.3;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #${SUGGEST_ID} .canvas-slash-opt-desc {
      font-size: calc(11px * var(--lumiverse-font-scale, 1));
      color: var(--lumiverse-text-dim);
      line-height: 1.3;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #${SUGGEST_ID} .canvas-slash-opt-source {
      font-size: calc(10px * var(--lumiverse-font-scale, 1));
      color: var(--lumiverse-text-dim);
      padding: 2px 6px;
      border: 1px solid var(--lumiverse-border);
      border-radius: var(--lumiverse-radius);
      background: var(--lumiverse-fill-subtle);
      flex-shrink: 0;
      max-width: 80px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    @keyframes canvas-slash-suggest-fade {
      from { opacity: 0; transform: translateY(4px); }
      to   { opacity: 1; transform: translateY(0); }
    }
  `);
}
function escapeHtml2(s) {
  return s.replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c] ?? c);
}
function escapeAttr(s) {
  return escapeHtml2(s);
}
var SUGGEST_ID = "canvas-slash-suggest", STYLE_ID6 = "canvas-slash-suggest-styles", _currentController = null, outsideDismissListener = null, currentAnchor = null, currentEl = null;
var init_suggest = __esm(() => {
  init_ghost_text();
  init_intent();
});

// src/dom/selectors.ts
var SELECTOR_TEXTAREA = 'textarea[name="chat-message"]', SELECTOR_SEND_BTN = 'button[class*="sendBtn"]';

// src/slash/intercept.ts
function installIntercept(_ctx, callbacks) {
  const keydownHandler = (e) => {
    const target = e.target;
    if (!target || target.tagName !== "TEXTAREA")
      return;
    if (target.getAttribute("name") !== "chat-message")
      return;
    const ta = target;
    const popupVisible = isSuggestVisible();
    if (e.key === "Escape") {
      if (popupVisible) {
        e.preventDefault();
        e.stopPropagation();
        hideSuggest();
      }
      return;
    }
    if (e.isComposing)
      return;
    const ctrl = popupVisible ? getSuggestController() : null;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!ctrl)
        return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      ctrl.setActiveIndex(e.key === "ArrowDown" ? ctrl.getActiveIndex() + 1 : ctrl.getActiveIndex() - 1);
      return;
    }
    if (e.key === "ArrowRight") {
      if (!popupVisible || !ctrl)
        return;
      if (ta.selectionStart !== ta.value.length || ta.selectionEnd !== ta.value.length) {
        return;
      }
      if (!isValidSlashContext(ta)) {
        hideSuggest();
        return;
      }
      if (hasGhost() && acceptGhost(ta)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        hideSuggest();
        callbacks.onTextChange(ta.value);
        return;
      }
      const activeCmd = ctrl.getActiveCommand();
      if (!activeCmd)
        return;
      if (textareaHasUsage(ta, activeCmd)) {
        hideSuggest();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      applySuggestion(ta, suggestionLabel(activeCmd));
      hideSuggest();
      callbacks.onTextChange(ta.value);
      return;
    }
    if (e.key === "Tab") {
      if (!ctrl)
        return;
      const activeCmd = ctrl.getActiveCommand();
      if (!activeCmd) {
        hideSuggest();
        return;
      }
      if (!isValidSlashContext(ta)) {
        hideSuggest();
        return;
      }
      if (textareaHasUsage(ta, activeCmd)) {
        hideSuggest();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (hasGhost() && acceptGhost(ta)) {
        hideSuggest();
        callbacks.onTextChange(ta.value);
        return;
      }
      applySuggestion(ta, suggestionLabel(activeCmd));
      hideSuggest();
      callbacks.onTextChange(ta.value);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      if (popupVisible) {
        if (!ctrl) {
          hideSuggest();
          return;
        }
        const activeCmd = ctrl.getActiveCommand();
        if (!activeCmd) {
          hideSuggest();
          return;
        }
        if (!isValidSlashContext(ta)) {
          hideSuggest();
          return;
        }
        if (textareaHasUsage(ta, activeCmd)) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          hideSuggest();
          ta.focus();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (hasGhost() && acceptGhost(ta)) {
          const parsed = parseCommand(ta.value.trimEnd());
          if (parsed)
            setIntent(parsed, "enter-popup");
          hideSuggest();
          ta.focus();
          callbacks.onTextChange(ta.value);
          return;
        }
        const label = suggestionLabel(activeCmd);
        applySuggestion(ta, label);
        const parsed = parseCommand(label);
        if (parsed)
          setIntent(parsed, "enter-popup");
        hideSuggest();
        ta.focus();
        callbacks.onTextChange(ta.value);
        return;
      }
      clearIntent();
      const parsed = parseCommand(ta.value);
      if (parsed) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setSkipNextTextChange();
        setControlledValue(ta, "");
        hideSuggest();
        callbacks.onParsed(parsed, ta);
        return;
      }
    }
  };
  document.addEventListener("keydown", keydownHandler, true);
  const compositionStartHandler = () => {
    _isComposing = true;
  };
  const compositionEndHandler = (e) => {
    _isComposing = false;
    const target = e.target;
    if (!target || target.tagName !== "TEXTAREA")
      return;
    if (target.getAttribute("name") !== "chat-message")
      return;
    const ta = target;
    queueMicrotask(() => callbacks.onTextChange(ta.value));
  };
  document.addEventListener("compositionstart", compositionStartHandler, true);
  document.addEventListener("compositionend", compositionEndHandler, true);
  const clickHandler = (e) => {
    const target = e.target;
    if (!target)
      return;
    if (!target.closest(SELECTOR_SEND_BTN))
      return;
    const ta = document.querySelector(SELECTOR_TEXTAREA);
    if (!ta)
      return;
    let parsed = null;
    const intent = getIntent();
    if (intent) {
      const cmdPrefix = "/" + intent.command.name;
      if (ta.value.startsWith(cmdPrefix)) {
        const args = ta.value.startsWith(cmdPrefix + " ") ? ta.value.slice(cmdPrefix.length + 1) : intent.command.args;
        parsed = { name: intent.command.name, args };
      } else if (ta.value.trim() === "" || ta.value === "/") {
        parsed = intent.command;
      }
      clearIntent();
    }
    if (!parsed) {
      parsed = parseCommand(ta.value);
    }
    if (!parsed)
      return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    setSkipNextTextChange();
    setControlledValue(ta, "");
    hideSuggest();
    callbacks.onParsed(parsed, ta);
  };
  document.addEventListener("click", clickHandler, true);
  const touchHandler = (e) => {
    const target = e.target;
    if (!target)
      return;
    if (!target.closest(SELECTOR_SEND_BTN))
      return;
    const ta = document.querySelector(SELECTOR_TEXTAREA);
    if (!ta)
      return;
    let parsed = null;
    const intent = getIntent();
    if (intent) {
      const cmdPrefix = "/" + intent.command.name;
      if (ta.value.startsWith(cmdPrefix)) {
        const args = ta.value.startsWith(cmdPrefix + " ") ? ta.value.slice(cmdPrefix.length + 1) : intent.command.args;
        parsed = { name: intent.command.name, args };
      } else if (ta.value.trim() === "" || ta.value === "/") {
        parsed = intent.command;
      }
      clearIntent();
    }
    if (!parsed) {
      parsed = parseCommand(ta.value);
    }
    if (!parsed)
      return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    setSkipNextTextChange();
    setControlledValue(ta, "");
    hideSuggest();
    callbacks.onParsed(parsed, ta);
  };
  document.addEventListener("touchend", touchHandler, true);
  const inputHandler = (e) => {
    const target = e.target;
    if (!target || target.tagName !== "TEXTAREA")
      return;
    if (target.getAttribute("name") !== "chat-message")
      return;
    if (_isComposing)
      return;
    if (consumeSkipNextTextChange()) {
      return;
    }
    const value = target.value;
    reconcileWithTextarea(value);
    callbacks.onTextChange(value);
  };
  document.addEventListener("input", inputHandler, true);
  return () => {
    document.removeEventListener("keydown", keydownHandler, true);
    document.removeEventListener("click", clickHandler, true);
    document.removeEventListener("touchend", touchHandler, true);
    document.removeEventListener("input", inputHandler, true);
    document.removeEventListener("compositionstart", compositionStartHandler, true);
    document.removeEventListener("compositionend", compositionEndHandler, true);
    _isComposing = false;
    resetSkipNextTextChange();
    clearIntent();
    hideSuggest();
  };
}
var _isComposing = false;
var init_intercept = __esm(() => {
  init_intent();
  init_suggest();
  init_ghost_text();
});

// src/slash/builtin-help.ts
function makeHelpCommand(registry) {
  return {
    name: "help",
    description: "List all available slash commands",
    usage: "/help",
    owner: "canvas",
    category: "meta",
    handler: (_args, ctx) => {
      const cmds = registry.list();
      const lines = cmds.map((c) => `${c.usage ?? "/" + c.name}  —  ${c.description}`);
      ctx.toast("info", lines.join(`
`));
    }
  };
}

// src/slash/arg-completions.ts
function commandNameToken(text) {
  if (!text.startsWith("/"))
    return null;
  const spaceIdx = text.indexOf(" ");
  const end = spaceIdx >= 0 ? spaceIdx : text.length;
  const start = 1;
  return {
    start,
    end,
    typedPrefix: text.slice(start, end)
  };
}
function parseArgMode(text) {
  if (!text.startsWith("/"))
    return null;
  const spaceIdx = text.indexOf(" ");
  if (spaceIdx < 0)
    return null;
  const cmdName = text.slice(1, spaceIdx);
  if (!cmdName)
    return null;
  let argStart = spaceIdx + 1;
  while (argStart < text.length && /\s/.test(text[argStart])) {
    argStart++;
  }
  const argEnd = text.length;
  const argPrefix = text.slice(argStart, argEnd);
  return { cmdName, argPrefix, argStart, argEnd };
}
function filterPrefix(candidates, prefix) {
  if (prefix === "")
    return candidates.slice();
  const lower = prefix.toLowerCase();
  return candidates.filter((c) => c.toLowerCase().startsWith(lower));
}
function pickActive(candidates, activeIndex) {
  if (candidates.length === 0)
    return null;
  if (activeIndex < 0 || activeIndex >= candidates.length)
    return null;
  return candidates[activeIndex] ?? null;
}

// src/slash/commands/select/parser.ts
function parseSelectArgs(input) {
  if (typeof input !== "string")
    return { kind: "error", reason: "Input is not a string" };
  let trimmed = input.trim();
  const prefixMatch = /(?:^|\s)\/select(?=\s|$|\d)/i.exec(trimmed);
  if (prefixMatch) {
    trimmed = trimmed.slice(prefixMatch[0].length).replace(/^\s+/, "");
  }
  if (trimmed === "")
    return { kind: "error", reason: "No range provided" };
  if (/^all$/i.test(trimmed))
    return { kind: "all" };
  if (/^clear$/i.test(trimmed))
    return { kind: "clear" };
  const chunks = trimmed.split(",").map((c) => c.trim()).filter((c) => c !== "");
  if (chunks.length === 0)
    return { kind: "error", reason: "No range provided" };
  const indices = new Set;
  for (const chunk of chunks) {
    if (chunk.startsWith("-") || chunk.endsWith("-")) {
      return { kind: "error", reason: `Malformed range: "${chunk}"` };
    }
    if (chunk.includes("--")) {
      return { kind: "error", reason: `Malformed range: "${chunk}"` };
    }
    const normalized = chunk.replace(/\s+/g, "-");
    const parts = normalized.split("-").filter((p) => p !== "");
    let from;
    let to;
    if (parts.length === 1) {
      const n = parseIntStrict(parts[0]);
      if (n === null)
        return { kind: "error", reason: `Invalid number: "${parts[0]}"` };
      from = n;
      to = n;
    } else if (parts.length === 2) {
      const a = parseIntStrict(parts[0]);
      const b = parseIntStrict(parts[1]);
      if (a === null)
        return { kind: "error", reason: `Invalid number: "${parts[0]}"` };
      if (b === null)
        return { kind: "error", reason: `Invalid number: "${parts[1]}"` };
      from = Math.min(a, b);
      to = Math.max(a, b);
    } else {
      return { kind: "error", reason: `Malformed range: "${chunk}"` };
    }
    if (from < 0)
      return { kind: "error", reason: "Negative indices not allowed" };
    if (to - from + 1 > MAX_INDICES) {
      return { kind: "error", reason: `Range too large (max ${MAX_INDICES} indices)` };
    }
    for (let i = from;i <= to; i++)
      indices.add(i);
  }
  if (indices.size === 0)
    return { kind: "error", reason: "No valid indices parsed" };
  return { kind: "range", indices };
}
function parseIntStrict(s) {
  if (!/^\d+$/.test(s))
    return null;
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < 0)
    return null;
  return n;
}
var MAX_INDICES = 999999;

// src/slash/commands/select/extract.ts
function parseIndexFromText(text) {
  if (typeof text !== "string")
    return null;
  const trimmed = text.trim();
  const m = INDEX_RE.exec(trimmed);
  if (!m)
    return null;
  const n = parseInt(m[1], 10);
  if (!Number.isSafeInteger(n) || n < 0)
    return null;
  return n;
}
function readIndexInChat(row) {
  if (!row)
    return null;
  const pill = row.querySelector('[class*="metaPill"]');
  if (pill) {
    const seg = pill.querySelector('[class*="metaSegment"]');
    if (seg) {
      const n = parseIndexFromText(seg.textContent);
      if (n !== null)
        return n;
    }
  }
  return readIndexInChatFromFiber(row);
}
function readIndexInChatFromFiber(row) {
  const rootFiber = getFiberFromElement(row);
  if (!rootFiber)
    return null;
  let fiber = rootFiber;
  let depth = 0;
  const MAX_DEPTH = 20;
  while (fiber && depth < MAX_DEPTH) {
    const props = fiber.memoizedProps || fiber.pendingProps;
    if (props && typeof props === "object" && "message" in props) {
      const message = props.message;
      if (message && typeof message === "object" && "index_in_chat" in message) {
        const n = message.index_in_chat;
        if (typeof n === "number" && Number.isSafeInteger(n) && n >= 0) {
          return n;
        }
      }
    }
    fiber = fiber.return;
    depth++;
  }
  return null;
}
var INDEX_RE;
var init_extract = __esm(() => {
  init_fiber();
  INDEX_RE = /^#(\d+)/;
});

// src/slash/commands/select/selection.ts
function isSelectModeActive() {
  return document.querySelector(`[${SELECT_MODE_ATTR}="true"]`) !== null;
}
function ensureSelectMode() {
  if (isSelectModeActive())
    return;
  const candidates = document.querySelectorAll(SELECTOR_SELECT_TOGGLE);
  if (candidates.length === 0)
    return;
  for (const btn of Array.from(candidates)) {
    if (btn.closest(`[${SELECT_MODE_ATTR}]`)) {
      btn.click();
      return;
    }
  }
  candidates[0].click();
}
function clearSelection() {
  if (!isSelectModeActive())
    return;
  const candidates = document.querySelectorAll(SELECTOR_SELECT_TOGGLE);
  for (const btn of Array.from(candidates)) {
    if (btn.closest(`[${SELECT_MODE_ATTR}]`)) {
      btn.click();
      return;
    }
  }
  candidates[0]?.click();
}
function waitForSelectModeActive(timeoutMs = 200) {
  return new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      if (isSelectModeActive()) {
        resolve(true);
        return;
      }
      if (Date.now() - start > timeoutMs) {
        resolve(false);
        return;
      }
      requestAnimationFrame(tick);
    };
    tick();
  });
}
async function selectByVisualIndices(indices) {
  if (indices.size === 0) {
    clearSelection();
    return { matched: 0, unreadable: 0, missingIndices: [] };
  }
  ensureSelectMode();
  const ready = await waitForSelectModeActive();
  if (!ready) {
    dwarn("selectByVisualIndices: select mode did not activate within timeout");
    return { matched: 0, unreadable: 0, missingIndices: Array.from(indices) };
  }
  const matchedIndices = new Set;
  let unreadable = 0;
  let clicked = 0;
  const rows = document.querySelectorAll(SELECTOR_MESSAGE_ROW);
  for (const row of Array.from(rows)) {
    const idx = readIndexInChat(row);
    if (idx === null) {
      unreadable++;
      continue;
    }
    const shouldBeSelected = indices.has(idx);
    const isCurrentlySelected = /(?:^|\s|_)selected(?:_|$|\s)/.test(row.className);
    if (shouldBeSelected === isCurrentlySelected) {
      if (shouldBeSelected)
        matchedIndices.add(idx);
      continue;
    }
    row.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
    clicked++;
    if (shouldBeSelected)
      matchedIndices.add(idx);
  }
  const missingIndices = [];
  for (const i of indices) {
    if (!matchedIndices.has(i))
      missingIndices.push(i);
  }
  return { matched: matchedIndices.size, unreadable, missingIndices };
}
var SELECTOR_SELECT_TOGGLE = 'button[class*="toolbarBtn"]', SELECTOR_MESSAGE_ROW = '[data-component="BubbleMessage"]', SELECT_MODE_ATTR = "data-select-mode";
var init_selection = __esm(() => {
  init_extract();
  init_log();
});

// src/slash/commands/select/index.ts
function makeSelectCommands() {
  return [
    {
      name: "select",
      description: "Select a range of messages (Example: /select 15-30)",
      usage: "/select",
      owner: "canvas",
      category: "select",
      getArgCompletions: (prefix) => filterPrefix(SELECT_ARG_KEYWORDS, prefix),
      handler: async (args, ctx) => {
        const raw = args._raw ?? "";
        const parsed = parseSelectArgs(raw);
        if (!parsed) {
          ctx.toast("error", "Usage: /select <range>");
          return;
        }
        if (parsed.kind === "error") {
          ctx.toast("error", `Invalid /select args: ${parsed.reason}`);
          return;
        }
        switch (parsed.kind) {
          case "all":
            return handleAll(ctx);
          case "clear":
            return handleClear(ctx);
          case "range":
            return handleRange(ctx, parsed.indices);
        }
      }
    },
    {
      name: "select-all",
      description: "Select all loaded messages",
      usage: "/select-all",
      owner: "canvas",
      category: "select",
      handler: async (_args, ctx) => handleAll(ctx)
    },
    {
      name: "select-clear",
      description: "Clear the current selection",
      usage: "/select-clear",
      owner: "canvas",
      category: "select",
      handler: async (_args, ctx) => handleClear(ctx)
    }
  ];
}
async function handleAll(ctx) {
  const indices = new Set;
  const rows = document.querySelectorAll(SELECTOR_MESSAGE_ROW2);
  for (const row of Array.from(rows)) {
    const idx = readIndexInChat(row);
    if (idx !== null)
      indices.add(idx);
  }
  if (indices.size === 0) {
    ctx.toast("info", "No loaded messages to select");
    return;
  }
  const result = await selectByVisualIndices(indices);
  toastResult(ctx, result, "Selected all loaded messages");
}
function handleClear(ctx) {
  if (!isSelectModeActive()) {
    ctx.toast("info", "No active selection to clear");
    return;
  }
  clearSelection();
  ctx.toast("info", "Selection cleared");
}
async function handleRange(ctx, indices) {
  if (indices.size === 0) {
    ctx.toast("error", "Empty range");
    return;
  }
  const result = await selectByVisualIndices(indices);
  toastResult(ctx, result, null);
}
function toastResult(ctx, result, fallback) {
  const { matched, missingIndices, unreadable } = result;
  if (matched === 0) {
    if (missingIndices.length > 0) {
      ctx.toast("info", `None of the ${missingIndices.length} requested messages are loaded.`);
    } else if (unreadable > 0) {
      ctx.toast("error", `Could not read an index from ${unreadable} row(s)`);
    } else {
      ctx.toast("info", fallback ?? "No selection performed");
    }
    return;
  }
  if (missingIndices.length > 0) {
    ctx.toast("info", `Selected ${matched} messages. ${missingIndices.length} out of range.`);
  } else {
    ctx.toast("success", fallback ?? `Selected ${matched} messages`);
  }
}
var SELECTOR_MESSAGE_ROW2 = '[data-component="BubbleMessage"]', SELECT_ARG_KEYWORDS;
var init_select = __esm(() => {
  init_extract();
  init_selection();
  SELECT_ARG_KEYWORDS = ["all", "clear"];
});

// src/slash/commands/newchat/index.ts
function findToolsButton() {
  const selectors = [
    'button[title*="tools" i]',
    'button[title*="Tools" i]',
    'button[class*="actionBtn"]',
    "button svg"
  ];
  for (const selector of selectors) {
    const buttons = document.querySelectorAll(selector);
    for (const el of buttons) {
      const btn = el.closest("button") || el;
      if (btn instanceof HTMLElement) {
        const title = btn.getAttribute("title")?.toLowerCase() || "";
        const text = btn.textContent?.toLowerCase() || "";
        if (title.includes("tools") || text.includes("tools")) {
          return btn;
        }
      }
    }
  }
  const allButtons = document.querySelectorAll("button");
  for (const btn of Array.from(allButtons)) {
    const title = btn.getAttribute("title")?.toLowerCase() || "";
    const text = btn.textContent?.toLowerCase() || "";
    if (title.includes("tools") || text.includes("tools")) {
      return btn;
    }
  }
  return null;
}
function findNewChatButtonInPopover() {
  const buttons = document.querySelectorAll("button");
  for (const btn of Array.from(buttons)) {
    const text = btn.textContent?.trim().toLowerCase() || "";
    if (text.includes("new chat") || text.includes("newchat")) {
      const parent = btn.closest('[class*="popover"]') || btn.closest('[class*="popRow"]');
      if (parent) {
        return btn;
      }
    }
  }
  const svgButtons = document.querySelectorAll("button svg");
  for (const svg of Array.from(svgButtons)) {
    const btn = svg.closest("button");
    if (btn instanceof HTMLElement) {
      const text = btn.textContent?.trim().toLowerCase() || "";
      if (text.includes("new chat") || text.includes("newchat")) {
        return btn;
      }
    }
  }
  return null;
}
function makeNewChatCommand() {
  return {
    name: "new-chat",
    description: "Start a new chat with the currently selected character",
    usage: "/new-chat",
    owner: "canvas",
    category: "chat",
    handler: async (_args, ctx) => {
      ctx.setText("");
      const toolsButton = findToolsButton();
      if (!toolsButton) {
        ctx.toast("error", "Could not find tools button");
        return;
      }
      toolsButton.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const newChatButton = findNewChatButtonInPopover();
      if (!newChatButton) {
        ctx.toast("error", "Could not find New Chat button in popover");
        return;
      }
      newChatButton.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      ctx.toast("success", "New chat started");
    }
  };
}

// src/slash/commands/persona/index.ts
function extractPersonaLabel(text) {
  const t = text.trim();
  if (!t)
    return "";
  if (t.length > 1 && t[0].toLowerCase() === t[1].toLowerCase()) {
    return t.slice(1).trim();
  }
  return t;
}
function cacheValid(chatId) {
  return _cache !== null && _cache.chatId === chatId && Date.now() - _cache.fetchedAt < CACHE_TTL_MS3;
}
function getCachedNames(chatId) {
  if (cacheValid(chatId))
    return _cache.names;
  return [];
}
function warmPersonaCache(chatId) {
  if (_warming)
    return;
  if (cacheValid(chatId))
    return;
  const personaButton = findPersonaButton();
  if (!personaButton)
    return;
  _warming = true;
  const stop = capturePersonaPopoverNames((names) => {
    _cache = { chatId, names, fetchedAt: Date.now() };
    _warming = false;
    window.dispatchEvent(new CustomEvent("canvas:slash-completions-changed"));
  });
  personaButton.click();
  setTimeout(() => {
    if (_warming) {
      _warming = false;
      stop();
      if (!cacheValid(chatId)) {
        _cache = { chatId, names: [], fetchedAt: Date.now() - CACHE_TTL_MS3 + 1500 };
      }
    }
  }, 500);
}
function findPersonaButton() {
  const allButtons = document.querySelectorAll("button");
  for (const btn of Array.from(allButtons)) {
    const title = btn.getAttribute("title") || "";
    const titleLower = title.toLowerCase();
    if ((titleLower.includes("switch persona") || titleLower.includes("send as persona")) && !titleLower.startsWith("personas")) {
      return btn;
    }
  }
  return null;
}
function hidePopoversAsTheyAppear() {
  let resolved = false;
  const observer = new MutationObserver((mutations) => {
    if (resolved)
      return;
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (!(node instanceof HTMLElement))
          continue;
        if (node.getAttribute("data-canvas-slash"))
          continue;
        if (node.matches?.('[class*="popover"]')) {
          node.style.display = "none";
          resolved = true;
          observer.disconnect();
          return;
        }
        const child = node.querySelector?.('[class*="popover"]:not([data-canvas-slash])');
        if (child) {
          child.style.display = "none";
          resolved = true;
          observer.disconnect();
          return;
        }
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(() => {
    if (!resolved)
      observer.disconnect();
  }, 500);
  return () => {
    resolved = true;
    observer.disconnect();
  };
}
function capturePersonaPopoverNames(onNames) {
  let resolved = false;
  const observer = new MutationObserver((mutations) => {
    if (resolved)
      return;
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (!(node instanceof HTMLElement))
          continue;
        if (node.getAttribute("data-canvas-slash"))
          continue;
        let popover = null;
        if (node.matches?.('[class*="popover"]')) {
          popover = node;
        } else {
          popover = node.querySelector?.('[class*="popover"]:not([data-canvas-slash])') ?? null;
        }
        if (!popover)
          continue;
        const names = [];
        const buttons = popover.querySelectorAll("button");
        for (const btn of Array.from(buttons)) {
          const raw = (btn.textContent ?? "").trim();
          if (!raw)
            continue;
          const lower = raw.toLowerCase();
          if (lower.includes("clear") || lower.includes("manage") || lower.includes("select")) {
            continue;
          }
          const label = extractPersonaLabel(raw);
          if (label && !names.some((n) => n.toLowerCase() === label.toLowerCase())) {
            names.push(label);
          }
        }
        popover.style.display = "none";
        resolved = true;
        observer.disconnect();
        onNames(names);
        try {
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
        } catch {}
        return;
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(() => {
    if (!resolved)
      observer.disconnect();
  }, 500);
  return () => {
    resolved = true;
    observer.disconnect();
  };
}
async function findPersonaItemByName(name) {
  const lower = name.toLowerCase();
  for (let i = 0;i < 100; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    const buttons = document.querySelectorAll("button");
    for (const btn of Array.from(buttons)) {
      const text = btn.textContent?.trim().toLowerCase() || "";
      if (text === lower) {
        return btn;
      }
      if (text.length > 1 && text.substring(1) === lower) {
        return btn;
      }
      if (text.length > 1 && text.substring(1).startsWith(lower)) {
        const withoutPrefix = text.substring(1);
        if (!withoutPrefix.includes("clear") && !withoutPrefix.includes("manage") && !withoutPrefix.includes("select")) {
          return btn;
        }
      }
    }
  }
  return null;
}
function makePersonaCommand() {
  return {
    name: "persona",
    description: "Switch the active persona in the current chat (Example: /persona Bob)",
    usage: "/persona",
    owner: "canvas",
    category: "chat",
    getArgCompletions: (prefix, ctx) => {
      warmPersonaCache(ctx.chatId);
      return filterPrefix(getCachedNames(ctx.chatId), prefix);
    },
    handler: async (args, ctx) => {
      const personaName = args._raw?.trim();
      if (!personaName) {
        ctx.toast("error", "Usage: /persona <name>");
        ctx.setText("");
        return;
      }
      ctx.setText("");
      const personaButton = findPersonaButton();
      if (!personaButton) {
        ctx.toast("error", "Could not find persona button");
        return;
      }
      hidePopoversAsTheyAppear();
      personaButton.click();
      const target = await findPersonaItemByName(personaName);
      if (!target) {
        ctx.toast("error", `Persona not found: ${personaName}`);
        return;
      }
      target.click();
      await new Promise((r) => requestAnimationFrame(r));
      await new Promise((r) => requestAnimationFrame(r));
      ctx.toast("success", `Switched to persona: ${personaName}`);
    }
  };
}
var CACHE_TTL_MS3 = 60000, _cache = null, _warming = false;
var init_persona = () => {};

// src/slash/microtask.ts
function defer(fn) {
  return new Promise((resolve, reject) => {
    if (typeof MessageChannel === "function") {
      const ch = new MessageChannel;
      ch.port1.onmessage = () => {
        try {
          Promise.resolve(fn()).then(resolve, reject);
        } catch (e) {
          reject(e);
        }
      };
      ch.port2.postMessage(null);
    } else {
      queueMicrotask(() => {
        try {
          Promise.resolve(fn()).then(resolve, reject);
        } catch (e) {
          reject(e);
        }
      });
    }
  });
}

// src/slash/dispatch.ts
async function dispatchCommand(parsed, ctx, registry) {
  const cmd = registry.lookup(parsed.name);
  if (!cmd) {
    ctx.toast("error", `Unknown command: /${parsed.name}. Try /help.`);
    return;
  }
  const args = parseSimpleArgs(parsed.args);
  try {
    await defer(() => cmd.handler(args, ctx));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    ctx.toast("error", `/${cmd.name} failed: ${msg}`);
    dwarn(`${cmd.name} failed:`, e);
  }
}
function parseSimpleArgs(raw) {
  const out = {};
  if (!raw)
    return out;
  out._raw = raw;
  return out;
}
var init_dispatch2 = __esm(() => {
  init_log();
});

// src/slash/toast.tsx
function pushToast(kind, text) {
  const id = ++nextId;
  toasts = [...toasts, { id, kind, text }];
  listeners.forEach((l) => l(toasts));
  const timer = setTimeout(() => {
    _toastTimers.delete(timer);
    toasts = toasts.filter((t) => t.id !== id);
    listeners.forEach((l) => l(toasts));
  }, 4000);
  _toastTimers.add(timer);
}
function ToastSurface() {
  const [list, setList] = d2(toasts);
  y2(() => {
    listeners.add(setList);
    return () => {
      listeners.delete(setList);
    };
  }, []);
  return /* @__PURE__ */ u3("div", {
    class: "canvas-slash-toast-surface",
    "data-canvas-slash": "toast-surface",
    children: list.map((t) => /* @__PURE__ */ u3("div", {
      class: `canvas-slash-toast canvas-slash-toast--${t.kind}`,
      "data-kind": t.kind,
      children: t.text
    }, t.id))
  });
}
function handleToastEvent(e) {
  const { kind, text } = e.detail;
  pushToast(kind, text);
}
function mountToastSurface() {
  if (mounted)
    return unmountToastSurface;
  mounted = true;
  injectToastStyles();
  toastHostEl = document.createElement("div");
  toastHostEl.id = "canvas-slash-toast-host";
  document.body.appendChild(toastHostEl);
  R(k(ToastSurface, {}), toastHostEl);
  toastEventHandler = handleToastEvent;
  window.addEventListener("canvas:slash-toast", toastEventHandler);
  return unmountToastSurface;
}
function unmountToastSurface() {
  for (const timer of _toastTimers)
    clearTimeout(timer);
  _toastTimers.clear();
  if (toastHostEl) {
    toastHostEl.remove();
    toastHostEl = null;
  }
  if (toastEventHandler) {
    window.removeEventListener("canvas:slash-toast", toastEventHandler);
    toastEventHandler = null;
  }
  mounted = false;
  toasts = [];
}
function injectToastStyles() {
  injectStyles(STYLE_ID7, `
    .canvas-slash-toast-surface {
      position: fixed;
      bottom: 16px;
      right: 16px;
      z-index: 10004;
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-width: 400px;
      pointer-events: none;
    }
    .canvas-slash-toast {
      background: var(--lumiverse-bg-elevated);
      border: 1px solid var(--lumiverse-border);
      border-left-width: 3px;
      border-left-style: solid;
      border-radius: var(--lumiverse-radius);
      padding: 8px 12px;
      font-family: var(--lumiverse-font-family);
      font-size: calc(13px * var(--lumiverse-font-scale, 1));
      color: var(--lumiverse-text);
      white-space: pre-wrap;
      box-shadow: var(--lumiverse-shadow-md);
      pointer-events: auto;
    }
    .canvas-slash-toast--error  { border-left-color: var(--lumiverse-danger); }
    .canvas-slash-toast--success { border-left-color: var(--lumiverse-success); }
    /* --lumiverse-info is referenced with a #42a5f5 fallback in core modals
       (InputArea.tsx:2705, RegexEditorModal.module.css, etc.). Preserved
       here for consistency; the var is not defined in variables.css. */
    .canvas-slash-toast--info   { border-left-color: var(--lumiverse-info, #42a5f5); }
  `);
}
var STYLE_ID7 = "canvas-slash-toast-styles", nextId = 0, listeners, toasts, _toastTimers, mounted = false, toastHostEl = null, toastEventHandler = null;
var init_toast = __esm(() => {
  init_preact_module();
  init_hooks_module();
  init_jsxRuntime_module();
  listeners = new Set;
  toasts = [];
  _toastTimers = new Set;
});

// src/slash/runtime.ts
function isSlashCommandDef(x) {
  return typeof x === "object" && x !== null && "name" in x && typeof x.name === "string" && "description" in x && typeof x.description === "string" && "owner" in x && typeof x.owner === "string" && "handler" in x && typeof x.handler === "function";
}
function argCompletionRows(cmd, candidates) {
  return candidates.map((c) => ({
    name: c,
    description: "Complete argument",
    owner: cmd.owner,
    usage: `/${cmd.name} ${c}`,
    handler: cmd.handler,
    category: cmd.category
  }));
}
function attachSlashRuntime(ctx) {
  const registry = new CommandRegistry;
  registry.register(makeHelpCommand(registry));
  for (const cmd of makeSelectCommands()) {
    registry.register(cmd);
  }
  registry.register(makeNewChatCommand());
  registry.register(makePersonaCommand());
  const unregisterByName = new Map;
  let lastActiveIndex = null;
  const slashCtx = {
    get chatId() {
      return ctx.getActiveChat()?.chatId ?? "";
    },
    setText: (text) => {
      const ta = document.querySelector(SELECTOR_TEXTAREA);
      if (!ta)
        return;
      setControlledValue(ta, text);
    },
    toast: (kind, text) => {
      window.dispatchEvent(new CustomEvent("canvas:slash-toast", { detail: { kind, text } }));
    }
  };
  const syncGhost = (ta, fullArg, start, end, typedPrefix) => {
    if (!fullArg) {
      hideGhost();
      return;
    }
    setGhost(ta, {
      fullArg,
      range: { start, end },
      typedPrefix
    });
  };
  const onTextChange = (text) => {
    if (!text.startsWith("/")) {
      hideSuggest();
      lastActiveIndex = null;
      return;
    }
    const argMode = parseArgMode(text);
    if (argMode) {
      const cmd = registry.lookup(argMode.cmdName) ?? registry.lookup(argMode.cmdName.toLowerCase());
      if (cmd?.getArgCompletions) {
        const candidates = cmd.getArgCompletions(argMode.argPrefix, {
          chatId: slashCtx.chatId
        });
        if (candidates.length === 0) {
          hideSuggest();
          lastActiveIndex = null;
          return;
        }
        const ta = document.querySelector(SELECTOR_TEXTAREA);
        if (!ta)
          return;
        let activeIndex = 0;
        if (lastActiveIndex != null && lastActiveIndex >= 0 && lastActiveIndex < candidates.length && argMode.argPrefix.trim().length > 0) {
          activeIndex = lastActiveIndex;
        }
        lastActiveIndex = activeIndex;
        const rows = argCompletionRows(cmd, candidates);
        showSuggest(ta, rows, activeIndex, (i, activeCmd) => {
          lastActiveIndex = i;
          const fullArg = activeCmd?.name ?? pickActive(candidates, i);
          syncGhost(ta, fullArg, argMode.argStart, argMode.argEnd, argMode.argPrefix);
        });
        const fullArg = pickActive(candidates, activeIndex);
        syncGhost(ta, fullArg, argMode.argStart, argMode.argEnd, argMode.argPrefix);
        return;
      }
      if (cmd && !cmd.getArgCompletions) {
        hideSuggest();
        lastActiveIndex = null;
        return;
      }
    }
    const prefix = text.split(/\s/)[0].slice(1).toLowerCase();
    const matches = registry.list().filter((c) => c.name.toLowerCase().startsWith(prefix));
    if (matches.length === 0) {
      hideSuggest();
      lastActiveIndex = null;
      return;
    }
    const ta = document.querySelector(SELECTOR_TEXTAREA);
    if (!ta)
      return;
    const completionIdx = findCompletionCandidateIndex(matches, text);
    if (shouldHideForNonMatchingArgs(text, completionIdx >= 0)) {
      hideSuggest();
      lastActiveIndex = null;
      return;
    }
    const token = commandNameToken(text);
    if (!token) {
      hideSuggest();
      lastActiveIndex = null;
      return;
    }
    const { activeIndex, nextSticky } = resolveActiveIndex(matches, text, lastActiveIndex);
    lastActiveIndex = nextSticky;
    const activeCmd = matches[activeIndex] ?? null;
    showSuggest(ta, matches, activeIndex, (i, cmd) => {
      lastActiveIndex = i;
      syncGhost(ta, cmd?.name ?? null, token.start, token.end, token.typedPrefix);
    });
    syncGhost(ta, activeCmd?.name ?? null, token.start, token.end, token.typedPrefix);
  };
  const detachIntercept = installIntercept(ctx, {
    onParsed: (parsed) => {
      dispatchCommand(parsed, slashCtx, registry);
    },
    onTextChange
  });
  const unmountToast = mountToastSurface();
  const registerListener = (e) => {
    const detail = e.detail;
    if (isSlashCommandDef(detail?.command)) {
      const prior = unregisterByName.get(detail.command.name);
      if (prior)
        prior();
      const cleanup = registry.register(detail.command);
      unregisterByName.set(detail.command.name, cleanup);
    }
  };
  window.addEventListener("canvas:slash-register", registerListener);
  const unregisterListener = (e) => {
    const detail = e.detail;
    if (detail && typeof detail.name === "string") {
      const cleanup = unregisterByName.get(detail.name);
      if (cleanup) {
        cleanup();
        unregisterByName.delete(detail.name);
      }
    }
  };
  window.addEventListener("canvas:slash-unregister", unregisterListener);
  const completionsChangedListener = () => {
    const ta = document.querySelector(SELECTOR_TEXTAREA);
    if (!ta)
      return;
    if (!ta.value.startsWith("/"))
      return;
    onTextChange(ta.value);
  };
  window.addEventListener("canvas:slash-completions-changed", completionsChangedListener);
  return () => {
    unmountToast();
    detachIntercept();
    window.removeEventListener("canvas:slash-register", registerListener);
    window.removeEventListener("canvas:slash-unregister", unregisterListener);
    window.removeEventListener("canvas:slash-completions-changed", completionsChangedListener);
    unregisterByName.clear();
    registry.clear();
    hideGhost();
  };
}
var init_runtime = __esm(() => {
  init_intercept();
  init_select();
  init_persona();
  init_suggest();
  init_dispatch2();
  init_toast();
  init_ghost_text();
});

// src/drawerTabPosition/apply.ts
function applyDrawerTabPosition(settings, mainTab, secondaryTab) {
  if (mainTab && settings.mainDrawerTabOverrideVh !== undefined) {
    mainTab.style.marginTop = `${settings.mainDrawerTabOverrideVh}vh`;
  }
  if (secondaryTab && settings.secondaryDrawerTabOverrideVh !== undefined) {
    secondaryTab.style.marginTop = `${settings.secondaryDrawerTabOverrideVh}vh`;
  }
}

// src/drawerTabPosition/drag.ts
function pxToClampedVh(deltaPx, viewportHeight, currentVh, min = 0, max = 70) {
  const deltaVh = deltaPx / viewportHeight * 100;
  const newVh = currentVh + deltaVh;
  return Math.round(Math.min(max, Math.max(min, newVh)) * 10) / 10;
}
function parseVhFromStyle(s) {
  if (!s)
    return;
  const num = parseFloat(s);
  return isNaN(num) ? undefined : num;
}
function readCurrentVh(el) {
  const inline = el.style.marginTop;
  if (inline) {
    if (inline.endsWith("vh"))
      return parseFloat(inline);
    if (inline.endsWith("px"))
      return parseFloat(inline) / window.innerHeight * 100;
    return parseFloat(inline);
  }
  const computed = getComputedStyle(el).marginTop;
  const px = parseFloat(computed);
  if (isNaN(px))
    return 0;
  return px / window.innerHeight * 100;
}
function installDrawerTabDrag(el, role, onCommit, onLiveUpdate) {
  el.setAttribute("aria-label", "Drag to reposition");
  el.style.touchAction = "none";
  let startY = 0;
  let currentVh = 0;
  let isPointerDown = false;
  let hasCrossedThreshold = false;
  let dragInstalled = false;
  let pendingClickRemoval = null;
  const captureClick = (e) => {
    e.stopImmediatePropagation();
  };
  const removeCaptureClickNow = () => {
    if (dragInstalled) {
      el.removeEventListener("click", captureClick, true);
      dragInstalled = false;
    }
    if (pendingClickRemoval !== null) {
      clearTimeout(pendingClickRemoval);
      pendingClickRemoval = null;
    }
  };
  const onPointerDown = (e) => {
    e.preventDefault();
    isPointerDown = true;
    hasCrossedThreshold = false;
    startY = e.clientY;
    currentVh = readCurrentVh(el);
    document.body.style.userSelect = "none";
  };
  const onPointerMove = (e) => {
    if (!isPointerDown)
      return;
    const delta = e.clientY - startY;
    if (!hasCrossedThreshold) {
      if (Math.abs(delta) < 10)
        return;
      hasCrossedThreshold = true;
      if (!dragInstalled) {
        el.addEventListener("click", captureClick, true);
        dragInstalled = true;
      }
    }
    const newVh = pxToClampedVh(delta, window.innerHeight, currentVh);
    el.style.marginTop = `${newVh}vh`;
    el.setAttribute("aria-label", `Position: ${newVh}vh`);
    onLiveUpdate?.(newVh);
  };
  const cleanup = () => {
    if (dragInstalled) {
      if (pendingClickRemoval !== null)
        clearTimeout(pendingClickRemoval);
      pendingClickRemoval = setTimeout(() => {
        if (dragInstalled) {
          el.removeEventListener("click", captureClick, true);
          dragInstalled = false;
        }
        pendingClickRemoval = null;
      }, 0);
    }
    isPointerDown = false;
    hasCrossedThreshold = false;
    el.setAttribute("aria-label", "Drag to reposition");
    document.body.style.userSelect = "";
    startY = 0;
  };
  const onPointerUp = () => {
    if (hasCrossedThreshold) {
      const finalVh = parseVhFromStyle(el.style.marginTop) ?? currentVh;
      dlog(`[drawerTabDrag] ${role} pointerup finalVh=${finalVh}vh → onCommit`);
      onCommit(finalVh);
    }
    cleanup();
  };
  const onPointerCancel = () => {
    cleanup();
  };
  el.addEventListener("pointerdown", onPointerDown);
  document.addEventListener("pointermove", onPointerMove);
  document.addEventListener("pointerup", onPointerUp);
  document.addEventListener("pointercancel", onPointerCancel);
  return () => {
    removeCaptureClickNow();
    el.removeEventListener("pointerdown", onPointerDown);
    document.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerup", onPointerUp);
    document.removeEventListener("pointercancel", onPointerCancel);
    cleanup();
  };
}
var init_drag = __esm(() => {
  init_log();
});

// src/drawerTabPosition/index.ts
var init_drawerTabPosition = __esm(() => {
  init_drag();
});

// src/features/drawer-tab-position.ts
function getMainDrawerTab() {
  const canvasMain = document.querySelector(".sidebar-ux-main-mirror-wrapper .sidebar-ux-drawer-tab");
  if (canvasMain && document.documentElement.classList.contains("sidebar-ux-canvas-main-active")) {
    return canvasMain;
  }
  return document.querySelector('[class*="_drawerTab_"]:not(.sidebar-ux-drawer-tab)');
}
function getSecondaryDrawerTab() {
  return getSecondaryWrapper()?.querySelector(".sidebar-ux-drawer-tab");
}
var _dragInstalled, drawerTabDragFeature;
var init_drawer_tab_position = __esm(() => {
  init_state();
  init_cleanup();
  init_secondary();
  init_drawerTabPosition();
  init_drag();
  _dragInstalled = new WeakSet;
  drawerTabDragFeature = {
    id: "drawerTabDrag",
    init(_ctx) {
      if (!getSettings().drawerTabDrag)
        return;
      const observer = new MutationObserver(() => {
        const mainTab = getMainDrawerTab();
        if (mainTab && !_dragInstalled.has(mainTab)) {
          _dragInstalled.add(mainTab);
          const teardown = installDrawerTabDrag(mainTab, "main", (vh) => {
            setSettings({ mainDrawerTabOverrideVh: vh });
          });
          registerCleanup(teardown);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      registerCleanup(() => observer.disconnect());
      const mainTab = getMainDrawerTab();
      if (mainTab && !_dragInstalled.has(mainTab)) {
        _dragInstalled.add(mainTab);
        const teardown = installDrawerTabDrag(mainTab, "main", (vh) => {
          setSettings({ mainDrawerTabOverrideVh: vh });
        });
        registerCleanup(teardown);
      }
    },
    mount(_ctx) {
      if (!getSettings().drawerTabDrag)
        return;
      const secondaryTab = getSecondaryDrawerTab();
      if (secondaryTab && !_dragInstalled.has(secondaryTab)) {
        _dragInstalled.add(secondaryTab);
        const teardown = installDrawerTabDrag(secondaryTab, "secondary", (vh) => {
          const settings = getSettings();
          if (settings.mirrorCompactPosition) {
            setSettings({
              secondaryDrawerTabOverrideVh: vh,
              mainDrawerTabOverrideVh: vh
            });
          } else {
            setSettings({ secondaryDrawerTabOverrideVh: vh });
          }
        }, (vh) => {
          if (!getSettings().mirrorCompactPosition)
            return;
          const mainTab = getMainDrawerTab();
          if (mainTab)
            mainTab.style.marginTop = `${vh}vh`;
        });
        registerCleanup(teardown);
      }
      if (!isHorizontalStrip()) {
        applyDrawerTabPosition(getSettings(), getMainDrawerTab(), getSecondaryDrawerTab());
      }
    },
    apply(prev, next) {
      if (prev.drawerTabDrag === next.drawerTabDrag && prev.mainDrawerTabOverrideVh === next.mainDrawerTabOverrideVh && prev.secondaryDrawerTabOverrideVh === next.secondaryDrawerTabOverrideVh)
        return;
      if (isHorizontalStrip(next))
        return;
      applyDrawerTabPosition(next, getMainDrawerTab(), getSecondaryDrawerTab());
    }
  };
});

// src/features/registry.ts
function mountUnhideVanillaTabs() {
  if (_unhideVanillaTabsTeardown)
    return _unhideVanillaTabsTeardown;
  const stop = startUnhideVanillaTabs();
  const teardown = () => {
    stop();
    if (_unhideVanillaTabsTeardown === teardown) {
      _unhideVanillaTabsTeardown = null;
    }
  };
  _unhideVanillaTabsTeardown = teardown;
  return teardown;
}
function makeLayoutFacetFeature(id) {
  return {
    id,
    apply(prev, next) {
      if (prev[id] === true && next[id] === false) {
        cancelLayoutSave();
      }
    }
  };
}
function makeSlashFeature(attach) {
  let active = null;
  const slashFeature = {
    id: "slashCommandsEnabled",
    mount(ctx) {
      if (typeof window !== "undefined" && window.__slashCommandsActive)
        return;
      if (active)
        return active;
      active = attach(ctx);
      return active;
    },
    apply(_prev, next, ctx) {
      if (typeof window !== "undefined" && window.__slashCommandsActive)
        return;
      if (next.slashCommandsEnabled) {
        if (!active) {
          active = attach(ctx);
        }
      } else {
        if (active) {
          const detach = active;
          active = null;
          detach();
        }
      }
    }
  };
  const disableListener = () => {
    if (active) {
      const detach = active;
      active = null;
      detach();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("canvas:slash-disable", disableListener);
  }
  return {
    feature: slashFeature,
    alwaysCleanup() {
      if (active) {
        active();
        active = null;
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("canvas:slash-disable", disableListener);
      }
    },
    getActiveDetach: () => active
  };
}
function slashAlwaysCleanup() {
  _slashImpl.alwaysCleanup();
}
function alwaysCleanups() {
  return [
    unmountToastSurface,
    slashAlwaysCleanup,
    clearTabListPosition,
    clearDrawerLocation
  ];
}
var SHADOW_DISABLE_DESKTOP_ID = "sidebar-ux-shadow-disable-desktop", SHADOW_DISABLE_MOBILE_ID = "sidebar-ux-shadow-disable-mobile", shadowDisableCss = (media, width) => `
  @media (${media}-width: ${width}px) {
    .sidebar-ux-drawer, :has(> [data-spindle-mount="sidebar"]) {
      box-shadow: none !important;
    }
  }
`, _unhideVanillaTabsTeardown = null, unhideVanillaTabsFeature, debugFeature, _chatReflowTeardown = null, chatReflowFeature, welcomeReflowFeature, secondSidebarFeature, resizeSidebarsFeature, drawerSyncFeature, shadowsDesktopFeature, shadowsMobileFeature, persistDrawerOpenStateFeature, persistDrawerWidthFeature, _slashImpl, slashFeature, drawerLocationFeature, horizontalSplitFeature, tabPositionFeature, taskbarModeFeature, hideDrawerOpenCloseButtonsFeature, dragAndDropDrawerTabsFeature, osModeFeature, coreTabsHiddenFeature, optionsButtonLocationFeature, startButtonLocationFeature, startButtonAlwaysOnScreenEdgeFeature, startButtonAtStripTopFeature, osWindowControlsFeature, FEATURES;
var init_registry = __esm(() => {
  init_state();
  init_tab_list_dnd();
  init_log();
  init_os_mode();
  init_mode_reveal();
  init_panel_chrome();
  init_start_menu();
  init_chrome_locations();
  init_animation();
  init_fiber_scan();
  init_reflow();
  init_cleanup();
  init_secondary();
  init_handles();
  init_drawer_sync();
  init_layout_load();
  init_runtime();
  init_toast();
  init_tab_position();
  init_main_tab_pin();
  init_drawer_location();
  init_strip_gutter();
  init_buttons();
  init_main_mirror_drawer();
  init_dispatch();
  init_core_tabs();
  init_unhide_vanilla();
  init_drawer_tab_position();
  unhideVanillaTabsFeature = {
    id: "unhideVanillaTabs",
    mount() {
      return mountUnhideVanillaTabs();
    },
    apply(_prev, next) {
      if (next.unhideVanillaTabs) {
        if (!_unhideVanillaTabsTeardown) {
          registerCleanup(mountUnhideVanillaTabs());
        }
        return;
      }
      _unhideVanillaTabsTeardown?.();
    }
  };
  debugFeature = {
    id: "debugMode",
    apply(prev, next) {
      if (prev.debugMode === next.debugMode)
        return;
      setDebug(next.debugMode);
      if (next.debugMode) {
        installDebugEscapeHatch();
      } else {
        delete window.__canvasDebug;
      }
    }
  };
  chatReflowFeature = {
    id: "chatReflow",
    mount() {
      if (!getSettings().chatReflow)
        return;
      if (_chatReflowTeardown)
        return _chatReflowTeardown;
      _chatReflowTeardown = startReflowObserver();
      return _chatReflowTeardown;
    },
    apply(prev, next) {
      if (prev.chatReflow === next.chatReflow)
        return;
      if (next.chatReflow) {
        injectReflowStyles();
        updateChatReflow();
        if (!_chatReflowTeardown) {
          _chatReflowTeardown = startReflowObserver();
          registerCleanup(_chatReflowTeardown);
        }
      } else {
        clearChatMargins();
        if (!getSettings().welcomeReflow) {
          document.getElementById("sidebar-ux-reflow")?.remove();
        }
      }
    }
  };
  welcomeReflowFeature = {
    id: "welcomeReflow",
    mount() {
      if (!getSettings().welcomeReflow)
        return;
      if (_chatReflowTeardown) {
        injectReflowStyles();
        updateChatReflow();
        return;
      }
      _chatReflowTeardown = startReflowObserver();
      return _chatReflowTeardown;
    },
    apply(prev, next) {
      if (prev.welcomeReflow === next.welcomeReflow)
        return;
      if (next.welcomeReflow) {
        injectReflowStyles();
        updateChatReflow();
        if (!_chatReflowTeardown) {
          _chatReflowTeardown = startReflowObserver();
          registerCleanup(_chatReflowTeardown);
        }
      } else {
        clearWelcomeReflow();
        if (!getSettings().chatReflow) {
          document.getElementById("sidebar-ux-reflow")?.remove();
        }
      }
    }
  };
  secondSidebarFeature = {
    id: "secondSidebarEnabled",
    mount(_ctx, layout) {
      const s = getSettings();
      const initialWidth = s.persistDrawerWidth ? layout?.secondary?.width : undefined;
      const hasTabsToRestore = (layout?.detachedTabs?.length ?? 0) > 0;
      const initialOpen = !!(s.persistDrawerOpenState && layout?.secondary?.open === true && hasTabsToRestore);
      mountSecondarySidebar({ initialWidth, initialOpen });
      const teardown = () => {
        tearDownSecondarySidebar();
      };
      return teardown;
    },
    apply(prev, next) {
      if (prev.secondSidebarEnabled === next.secondSidebarEnabled)
        return;
      if (next.secondSidebarEnabled) {
        if (!getSecondaryWrapper()) {
          const s = getSettings();
          const layout = getDualLayoutSlot() ?? getLastLoadedLayout();
          const initialWidth = s.persistDrawerWidth ? layout?.secondary?.width : undefined;
          const hasTabsToRestore = (layout?.detachedTabs?.length ?? 0) > 0;
          const initialOpen = !!(s.persistDrawerOpenState && layout?.secondary?.open === true && hasTabsToRestore);
          mountSecondarySidebar({ initialWidth, initialOpen });
        }
      } else {
        tearDownSecondarySidebar();
      }
    }
  };
  resizeSidebarsFeature = {
    id: "resizeSidebars",
    mount() {
      mountResizeHandles();
      return () => {
        getMainDrawer()?.querySelector(".sidebar-ux-resize-handle")?.remove();
        const sec = getSecondaryWrapper()?.querySelector(".sidebar-ux-drawer");
        sec?.querySelector(".sidebar-ux-resize-handle")?.remove();
      };
    },
    apply() {
      refreshResizeHandles();
    }
  };
  drawerSyncFeature = {
    id: "mirrorCompactPosition",
    mount() {
      if (getSettings().mirrorCompactPosition)
        syncDrawerTabSettings();
    },
    apply(prev, next) {
      if (prev.mirrorCompactPosition !== next.mirrorCompactPosition) {
        if (next.mirrorCompactPosition) {
          syncDrawerTabSettings();
        } else {
          const drawerTab = getSecondaryWrapper()?.querySelector(".sidebar-ux-drawer-tab");
          if (drawerTab)
            drawerTab.style.marginTop = "";
        }
      }
    }
  };
  shadowsDesktopFeature = {
    id: "drawerShadowsDesktop",
    init() {
      if (!getSettings().drawerShadowsDesktop) {
        injectStyles(SHADOW_DISABLE_DESKTOP_ID, shadowDisableCss("min", 601));
      }
    },
    apply(prev, next) {
      if (prev.drawerShadowsDesktop === next.drawerShadowsDesktop)
        return;
      if (next.drawerShadowsDesktop) {
        document.getElementById(SHADOW_DISABLE_DESKTOP_ID)?.remove();
      } else {
        injectStyles(SHADOW_DISABLE_DESKTOP_ID, shadowDisableCss("min", 601));
      }
    }
  };
  shadowsMobileFeature = {
    id: "drawerShadowsMobile",
    init() {
      if (!getSettings().drawerShadowsMobile) {
        injectStyles(SHADOW_DISABLE_MOBILE_ID, shadowDisableCss("max", 600));
      }
    },
    apply(prev, next) {
      if (prev.drawerShadowsMobile === next.drawerShadowsMobile)
        return;
      if (next.drawerShadowsMobile) {
        document.getElementById(SHADOW_DISABLE_MOBILE_ID)?.remove();
      } else {
        injectStyles(SHADOW_DISABLE_MOBILE_ID, shadowDisableCss("max", 600));
      }
    }
  };
  persistDrawerOpenStateFeature = makeLayoutFacetFeature("persistDrawerOpenState");
  persistDrawerWidthFeature = makeLayoutFacetFeature("persistDrawerWidth");
  _slashImpl = makeSlashFeature(attachSlashRuntime);
  slashFeature = _slashImpl.feature;
  drawerLocationFeature = {
    id: "drawerLocation",
    unconditional: true,
    init() {
      initDrawerLocation();
    },
    mount() {
      return mountDrawerLocation();
    },
    apply(prev, next) {
      if (prev.drawerLocation === next.drawerLocation)
        return;
      cancelAllWrapperAnimations();
      reconcileDrawerLocation({ force: true });
      hideStartMenu({ immediate: true });
      reconcileChromeLocations();
    }
  };
  horizontalSplitFeature = {
    id: "horizontalSplit",
    apply() {
      syncHorizontalSplit();
    }
  };
  tabPositionFeature = {
    id: "moveControlsToOuterEdge",
    init() {
      applyTabListPosition(getSettings().moveControlsToOuterEdge);
    },
    apply(prev, next) {
      if (prev.moveControlsToOuterEdge === next.moveControlsToOuterEdge)
        return;
      if (prev.taskbarMode === next.taskbarMode && prev.osMode === next.osMode && isTaskbarModeEnabled(prev) !== isTaskbarModeEnabled(next)) {
        trackModeRevealWork(syncOsMobileDrawerMode().catch((err) => dwarn("[taskbar] mobile drawer sync failed:", err)));
      }
      if (prev.drawerLocation !== next.drawerLocation)
        return;
      applyTabListPosition(next.moveControlsToOuterEdge);
      reconcileTabListPin();
      reconcileMainTabListPin();
      updateChatReflow();
    }
  };
  taskbarModeFeature = {
    id: "taskbarMode",
    unconditional: true,
    mount(_ctx, _layout) {
      reconcileTabListPin();
      reconcileMainTabListPin();
      updateDrawerTabVisibility();
      updateStripGutters();
      updateChatReflow();
      return () => {
        applyTabListPin(false, { force: true });
        teardownMainPin();
        updateDrawerTabVisibility();
        clearStripGutters();
        updateChatReflow();
      };
    },
    apply(prev, next) {
      if (prev.osMode === next.osMode && isTaskbarModeEnabled(prev) !== isTaskbarModeEnabled(next)) {
        trackModeRevealWork(syncOsMobileDrawerMode().catch((err) => dwarn("[taskbar] mobile drawer sync failed:", err)));
      }
      if (prev.drawerLocation !== next.drawerLocation)
        return;
      const chrome = isTaskbarModeEnabled(next);
      applyMainTabListPin(chrome);
      applyTabListPin(chrome);
      updateDrawerTabVisibility();
      if (chrome) {
        updateStripGutters();
      } else {
        clearStripGutters();
      }
      updateChatReflow();
    }
  };
  hideDrawerOpenCloseButtonsFeature = {
    id: "hideDrawerOpenCloseButtons",
    mount() {
      updateDrawerTabVisibility();
      updateMainMirrorDrawerTabVisibility();
      return () => {
        updateDrawerTabVisibility();
        updateMainMirrorDrawerTabVisibility();
      };
    },
    apply() {
      updateDrawerTabVisibility();
      updateMainMirrorDrawerTabVisibility();
    }
  };
  dragAndDropDrawerTabsFeature = {
    id: "dragAndDropDrawerTabs",
    mount() {
      if (!isDragAndDropDrawerTabsEnabled())
        return;
      return installTabListDnd() ?? undefined;
    },
    apply(_prev, next) {
      if (isDragAndDropDrawerTabsEnabled(next)) {
        const teardown = installTabListDnd();
        if (teardown)
          registerCleanup(teardown);
      } else {
        tearDownTabListDnd();
      }
    }
  };
  osModeFeature = {
    id: "osMode",
    mount() {
      if (!isOsModeEnabled())
        return;
      mountPanelChrome();
      mountStartMenu();
      return () => {
        teardownPanelChrome();
        teardownStartMenu();
      };
    },
    apply(prev, next) {
      if (prev.osMode !== next.osMode) {
        applyOsModeChange(prev, next).catch((err) => {
          dwarn("[os] apply change failed:", err instanceof Error ? err.message : err);
        });
      }
      if (isOsModeEnabled(next)) {
        if (!isOsModeEnabled(prev)) {
          mountPanelChrome();
          mountStartMenu();
        }
      } else {
        teardownPanelChrome();
        teardownStartMenu();
      }
    }
  };
  coreTabsHiddenFeature = {
    id: "coreTabsHidden",
    apply(prev, next) {
      if (!prev.coreTabsHidden || next.coreTabsHidden)
        return;
      const model = getModel();
      if (!model || model.hidden.length === 0)
        return;
      const stranded = model.hidden.filter((key) => {
        const coreId = parseBuiltinKey(key);
        return !!coreId && isCoreTabId(coreId);
      });
      if (stranded.length === 0)
        return;
      dispatchBatch(stranded.map((key) => ({ t: "setHidden", key, hidden: false }))).then(() => {
        Promise.resolve().then(() => (init_configure_modal(), {})).then((m) => {
          if (isConfigureTabsModalOpen())
            refreshConfigureDraftFromLive();
        }).catch(() => {});
      }).catch(() => {});
    }
  };
  optionsButtonLocationFeature = {
    id: "optionsButtonLocation",
    unconditional: true,
    mount() {
      activateChromeLocations();
      return () => teardownChromeLocations();
    },
    apply() {
      reconcileChromeLocations();
    }
  };
  startButtonLocationFeature = {
    id: "startButtonLocation",
    unconditional: true,
    mount() {
      activateChromeLocations();
    },
    apply() {
      applyStartButtonLocationChange();
    }
  };
  startButtonAlwaysOnScreenEdgeFeature = {
    id: "startButtonAlwaysOnScreenEdge",
    unconditional: true,
    mount() {
      activateChromeLocations();
    },
    apply() {
      reconcileChromeLocations();
    }
  };
  startButtonAtStripTopFeature = {
    id: "startButtonAtStripTop",
    unconditional: true,
    mount() {
      activateChromeLocations();
    },
    apply() {
      reconcileChromeLocations();
    }
  };
  osWindowControlsFeature = {
    id: "osWindowControls",
    apply(prev, next) {
      if (prev.osWindowControls === next.osWindowControls)
        return;
      applyOsWindowControlsChange();
    }
  };
  FEATURES = [
    unhideVanillaTabsFeature,
    debugFeature,
    chatReflowFeature,
    welcomeReflowFeature,
    secondSidebarFeature,
    resizeSidebarsFeature,
    drawerSyncFeature,
    shadowsDesktopFeature,
    shadowsMobileFeature,
    persistDrawerOpenStateFeature,
    persistDrawerWidthFeature,
    slashFeature,
    drawerLocationFeature,
    horizontalSplitFeature,
    tabPositionFeature,
    taskbarModeFeature,
    hideDrawerOpenCloseButtonsFeature,
    osModeFeature,
    coreTabsHiddenFeature,
    startButtonLocationFeature,
    optionsButtonLocationFeature,
    startButtonAlwaysOnScreenEdgeFeature,
    startButtonAtStripTopFeature,
    osWindowControlsFeature,
    dragAndDropDrawerTabsFeature,
    drawerTabDragFeature
  ];
});

// src/settings/render.ts
function ensurePopover() {
  if (_popover)
    return _popover;
  try {
    if (typeof document === "undefined" || typeof document.createElement !== "function")
      return null;
    const pop = document.createElement("div");
    pop.className = "sidebar-ux-help-popover";
    pop.id = HELP_POPOVER_ID;
    pop.setAttribute("role", "tooltip");
    pop.setAttribute("hidden", "");
    const body = document.body;
    if (!body || typeof body.appendChild !== "function")
      return null;
    body.appendChild(pop);
    _popover = pop;
    return pop;
  } catch {
    return null;
  }
}
function isFinePointer() {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  } catch {
    return false;
  }
}
function installDismiss() {
  if (_uninstallDismiss)
    return;
  try {
    if (typeof document === "undefined" || typeof document.addEventListener !== "function")
      return;
    const onPointerDown = (ev) => {
      const target = ev.target;
      if (_anchor && target && typeof _anchor.contains === "function" && _anchor.contains(target))
        return;
      if (_popover && target && typeof _popover.contains === "function" && _popover.contains(target))
        return;
      closeHelp();
    };
    const onKey = (ev) => {
      if (ev.key === "Escape")
        closeHelp();
    };
    const onScrollOrResize = () => closeHelp();
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey, true);
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("scroll", onScrollOrResize, true);
      window.addEventListener("resize", onScrollOrResize);
    }
    _uninstallDismiss = () => {
      try {
        document.removeEventListener("pointerdown", onPointerDown, true);
        document.removeEventListener("keydown", onKey, true);
        if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
          window.removeEventListener("scroll", onScrollOrResize, true);
          window.removeEventListener("resize", onScrollOrResize);
        }
      } catch {}
    };
  } catch {}
}
function positionPopover(anchor, pop) {
  try {
    if (typeof anchor.getBoundingClientRect !== "function" || typeof pop.getBoundingClientRect !== "function")
      return;
    const a = anchor.getBoundingClientRect();
    pop.hidden = false;
    const p = pop.getBoundingClientRect();
    const vw = typeof window !== "undefined" && window.innerWidth || 360;
    const vh = typeof window !== "undefined" && window.innerHeight || 640;
    const gap = 8;
    let top = a.top - p.height - gap;
    if (top < gap)
      top = a.bottom + gap;
    if (top + p.height > vh - gap)
      top = Math.max(gap, vh - p.height - gap);
    let left = a.left + a.width / 2 - p.width / 2;
    left = Math.max(gap, Math.min(vw - p.width - gap, left));
    const uiScale = getUiScale();
    pop.style.position = "fixed";
    pop.style.top = `${Math.round(top / uiScale)}px`;
    pop.style.left = `${Math.round(left / uiScale)}px`;
  } catch {}
}
function openHelp(anchor, text) {
  if (_closeTimer) {
    clearTimeout(_closeTimer);
    _closeTimer = null;
  }
  if (_anchor && _anchor !== anchor)
    closeHelp();
  const pop = ensurePopover();
  if (!pop)
    return;
  _anchor = anchor;
  _open2 = true;
  pop.textContent = text;
  pop.hidden = false;
  try {
    pop.removeAttribute?.("hidden");
  } catch {}
  anchor.setAttribute("aria-expanded", "true");
  anchor.setAttribute("aria-describedby", HELP_POPOVER_ID);
  positionPopover(anchor, pop);
  installDismiss();
}
function closeHelp() {
  if (!_open2 && !_anchor)
    return;
  _open2 = false;
  _openedByFocus = false;
  const anchor = _anchor;
  const pop = _popover;
  _anchor = null;
  if (pop) {
    pop.hidden = true;
    try {
      pop.setAttribute?.("hidden", "");
    } catch {}
  }
  if (anchor) {
    anchor.setAttribute("aria-expanded", "false");
    try {
      anchor.removeAttribute?.("aria-describedby");
    } catch {}
  }
  if (_uninstallDismiss) {
    _uninstallDismiss();
    _uninstallDismiss = null;
  }
}
function disposeHelpLayer() {
  closeHelp();
  if (_closeTimer) {
    clearTimeout(_closeTimer);
    _closeTimer = null;
  }
  if (_popover) {
    try {
      _popover.remove?.();
      _popover.parentElement?.removeChild?.(_popover);
    } catch {}
    _popover = null;
  }
}
function refreshHelpPopover() {
  if (!_open2 || !_anchor || !_popover)
    return;
  const get = _tipGetters.get(_anchor);
  if (!get)
    return;
  const next = get();
  if (_popover.textContent !== next)
    _popover.textContent = next;
}
function buildHelpTip(label, getText) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "sidebar-ux-panel-help";
  btn.setAttribute("aria-label", `More info: ${label}`);
  btn.setAttribute("aria-expanded", "false");
  btn.textContent = "?";
  const open = () => openHelp(btn, getText());
  _tipGetters.set(btn, getText);
  btn.addEventListener("click", (ev) => {
    ev.preventDefault?.();
    ev.stopPropagation?.();
    if (_open2 && _anchor === btn) {
      if (_openedByFocus) {
        _openedByFocus = false;
        return;
      }
      closeHelp();
    } else {
      _openedByFocus = false;
      open();
    }
  });
  btn.addEventListener("pointerenter", () => {
    if (isFinePointer())
      open();
  });
  btn.addEventListener("pointerleave", () => {
    if (!isFinePointer())
      return;
    if (_anchor !== btn)
      return;
    if (_closeTimer)
      clearTimeout(_closeTimer);
    _closeTimer = setTimeout(() => {
      _closeTimer = null;
      if (_anchor === btn)
        closeHelp();
    }, 75);
  });
  btn.addEventListener("focus", () => {
    _openedByFocus = true;
    open();
  });
  btn.addEventListener("blur", () => {
    if (_anchor === btn)
      closeHelp();
  });
  btn.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape")
      closeHelp();
  });
  return btn;
}
function buildSettingRow(args) {
  const row = document.createElement("div");
  row.className = "sidebar-ux-panel-row";
  if (args.stacked)
    row.classList.add("sidebar-ux-panel-row-stacked");
  if (args.disabled)
    row.classList.add("sidebar-ux-panel-row-disabled");
  const text = document.createElement("div");
  text.className = "sidebar-ux-panel-row-text";
  const head = document.createElement("div");
  head.className = "sidebar-ux-panel-row-label-head";
  const label = document.createElement("div");
  label.className = "sidebar-ux-panel-row-label";
  label.textContent = args.label;
  head.appendChild(label);
  const hint = document.createElement("div");
  hint.className = "sidebar-ux-panel-row-hint";
  hint.textContent = args.hint ?? "";
  hint.hidden = true;
  head.appendChild(buildHelpTip(args.label, () => hint.textContent || ""));
  text.appendChild(head);
  text.appendChild(hint);
  row.appendChild(text);
  row.appendChild(args.control);
  return {
    row,
    setHint(next) {
      if (hint.textContent !== next)
        hint.textContent = next;
    },
    setDisabled(disabled) {
      row.classList.toggle("sidebar-ux-panel-row-disabled", disabled);
      try {
        args.control.setAttribute?.("aria-disabled", String(disabled));
      } catch {}
      const control = args.control;
      if (typeof control.disabled === "boolean")
        control.disabled = disabled;
    }
  };
}
function buildSegmentedControl(options, value, onChange) {
  const root = document.createElement("div");
  root.className = "sidebar-ux-panel-segmented";
  root.setAttribute("role", "radiogroup");
  let current = value;
  let controlDisabled = false;
  const optionDisabled = new Set;
  const entries = [];
  const render = () => {
    for (const { btn, value: v } of entries) {
      const active = v === current;
      const disabled = controlDisabled || optionDisabled.has(v);
      btn.classList.toggle("sidebar-ux-panel-segmented-btn-active", active);
      btn.setAttribute("aria-checked", String(active));
      btn.disabled = disabled;
      btn.setAttribute("aria-disabled", String(disabled));
      btn.tabIndex = active ? 0 : -1;
    }
  };
  const select = (next) => {
    if (next === current)
      return;
    current = next;
    render();
    onChange(next);
  };
  options.forEach((opt, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sidebar-ux-panel-segmented-btn";
    btn.setAttribute("role", "radio");
    if (opt.suffix && opt.label.endsWith(opt.suffix)) {
      btn.setAttribute("aria-label", opt.label);
      btn.textContent = opt.label.slice(0, opt.label.length - opt.suffix.length);
      const suffixEl = document.createElement("span");
      suffixEl.className = "sidebar-ux-panel-seg-label-suffix";
      suffixEl.textContent = opt.suffix;
      btn.appendChild(suffixEl);
    } else {
      btn.textContent = opt.label;
    }
    btn.addEventListener("click", () => {
      if (btn.disabled)
        return;
      select(opt.value);
    });
    btn.addEventListener("keydown", (ev) => {
      const forward = ev.key === "ArrowRight" || ev.key === "ArrowDown";
      const backward = ev.key === "ArrowLeft" || ev.key === "ArrowUp";
      if (!forward && !backward)
        return;
      ev.preventDefault();
      const dir = forward ? 1 : -1;
      let next = i;
      for (let step = 0;step < options.length; step++) {
        next = (next + dir + options.length) % options.length;
        const candidate = entries[next];
        if (!candidate || !candidate.btn.disabled)
          break;
      }
      const target = entries[next];
      if (!target || target.btn.disabled)
        return;
      target.btn.focus();
      select(target.value);
    });
    entries.push({ btn, value: opt.value });
    root.appendChild(btn);
  });
  render();
  return {
    root,
    refresh(next) {
      current = next;
      render();
    },
    setDisabled(disabled) {
      controlDisabled = disabled;
      render();
    },
    setOptionDisabled(value, disabled) {
      if (disabled)
        optionDisabled.add(value);
      else
        optionDisabled.delete(value);
      render();
    }
  };
}
function buildTileGroup(options, value, onChange, opts) {
  const root = document.createElement("div");
  root.className = "sidebar-ux-panel-modes";
  root.setAttribute("role", "radiogroup");
  let current = value;
  const entries = [];
  const render = () => {
    for (const { btn, value: v } of entries) {
      const active = v === current;
      btn.classList.toggle("sidebar-ux-panel-mode-selected", active);
      btn.setAttribute("aria-checked", String(active));
      btn.tabIndex = active ? 0 : -1;
    }
  };
  const select = (next) => {
    if (next === current && !opts?.allowReselect)
      return;
    current = next;
    render();
    onChange(next);
  };
  options.forEach((opt, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sidebar-ux-panel-mode";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-label", opt.caption ? `${opt.label} — ${opt.caption}` : opt.label);
    if (opt.icon) {
      const icon = document.createElement("span");
      icon.className = "sidebar-ux-panel-mode-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.innerHTML = opt.icon;
      btn.appendChild(icon);
    }
    const title = document.createElement("span");
    title.className = "sidebar-ux-panel-mode-title";
    title.textContent = opt.label;
    btn.appendChild(title);
    if (opt.caption) {
      const caption = document.createElement("span");
      caption.className = "sidebar-ux-panel-mode-caption";
      caption.textContent = opt.caption;
      btn.appendChild(caption);
    }
    btn.addEventListener("click", () => {
      if (btn.disabled)
        return;
      select(opt.value);
    });
    btn.addEventListener("keydown", (ev) => {
      const forward = ev.key === "ArrowRight" || ev.key === "ArrowDown";
      const backward = ev.key === "ArrowLeft" || ev.key === "ArrowUp";
      if (!forward && !backward)
        return;
      ev.preventDefault();
      const dir = forward ? 1 : -1;
      let next = i;
      for (let step = 0;step < options.length; step++) {
        next = (next + dir + options.length) % options.length;
        const candidate = entries[next];
        if (!candidate || !candidate.btn.disabled)
          break;
      }
      const target = entries[next];
      if (!target || target.btn.disabled)
        return;
      target.btn.focus();
      select(target.value);
    });
    entries.push({ btn, value: opt.value });
    root.appendChild(btn);
  });
  render();
  return {
    root,
    refresh(next) {
      current = next;
      render();
    },
    setDisabled(disabled) {
      for (const { btn } of entries) {
        btn.disabled = disabled;
        btn.setAttribute("aria-disabled", String(disabled));
      }
    }
  };
}
function buildToggleControl(value, onChange, disabled) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "sidebar-ux-panel-toggle" + (value ? " sidebar-ux-panel-toggle-on" : "");
  btn.setAttribute("role", "switch");
  btn.setAttribute("aria-checked", String(value));
  const knob = document.createElement("span");
  knob.className = "sidebar-ux-panel-toggle-knob";
  btn.appendChild(knob);
  btn.addEventListener("click", () => {
    if (disabled && disabled())
      return;
    const current = btn.getAttribute("aria-checked") === "true";
    onChange(!current);
  });
  return btn;
}
var HELP_POPOVER_ID = "sidebar-ux-help-popover", _popover = null, _anchor = null, _open2 = false, _closeTimer = null, _uninstallDismiss = null, _openedByFocus = false, _tipGetters;
var init_render = __esm(() => {
  init_start_menu_motion();
  _tipGetters = new WeakMap;
});

// src/settings/panel.ts
function clearSettingsPanelContext() {
  _settingsPanelCtx = null;
}
function _isMobileViewportForPanel() {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 600px)").matches;
  } catch {
    return false;
  }
}
function safeMainSide() {
  try {
    return _storeMod?.getMainDrawerSide() ?? "right";
  } catch {
    return "right";
  }
}
function safeMainSideOverride() {
  try {
    return _storeMod?.getMainDrawerSideOverride() ?? null;
  } catch {
    return null;
  }
}
function isStoreReady() {
  return _storeMod !== null;
}
function isModelReady() {
  try {
    return _dispatchMod?.getModel() != null;
  } catch {
    return false;
  }
}
function injectPanelStyles() {
  injectStyles(PANEL_STYLE_ID, `
    .sidebar-ux-panel-root {
      font-family: var(--lumiverse-font-family, sans-serif);
      color: var(--lumiverse-text);
      padding: 2px 0 10px;
      display: flex;
      flex-direction: column;
      gap: 20px;
      min-width: 0;
      /* Width-true container: the drawer is drag-resizable at ANY viewport
         width, so viewport media queries alone cannot detect a narrow
         drawer (see the @container blocks at the end of the sheet). */
      container-type: inline-size;
      container-name: canvas-settings;
    }
    .sidebar-ux-panel-header {
      padding: 2px 0 0;
      margin: 0;
    }
    /* Host panel h2 (ProductivitySettings.module.css) — 16px/650. */
    .sidebar-ux-panel-header-title {
      margin: 0;
      font-size: calc(16px * var(--lumiverse-font-scale, 1));
      font-weight: 650;
      line-height: 1.2;
      color: var(--lumiverse-text);
    }
    /* Host .cardMeta / small — 11px text-dim. */
    .sidebar-ux-panel-header-sub {
      margin-top: 3px;
      font-size: calc(11px * var(--lumiverse-font-scale, 1));
      line-height: 1.4;
      color: var(--lumiverse-text-dim, var(--lumiverse-text-muted));
    }
    .sidebar-ux-panel-track-warning {
      padding: 8px 10px;
      border-radius: 8px;
      font-size: calc(12px * var(--lumiverse-font-scale, 1));
      line-height: 1.4;
      color: var(--lumiverse-warning, #e0a040);
      background: color-mix(in srgb, var(--lumiverse-warning, #e0a040) 12%, transparent);
      border: 1px solid color-mix(in srgb, var(--lumiverse-warning, #e0a040) 35%, transparent);
    }
    .sidebar-ux-panel-track-warning[hidden] { display: none; }
    .sidebar-ux-panel-section { min-width: 0; }
    /* Host .subsectionTitle (SettingsModal.module.css) verbatim. */
    .sidebar-ux-panel-section-title {
      margin: 0 0 8px 2px;
      font-size: calc(12px * var(--lumiverse-font-scale, 1));
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--lumiverse-text-dim, var(--lumiverse-text-muted));
    }
    /* Trough-on-card: the Spindle extension shell card is already
       --lumiverse-fill-subtle, so groups step to --lumiverse-fill (host
       .segmented trough relationship) and the mode tiles stay fill-subtle
       to pop off the trough. */
    .sidebar-ux-panel-group {
      border: 1px solid var(--lumiverse-border);
      border-radius: var(--lumiverse-radius, 10px);
      background: var(--lumiverse-fill, color-mix(in srgb, var(--lumiverse-text) 4%, transparent));
      overflow: hidden;
    }
    .sidebar-ux-panel-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 11px 13px;
      min-width: 0;
      transition: background var(--lumiverse-transition-fast, 150ms ease),
        opacity var(--lumiverse-transition-fast, 150ms ease);
    }
    .sidebar-ux-panel-row + .sidebar-ux-panel-row,
    .sidebar-ux-panel-modes-wrap + .sidebar-ux-panel-row {
      border-top: 1px solid var(--lumiverse-border);
    }
    .sidebar-ux-panel-row:hover {
      background: var(--lumiverse-fill-hover, var(--lumiverse-fill-subtle));
    }
    .sidebar-ux-panel-row-disabled { opacity: 0.55; }
    /* Inline rows (toggles): the label column takes only what it needs and
       may shrink (wrapping); it must NOT grow, or it would soak up the free
       space the control needs (that pushed controls against the right edge
       and clipped their longest option — "Bot…"). */
    .sidebar-ux-panel-row-text { flex: 0 1 auto; min-width: 0; }
    .sidebar-ux-panel-row-label-head {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .sidebar-ux-panel-row-label {
      font-size: calc(13px * var(--lumiverse-font-scale, 1));
      font-weight: 500;
      line-height: 1.3;
      color: var(--lumiverse-text);
    }
    /* Hint text is the popover's source only — never painted inline. */
    .sidebar-ux-panel-row-hint { display: none; }
    /* Help button */
    .sidebar-ux-panel-help {
      position: relative;
      flex-shrink: 0;
      width: 16px;
      height: 16px;
      padding: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--lumiverse-border);
      border-radius: 50%;
      background: transparent;
      color: var(--lumiverse-text-dim, var(--lumiverse-text-muted));
      font-size: calc(10px * var(--lumiverse-font-scale, 1));
      font-weight: 700;
      line-height: 1;
      cursor: pointer;
      transition: background var(--lumiverse-transition-fast, 150ms ease),
        border-color var(--lumiverse-transition-fast, 150ms ease),
        color var(--lumiverse-transition-fast, 150ms ease);
    }
    .sidebar-ux-panel-help:hover,
    .sidebar-ux-panel-help[aria-expanded="true"] {
      border-color: var(--lumiverse-primary);
      background: var(--lumiverse-primary-020);
      color: var(--lumiverse-primary);
    }
    .sidebar-ux-panel-help:focus-visible {
      outline: 2px solid var(--lumiverse-primary);
      outline-offset: 2px;
    }
    /* Mode tiles — host .headerRow/.label (SpindleSettings) eyebrow + help
       line above the grid. (The old absolutely-positioned help chip sat on
       top of the selected tile's corner dot.) */
    .sidebar-ux-panel-modes-wrap { min-width: 0; }
    .sidebar-ux-panel-modes-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 13px 0;
    }
    .sidebar-ux-panel-modes-eyebrow {
      font-size: calc(11px * var(--lumiverse-font-scale, 1));
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--lumiverse-text-dim, var(--lumiverse-text-muted));
    }
    .sidebar-ux-panel-modes {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      padding: 10px 13px 12px;
      margin-bottom: 0;
    }
    .sidebar-ux-panel-mode {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 3px;
      min-height: 68px;
      padding: 10px 8px;
      border: 1px solid var(--lumiverse-border);
      border-radius: var(--lumiverse-radius-md, 10px);
      background: var(--lumiverse-fill-subtle, rgba(0,0,0,0.15));
      color: var(--lumiverse-text-muted);
      cursor: pointer;
      text-align: center;
      font-family: inherit;
      transition: background var(--lumiverse-transition-fast, 150ms ease),
        border-color var(--lumiverse-transition-fast, 150ms ease),
        color var(--lumiverse-transition-fast, 150ms ease);
      position: relative;
    }
    .sidebar-ux-panel-mode:hover:not(:disabled) {
      border-color: var(--lumiverse-border-hover);
      color: var(--lumiverse-text);
    }
    .sidebar-ux-panel-mode:not(.sidebar-ux-panel-mode-selected):active:not(:disabled) {
      background: var(--lumiverse-fill-hover, var(--lumiverse-fill-subtle));
    }
    .sidebar-ux-panel-mode-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: currentColor;
    }
    .sidebar-ux-panel-mode-icon svg { width: 18px; height: 18px; }
    .sidebar-ux-panel-mode-title {
      font-size: calc(12.5px * var(--lumiverse-font-scale, 1));
      font-weight: 600;
      line-height: 1.2;
      color: var(--lumiverse-text);
    }
    .sidebar-ux-panel-mode-caption {
      font-size: calc(11px * var(--lumiverse-font-scale, 1));
      line-height: 1.25;
      color: var(--lumiverse-text-dim, var(--lumiverse-text-muted));
    }
    .sidebar-ux-panel-mode-selected {
      border-color: var(--lumiverse-primary);
      background: var(--lumiverse-primary-020);
      color: var(--lumiverse-primary);
    }
    .sidebar-ux-panel-mode-selected .sidebar-ux-panel-mode-title {
      color: var(--lumiverse-primary);
    }
    .sidebar-ux-panel-mode-selected::after {
      content: '';
      position: absolute;
      top: 7px;
      right: 7px;
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--lumiverse-primary);
    }
    .sidebar-ux-panel-mode:focus-visible {
      outline: 2px solid var(--lumiverse-primary);
      outline-offset: 2px;
    }
    .sidebar-ux-panel-mode:disabled { opacity: 0.55; cursor: not-allowed; }
    /* Toggle — the one Canvas-invented binary control (unified spec shared
       with Configure Tabs): 36x20 border-box track, 14px knob inset 2px,
       16px travel. Knob colors: off = text on fill-strong, on =
       primary-contrast on primary (engine-emitted token — keep the #fff
       fallback). */
    .sidebar-ux-panel-toggle {
      flex-shrink: 0;
      position: relative;
      box-sizing: border-box;
      width: 36px;
      height: 20px;
      border-radius: 999px;
      background: var(--lumiverse-fill-strong, rgba(0,0,0,0.3));
      border: 1px solid var(--lumiverse-border);
      cursor: pointer;
      padding: 0;
      transition: background var(--lumiverse-transition-fast, 150ms ease),
        border-color var(--lumiverse-transition-fast, 150ms ease);
    }
    .sidebar-ux-panel-toggle-knob {
      position: absolute;
      top: 2px;
      left: 2px;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: var(--lumiverse-text);
      transition: transform var(--lumiverse-transition-fast, 150ms ease),
        background var(--lumiverse-transition-fast, 150ms ease);
      transition-timing-function: cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .sidebar-ux-panel-toggle-on {
      background: var(--lumiverse-primary);
      border-color: var(--lumiverse-primary);
    }
    .sidebar-ux-panel-toggle-on .sidebar-ux-panel-toggle-knob {
      transform: translateX(16px);
      background: var(--lumiverse-primary-contrast, #fff);
    }
    .sidebar-ux-panel-toggle:focus-visible {
      outline: 2px solid var(--lumiverse-primary);
      outline-offset: 2px;
    }
    /* Segmented control — REVERTED to the pre-refinement Canvas skin by user
       preference (flat cells + hairline dividers, 12px/600, primary-020
       active). The host .segmented pill-in-trough parity is deliberately
       NOT applied here; only the motion token + ellipsis fallback are kept
       from the 2026-09-23 pass. Radiogroup semantics stay ours (render.ts).
       The control lives in STACKED rows since 2026-09-23d (label above, full
       width below), so every option gets the whole row width; the flex rules
       below keep it usable if it is ever placed inline again. */
    .sidebar-ux-panel-segmented {
      display: flex;
      flex: 1 1 auto;
      min-width: 0;
      max-width: 100%;
      border-radius: 8px;
      background: var(--lumiverse-fill-subtle, rgba(0,0,0,0.15));
      border: 1px solid var(--lumiverse-border);
      overflow: hidden;
    }
    .sidebar-ux-panel-segmented-btn {
      flex: 1 1 0;
      min-width: 0;
      padding: 7px 10px;
      font-size: calc(12px * var(--lumiverse-font-scale, 1));
      font-weight: 600;
      font-family: inherit;
      text-align: center;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--lumiverse-text-muted);
      background: transparent;
      border: 0;
      cursor: pointer;
      transition: background var(--lumiverse-transition-fast, 150ms ease),
        color var(--lumiverse-transition-fast, 150ms ease);
    }
    .sidebar-ux-panel-segmented-btn:not(:last-child) {
      border-right: 1px solid var(--lumiverse-border);
    }
    .sidebar-ux-panel-segmented-btn:hover:not(:disabled) {
      color: var(--lumiverse-text);
      background: var(--lumiverse-fill-subtle, rgba(0,0,0,0.15));
    }
    .sidebar-ux-panel-segmented-btn-active {
      background: var(--lumiverse-primary-020, rgba(255,255,255,0.08));
      color: var(--lumiverse-primary);
    }
    .sidebar-ux-panel-segmented-btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
    .sidebar-ux-panel-segmented-btn:focus-visible {
      outline: 2px solid var(--lumiverse-primary);
      outline-offset: -2px;
    }
    /* Stacked segmented rows: label on top, control full width below — the
       host SettingsModal .field pattern (Chat → Content Width). Full-width
       buttons get real room for their longest option instead of sharing the
       row with the label column. The label takes the host .fieldLabel
       treatment (12px text-muted). Sits after the segmented base rules so
       the source pins keep matching the base block first. */
    .sidebar-ux-panel-row-stacked {
      flex-direction: column;
      align-items: stretch;
      gap: 8px;
    }
    .sidebar-ux-panel-row-stacked .sidebar-ux-panel-row-label {
      font-size: calc(12px * var(--lumiverse-font-scale, 1));
      color: var(--lumiverse-text-muted);
    }
    .sidebar-ux-panel-row-stacked > .sidebar-ux-panel-segmented {
      width: 100%;
      min-width: 0;
    }
    /* Help popover (body-level, fixed) */
    .sidebar-ux-help-popover {
      position: fixed;
      z-index: 10050;
      max-width: 260px;
      padding: 8px 10px;
      border: 1px solid var(--lumiverse-border);
      border-radius: var(--lumiverse-radius-md, 10px);
      background: var(--lumiverse-bg-elevated, var(--lumiverse-surface, #1a1a1e));
      color: var(--lumiverse-text);
      box-shadow: var(--lumiverse-shadow-md, 0 8px 24px rgba(0,0,0,0.4));
      font-size: calc(12px * var(--lumiverse-font-scale, 1));
      line-height: 1.45;
      animation: sidebar-ux-help-in var(--lumiverse-transition-fast, 150ms ease);
    }
    [data-glass] .sidebar-ux-help-popover {
      background: var(--lcs-glass-bg, var(--lumiverse-bg-elevated, #1a1a1e));
      backdrop-filter: blur(var(--lcs-glass-blur, 12px));
    }
    @keyframes sidebar-ux-help-in {
      from { opacity: 0; transform: translateY(2px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @media (prefers-reduced-motion: reduce) {
      .sidebar-ux-help-popover { animation: none; }
      .sidebar-ux-panel-row,
      .sidebar-ux-panel-toggle,
      .sidebar-ux-panel-toggle-knob,
      .sidebar-ux-panel-mode,
      .sidebar-ux-panel-help,
      .sidebar-ux-panel-segmented,
      .sidebar-ux-panel-segmented-btn { transition: none; }
      .sidebar-ux-panel-toggle-knob { transition-timing-function: linear; }
    }
    /* Narrow layouts: stack the control under the label. */
    @media (max-width: 600px), (pointer: coarse) {
      .sidebar-ux-panel-row {
        flex-direction: column;
        align-items: stretch;
        gap: 9px;
      }
      .sidebar-ux-panel-row > .sidebar-ux-panel-segmented { min-width: 0; width: 100%; }
      .sidebar-ux-panel-row > .sidebar-ux-panel-toggle { align-self: flex-end; }
      .sidebar-ux-panel-help { width: 20px; height: 20px; }
      /* Invisible hit expanders: the 16/20px help chip and the 36x20
         toggle are under the 24px minimum target. Inset stays small so
         the expander cannot steal the neighboring row's hits and barely
         clips at group edges (overflow:hidden). */
      .sidebar-ux-panel-toggle::before,
      .sidebar-ux-panel-help::before {
        content: '';
        position: absolute;
        inset: -4px;
      }
    }
    /* Tile captions only drop on phone-width viewports — a coarse tablet
       in portrait still needs the mode differentiators. */
    @media (max-width: 420px) {
      .sidebar-ux-panel-mode-caption { display: none; }
    }
    /* Width-true narrow-panel layout. A viewport media query cannot see a
       narrow drawer on a wide screen, which left segmented controls squeezed
       to the right and ellipsized ("Left Draw…" / "Bot…"). When the PANEL is
       narrow, stack the control under its label and give segmented controls
       the full row width. */
    @container canvas-settings (max-width: 420px) {
      .sidebar-ux-panel-row {
        flex-direction: column;
        align-items: stretch;
        gap: 9px;
      }
      .sidebar-ux-panel-row > .sidebar-ux-panel-segmented {
        min-width: 0;
        width: 100%;
      }
      .sidebar-ux-panel-row > .sidebar-ux-panel-toggle { align-self: flex-end; }
      .sidebar-ux-panel-help { width: 20px; height: 20px; }
    }
    /* Below this, even a full-width 3-option control cannot show "Left
       drawer"/"Right drawer"; drop the shared " drawer" suffix (the row
       label + aria-label + ? hint keep the full meaning). */
    @container canvas-settings (max-width: 300px) {
      .sidebar-ux-panel-seg-label-suffix { display: none; }
    }
  `);
}
function buildSettingsPanelDOM() {
  injectPanelStyles();
  const root = document.createElement("div");
  root.className = "sidebar-ux-panel-root";
  const header = document.createElement("div");
  header.className = "sidebar-ux-panel-header";
  const headerTitle = document.createElement("h2");
  headerTitle.className = "sidebar-ux-panel-header-title";
  headerTitle.textContent = "Canvas - Enhanced UI";
  header.appendChild(headerTitle);
  const headerSub = document.createElement("div");
  headerSub.className = "sidebar-ux-panel-header-sub";
  headerSub.textContent = "Drawers, taskbars, and layout — applied live.";
  header.appendChild(headerSub);
  root.appendChild(header);
  const trackWarning = document.createElement("div");
  trackWarning.className = "sidebar-ux-panel-track-warning";
  trackWarning.setAttribute("role", "alert");
  renderTrackWarning(trackWarning);
  root.appendChild(trackWarning);
  const makeToggle = (getValue, setValue, opts = {}) => {
    const btn = buildToggleControl(getValue(), (next) => setValue(next), opts.disabled);
    const refresh = () => {
      const v = getValue();
      btn.classList.toggle("sidebar-ux-panel-toggle-on", v);
      btn.setAttribute("aria-checked", String(v));
    };
    return { btn, refresh };
  };
  const section = (title) => {
    const sec = document.createElement("div");
    sec.className = "sidebar-ux-panel-section";
    const h = document.createElement("h3");
    h.className = "sidebar-ux-panel-section-title";
    h.textContent = title;
    sec.appendChild(h);
    const group = document.createElement("div");
    group.className = "sidebar-ux-panel-group";
    sec.appendChild(group);
    return { sec, group };
  };
  const appendRow = (group, handle) => {
    group.appendChild(handle.row);
    return handle;
  };
  const drawers = section("Drawers / Taskbars");
  const effectiveMode = () => {
    const s = getSettings();
    if (s.osMode)
      return "os";
    return isTaskbarModeEnabled(s) ? "taskbar" : "vanilla";
  };
  const selectMode = (mode) => {
    const seq = ++selectModeSeq;
    (async () => {
      if (mode === effectiveMode()) {
        if (mode !== "vanilla")
          return;
        if (!getSettings().taskbarMode)
          return;
      }
      const wasOs = getSettings().osMode;
      let willRestore = false;
      if (wasOs || mode === "os") {
        try {
          const om = await Promise.resolve().then(() => (init_os_mode(), {}));
          if (seq !== selectModeSeq)
            return;
          willRestore = mode === "os" ? osEntrySlotHasTabs() : osExitSlotHasTabs();
          if (willRestore) {
            const sdm = await Promise.resolve().then(() => (init_second_drawer_mode(), {}));
            if (seq !== selectModeSeq)
              return;
            const choice = await guardConfigureDirty();
            if (seq !== selectModeSeq)
              return;
            if (choice === "cancel") {
              refreshSettingsPanel();
              return;
            }
          }
        } catch (err) {
          dwarn("[settings-panel] mode dirty guard failed:", err);
        }
      }
      if (seq !== selectModeSeq)
        return;
      if (mode === "os") {
        setOsConfigureWillRestore(willRestore);
        setSettings({ osMode: true });
        return;
      }
      if (mode === "taskbar") {
        if (wasOs)
          setOsConfigureWillRestore(willRestore);
        setSettings({ osMode: false, taskbarMode: true, moveControlsToOuterEdge: true });
        return;
      }
      if (wasOs)
        setOsConfigureWillRestore(willRestore);
      setSettings({
        drawerLocation: "sides",
        osMode: false,
        taskbarMode: false,
        moveControlsToOuterEdge: false
      });
    })();
  };
  const modes = buildTileGroup(MODE_TILE_DEFS, effectiveMode(), (v) => selectMode(v), { allowReselect: true });
  modes.root.setAttribute("aria-label", "Chrome mode");
  {
    const modesWrap = document.createElement("div");
    modesWrap.className = "sidebar-ux-panel-modes-wrap";
    const modesHeader = document.createElement("div");
    modesHeader.className = "sidebar-ux-panel-modes-header";
    const modesEyebrow = document.createElement("span");
    modesEyebrow.className = "sidebar-ux-panel-modes-eyebrow";
    modesEyebrow.textContent = "Chrome mode";
    modesHeader.appendChild(modesEyebrow);
    modesHeader.appendChild(buildHelpTip("Chrome mode", () => MODE_TILES_HINT));
    modesWrap.appendChild(modesHeader);
    modesWrap.appendChild(modes.root);
    drawers.group.appendChild(modesWrap);
  }
  const drawerLocation = buildSegmentedControl([
    { value: "sides", label: "Sides" },
    { value: "top", label: "Top" },
    { value: "bottom", label: "Bottom" }
  ], getSettings().drawerLocation, (v) => setSettings({ drawerLocation: v }));
  drawerLocation.root.setAttribute("aria-label", "Drawer layout");
  const drawerLocationRow = appendRow(drawers.group, buildSettingRow({
    label: "Drawer layout",
    hint: DRAWER_LAYOUT_HINT,
    control: drawerLocation.root,
    stacked: true
  }));
  const drawerMode = buildSegmentedControl([
    { value: "single", label: "Single" },
    { value: "dual", label: "Dual" }
  ], getSettings().secondSidebarEnabled ? "dual" : "single", (v) => {
    Promise.resolve().then(() => (init_second_drawer_mode(), {})).then((m) => requestSecondDrawerMode(v === "dual")).catch((err) => {
      dwarn("[settings-panel] second-drawer-mode import failed:", err);
      setSettings({ secondSidebarEnabled: v === "dual" });
    }).finally(() => {
      refreshSettingsPanel();
    });
  });
  drawerMode.root.setAttribute("aria-label", "Drawer mode");
  const drawerModeRow = appendRow(drawers.group, buildSettingRow({
    label: "Drawer mode",
    hint: DRAWER_MODE_HINT,
    control: drawerMode.root,
    stacked: true
  }));
  const mainSide = buildSegmentedControl([
    { value: "left", label: "Left" },
    { value: "right", label: "Right" }
  ], safeMainSide(), (v) => {
    mainSide.refresh(v);
    (async () => {
      try {
        const m = _dispatchMod ?? await Promise.resolve().then(() => (init_dispatch(), exports_dispatch));
        _dispatchMod = m;
        const model = m.getModel();
        if (!model || model.side === v)
          return;
        await m.dispatch({ t: "swapSides" });
      } catch (err) {
        dwarn("[settings-panel] swap drawer side failed:", err);
        refreshSettingsPanel();
      }
    })();
  });
  mainSide.root.setAttribute("aria-label", "Main drawer side");
  const mainSideRow = appendRow(drawers.group, buildSettingRow({
    label: "Main drawer side",
    hint: MAIN_SIDE_HINT,
    control: mainSide.root,
    stacked: true
  }));
  const moveControlsToOuter = makeToggle(() => getSettings().moveControlsToOuterEdge, (v) => setSettings({ moveControlsToOuterEdge: v }));
  const moveControlsRow = appendRow(drawers.group, buildSettingRow({
    label: "Move tab strip to outer edge",
    hint: MOVE_CONTROLS_HINT,
    control: moveControlsToOuter.btn
  }));
  const hideDrawerTabToggle = makeToggle(() => getSettings().hideDrawerOpenCloseButtons, (v) => setSettings({ hideDrawerOpenCloseButtons: v }), { disabled: () => !getSettings().taskbarMode });
  const hideDrawerTabToggleRow = appendRow(drawers.group, buildSettingRow({
    label: "Hide drawer open/close buttons",
    hint: HIDE_BUTTONS_HINT,
    control: hideDrawerTabToggle.btn,
    disabled: !getSettings().taskbarMode
  }));
  const compact = makeToggle(() => getSettings().mirrorCompactPosition, (v) => setSettings({ mirrorCompactPosition: v }), { disabled: () => !getSettings().secondSidebarEnabled });
  const compactRow = appendRow(drawers.group, buildSettingRow({
    label: "Mirror drawer open/close buttons",
    hint: MIRROR_COMPACT_HINT,
    control: compact.btn,
    disabled: !getSettings().secondSidebarEnabled
  }));
  const optionsLocation = buildSegmentedControl([
    { value: "left", label: "Left drawer", suffix: " drawer" },
    { value: "right", label: "Right drawer", suffix: " drawer" },
    { value: "both", label: "Both" }
  ], displayChromeSide(getSettings().optionsButtonLocation, safeMainSide()), (v) => setSettings({ optionsButtonLocation: v }));
  optionsLocation.root.setAttribute("aria-label", "Options button location");
  optionsLocation.setDisabled(!isSettingsHydrated());
  const optionsLocationRow = appendRow(drawers.group, buildSettingRow({
    label: "Options button location",
    hint: OPTIONS_LOCATION_HINT,
    control: optionsLocation.root,
    stacked: true
  }));
  const startLocation = buildSegmentedControl([
    { value: "left", label: "Left drawer", suffix: " drawer" },
    { value: "right", label: "Right drawer", suffix: " drawer" },
    { value: "both", label: "Both" }
  ], displayChromeSide(getSettings().startButtonLocation, safeMainSide()), (v) => setSettings({ startButtonLocation: v }));
  startLocation.root.setAttribute("aria-label", "Start button location");
  const startLocationRow = appendRow(drawers.group, buildSettingRow({
    label: "Start button location",
    hint: START_LOCATION_HINT,
    control: startLocation.root,
    disabled: !getSettings().osMode,
    stacked: true
  }));
  const startEdge = makeToggle(() => getSettings().startButtonAlwaysOnScreenEdge, (v) => setSettings({ startButtonAlwaysOnScreenEdge: v }));
  const startEdgeRow = appendRow(drawers.group, buildSettingRow({
    label: "Start button always on screen edge",
    hint: START_EDGE_HINT,
    control: startEdge.btn,
    disabled: !isHorizontalStrip()
  }));
  const startStripTop = makeToggle(() => getSettings().startButtonAtStripTop, (v) => setSettings({ startButtonAtStripTop: v }));
  const startStripTopRow = appendRow(drawers.group, buildSettingRow({
    label: "Start button at top of tab strip",
    hint: START_STRIP_TOP_HINT,
    control: startStripTop.btn,
    disabled: isHorizontalStrip()
  }));
  const osWindowControls = makeToggle(() => getSettings().osWindowControls, (v) => setSettings({ osWindowControls: v }), { disabled: () => !getSettings().osMode });
  const osWindowControlsRow = appendRow(drawers.group, buildSettingRow({
    label: "Separate minimize and close controls",
    hint: OS_WINDOW_CONTROLS_HINT,
    control: osWindowControls.btn,
    disabled: !getSettings().osMode
  }));
  const coreTabsHidden = makeToggle(() => getSettings().coreTabsHidden, (v) => setSettings({ coreTabsHidden: v }), { disabled: () => !!getSettings().osMode });
  const coreTabsHiddenRow = appendRow(drawers.group, buildSettingRow({
    label: "Core tabs can be hidden",
    hint: CORE_TABS_HIDDEN_HINT,
    control: coreTabsHidden.btn
  }));
  const shadowsDesktop = makeToggle(() => getSettings().drawerShadowsDesktop, (v) => setSettings({ drawerShadowsDesktop: v }));
  appendRow(drawers.group, buildSettingRow({
    label: "Drawer shadows (desktop)",
    hint: SHADOWS_DESKTOP_HINT,
    control: shadowsDesktop.btn
  }));
  const shadowsMobile = makeToggle(() => getSettings().drawerShadowsMobile, (v) => setSettings({ drawerShadowsMobile: v }));
  appendRow(drawers.group, buildSettingRow({
    label: "Drawer shadows (mobile)",
    hint: SHADOWS_MOBILE_HINT,
    control: shadowsMobile.btn
  }));
  root.appendChild(drawers.sec);
  const layout = section("Layout");
  const chat = makeToggle(() => getSettings().chatReflow, (v) => setSettings({ chatReflow: v }));
  appendRow(layout.group, buildSettingRow({
    label: "Center the chat in the visible area",
    hint: CHAT_REFLOW_HINT,
    control: chat.btn
  }));
  const welcome = makeToggle(() => getSettings().welcomeReflow, (v) => setSettings({ welcomeReflow: v }));
  appendRow(layout.group, buildSettingRow({
    label: "Center the landing page in the visible area",
    hint: WELCOME_REFLOW_HINT,
    control: welcome.btn
  }));
  const dragAndDropDrawerTabs = makeToggle(() => getSettings().dragAndDropDrawerTabs, (v) => setSettings({ dragAndDropDrawerTabs: v }));
  appendRow(layout.group, buildSettingRow({
    label: "Drag and drop tabs",
    hint: DRAG_DROP_HINT,
    control: dragAndDropDrawerTabs.btn
  }));
  const resizeSidebars = makeToggle(() => getSettings().resizeSidebars, (v) => setSettings({ resizeSidebars: v }));
  appendRow(layout.group, buildSettingRow({
    label: "Drag to resize panels",
    hint: RESIZE_PANELS_HINT,
    control: resizeSidebars.btn
  }));
  root.appendChild(layout.sec);
  const persistence = section("Persistence");
  const persistOpen = makeToggle(() => getSettings().persistDrawerOpenState, (v) => setSettings({ persistDrawerOpenState: v }));
  appendRow(persistence.group, buildSettingRow({
    label: "Remember drawer open/close state",
    hint: PERSIST_OPEN_HINT,
    control: persistOpen.btn
  }));
  const persistWidth = makeToggle(() => getSettings().persistDrawerWidth, (v) => setSettings({ persistDrawerWidth: v }));
  appendRow(persistence.group, buildSettingRow({
    label: "Remember drag-to-resize",
    hint: PERSIST_WIDTH_HINT,
    control: persistWidth.btn
  }));
  root.appendChild(persistence.sec);
  const misc = section("Misc");
  const slash = makeToggle(() => getSettings().slashCommandsEnabled, (v) => setSettings({ slashCommandsEnabled: v }));
  appendRow(misc.group, buildSettingRow({
    label: "Enable slash commands",
    hint: SLASH_HINT,
    control: slash.btn
  }));
  const unhideVanillaTabs = makeToggle(() => getSettings().unhideVanillaTabs, (v) => setSettings({ unhideVanillaTabs: v }));
  appendRow(misc.group, buildSettingRow({
    label: "Keep all Lumiverse tabs available",
    hint: UNHIDE_VANILLA_TABS_HINT,
    control: unhideVanillaTabs.btn
  }));
  const debugMode = makeToggle(() => getSettings().debugMode, (v) => setSettings({ debugMode: v }));
  appendRow(misc.group, buildSettingRow({
    label: "Debug mode",
    hint: DEBUG_HINT,
    control: debugMode.btn
  }));
  root.appendChild(misc.sec);
  const refresh = () => {
    compact.refresh();
    moveControlsToOuter.refresh();
    osWindowControls.refresh();
    coreTabsHidden.refresh();
    hideDrawerTabToggle.refresh();
    dragAndDropDrawerTabs.refresh();
    resizeSidebars.refresh();
    chat.refresh();
    welcome.refresh();
    persistOpen.refresh();
    persistWidth.refresh();
    slash.refresh();
    unhideVanillaTabs.refresh();
    debugMode.refresh();
    shadowsDesktop.refresh();
    shadowsMobile.refresh();
    startEdge.refresh();
    startStripTop.refresh();
    const s = getSettings();
    modes.refresh(effectiveMode());
    modes.setDisabled(!isSettingsHydrated());
    drawerLocation.refresh(s.drawerLocation);
    drawerLocation.setDisabled(!isSettingsHydrated());
    drawerLocation.setOptionDisabled("sides", _isMobileViewportForPanel());
    drawerLocationRow.setDisabled(!isSettingsHydrated());
    const override = safeMainSideOverride();
    mainSide.refresh(override ?? safeMainSide());
    const sideLocked = !isSettingsHydrated() || !isStoreReady() || !isModelReady() || override !== null;
    mainSide.setDisabled(sideLocked);
    mainSideRow.setDisabled(sideLocked);
    mainSideRow.setHint(override !== null ? MAIN_SIDE_SWAP_HINT : MAIN_SIDE_HINT);
    drawerMode.refresh(s.secondSidebarEnabled ? "dual" : "single");
    const mobileTaskbar = (!!s.osMode || isTaskbarModeEnabled(s)) && _isMobileViewportForPanel();
    drawerMode.setDisabled(mobileTaskbar);
    drawerModeRow.setDisabled(mobileTaskbar);
    drawerModeRow.setHint(mobileTaskbar ? DRAWER_MODE_MOBILE_TASKBAR_HINT : DRAWER_MODE_HINT);
    {
      const d = !s.secondSidebarEnabled;
      compact.btn.disabled = d;
      compact.btn.style.cursor = d ? "not-allowed" : "pointer";
      compactRow.setDisabled(d);
      compactRow.setHint(d ? MIRROR_COMPACT_LOCK_HINT : MIRROR_COMPACT_HINT);
    }
    const horizontal = isHorizontalStrip();
    {
      const os = s.osMode;
      const d = horizontal || os;
      moveControlsToOuter.btn.disabled = d;
      moveControlsToOuter.btn.style.cursor = d ? "not-allowed" : "pointer";
      moveControlsRow.setDisabled(d);
      moveControlsRow.setHint(horizontal ? LOCATION_LOCK_HINT : os ? OS_MODE_TASKBAR_LOCK_HINT : MOVE_CONTROLS_HINT);
    }
    optionsLocation.refresh(displayChromeSide(s.optionsButtonLocation, safeMainSide()));
    optionsLocation.setDisabled(!isSettingsHydrated());
    optionsLocationRow.setDisabled(!isSettingsHydrated());
    {
      const d = !s.osMode;
      startLocation.refresh(displayChromeSide(s.startButtonLocation, safeMainSide()));
      startLocation.setDisabled(d || !isSettingsHydrated());
      startLocationRow.setDisabled(d);
      startLocationRow.setHint(d ? START_LOCATION_LOCK_HINT : START_LOCATION_HINT);
    }
    {
      const d = !horizontal;
      startEdge.btn.disabled = d;
      startEdge.btn.style.cursor = d ? "not-allowed" : "pointer";
      startEdgeRow.setDisabled(d);
      startEdgeRow.setHint(d ? START_EDGE_INERT_HINT : START_EDGE_HINT);
    }
    {
      const d = horizontal;
      startStripTop.btn.disabled = d;
      startStripTop.btn.style.cursor = d ? "not-allowed" : "pointer";
      startStripTopRow.setDisabled(d);
      startStripTopRow.setHint(d ? START_STRIP_TOP_INERT_HINT : START_STRIP_TOP_HINT);
    }
    {
      const os = !!s.osMode;
      coreTabsHidden.btn.disabled = os;
      coreTabsHidden.btn.style.cursor = os ? "not-allowed" : "pointer";
      coreTabsHiddenRow.setDisabled(os);
      coreTabsHiddenRow.setHint(os ? CORE_TABS_HIDDEN_OS_LOCK_HINT : CORE_TABS_HIDDEN_HINT);
    }
    {
      const d = !s.osMode;
      osWindowControls.btn.disabled = d;
      osWindowControls.btn.style.cursor = d ? "not-allowed" : "pointer";
      osWindowControlsRow.setDisabled(d);
      osWindowControlsRow.setHint(d ? OS_WINDOW_CONTROLS_LOCK_HINT : OS_WINDOW_CONTROLS_HINT);
    }
    {
      if (horizontal) {
        hideDrawerTabToggle.btn.disabled = true;
        hideDrawerTabToggle.btn.style.cursor = "not-allowed";
        hideDrawerTabToggle.btn.classList.add("sidebar-ux-panel-toggle-on");
        hideDrawerTabToggle.btn.setAttribute("aria-checked", "true");
        hideDrawerTabToggleRow.setDisabled(true);
        hideDrawerTabToggleRow.setHint(HIDE_BUTTONS_INERT_HINT);
      } else {
        const d = !s.taskbarMode;
        hideDrawerTabToggle.btn.disabled = d;
        hideDrawerTabToggle.btn.style.cursor = d ? "not-allowed" : "pointer";
        hideDrawerTabToggleRow.setDisabled(d);
        hideDrawerTabToggleRow.setHint(HIDE_BUTTONS_HINT);
      }
    }
  };
  refreshHelpPopover();
  return { root, refresh };
}
function mountSettingsPanel(ctx) {
  try {
    if (!ctx?.ui?.mount) {
      dwarn("mountSettingsPanel: ctx.ui.mount unavailable; settings panel will not be registered");
      return;
    }
    _settingsPanelCtx = ctx;
    const host = ctx.ui.mount("settings_extensions");
    if (!host)
      return;
    disposeHelpLayer();
    host.replaceChildren();
    const { root, refresh } = buildSettingsPanelDOM();
    host.appendChild(root);
    setPanelRefresh(refresh);
    refresh();
    Promise.resolve().then(() => (init_cleanup(), {})).then((m) => registerCleanup(disposeHelpLayer)).catch(() => {});
    dlog('Settings panel mounted into data-spindle-mount="settings_extensions"');
  } catch (err) {
    dwarn("mountSettingsPanel failed:", err);
  }
}
function applySettings(prev, next) {
  if (!_settingsPanelCtx)
    return;
  for (const feature of FEATURES) {
    if (!feature.apply)
      continue;
    if (prev[feature.id] === next[feature.id])
      continue;
    try {
      feature.apply(prev, next, _settingsPanelCtx);
    } catch (err) {
      dwarn(`applySettings: feature ${String(feature.id)} apply threw:`, err);
    }
  }
}
var selectModeSeq = 0, MODE_TILES_HINT = "Choose how much drawer UI Canvas adds. Vanilla keeps the stock Lumiverse drawers. Taskbar pins the tab strips to the screen edge, so tabs stay reachable even while the drawers are closed. OS mode gives every drawer a Start menu that lists every tab, plus minimize/close window controls.", DRAWER_LAYOUT_HINT = "Which screen edge the drawer tab strips sit on. Sides keeps a strip next to each drawer. Top or Bottom moves them into a single full-width strip and turns Taskbar mode on. On mobile, OS and Taskbar use the last Top/Bottom choice. Vanilla keeps its normal drawer handles and in-drawer tabs.", MAIN_SIDE_HINT = "Which side of the screen the main drawer opens from. It stays in sync with Lumiverse's own Display → Drawer side setting and with Configure Tabs → Swap drawer locations, so all three always agree.", MAIN_SIDE_SWAP_HINT = "Swapping drawer sides…", DRAWER_MODE_HINT = "Single shows one drawer, on one side of the screen. Dual adds a second drawer on the opposite side, with its own separate tabs. Each mode keeps its own saved layout, so switching back and forth restores what you had.", DRAWER_MODE_MOBILE_TASKBAR_HINT = "On phone-width screens, OS and Taskbar use only the main drawer. Choose Vanilla or a wider screen to use the second drawer.", MIRROR_COMPACT_HINT = "Matches the second drawer's open/close handle to the main drawer's size and vertical position, so the two line up. When off, the second drawer keeps its own handle size and position.", MIRROR_COMPACT_LOCK_HINT = "Only available in Dual mode. Switch Drawer mode to Dual to turn this on.", MOVE_CONTROLS_HINT = "Moves the tab strip from the drawer panel out to the screen edge, so tabs stay visible even while the drawer is closed. Taskbar mode and Top/Bottom layouts switch this on automatically.", LOCATION_LOCK_HINT = "Locked while Drawer layout is Top or Bottom: the full-width strip already sits on the screen edge, so there is nothing to move.", OS_MODE_TASKBAR_LOCK_HINT = "Locked while OS mode is on, because its window controls need the pinned strips. Turn OS mode off to change this.", OPTIONS_LOCATION_HINT = "Which drawer shows the Settings gear button. Left and Right mean that side of the screen; if no drawer is open there, the gear stays on the main drawer instead. Both puts a gear in each drawer.", START_LOCATION_HINT = "Which drawer shows the Start button. The Start menu still lists every tab from both drawers, wherever the button lives.", START_LOCATION_LOCK_HINT = "Only used in OS mode. Turn OS mode on to choose where the Start button appears.", START_EDGE_HINT = "Top/Bottom layout only: keeps the Start button at the outer end of the strip, right on the screen edge. When off, Start sits next to the tab buttons instead.", START_EDGE_INERT_HINT = "Only applies to the Top/Bottom layout — the side strips have no outer end to anchor to.", START_STRIP_TOP_HINT = "Sides layout only: lifts the Start button to the top of the vertical tab strip, above the tabs. The Settings gear button stays at the bottom. When off, Start sits in the bottom dock.", START_STRIP_TOP_INERT_HINT = 'Only applies to the Sides layout — the full-width strip has no separate top slot (use "Start button always on screen edge" there).', HIDE_BUTTONS_HINT = "Hides the small handle that opens and closes the drawer. Only available in Taskbar mode.", HIDE_BUTTONS_INERT_HINT = "Has no effect in the Top/Bottom layout: the full-width strip has no open/close handles, so they are always hidden there.", OS_WINDOW_CONTROLS_HINT = "On: every window header shows a minimize (–) and a close (X) button. Off: a single X button that minimizes, matching standard Lumiverse behavior. Either way you can close a window from its tab button’s right-click menu (long-press on touch).", OS_WINDOW_CONTROLS_LOCK_HINT = "Only used in OS mode. Turn OS mode on to change this.", CORE_TABS_HIDDEN_HINT = "Lets you hide built-in tabs (Profile, Reasoning, Loom, and so on) from Configure Tabs. OS mode turns it on automatically, because closing a built-in tab there only hides it — bring it back any time from the Start menu.", CORE_TABS_HIDDEN_OS_LOCK_HINT = "OS mode requires this on. Turn OS mode off to change it.", SHADOWS_DESKTOP_HINT = "Draws a soft shadow along the inner edge of open drawers on desktop-sized screens (wider than 600px), so they stand out from the page behind them.", SHADOWS_MOBILE_HINT = "Draws a soft shadow along the inner edge of open drawers on phone-sized screens (600px or narrower), so they stand out from the page behind them.", CHAT_REFLOW_HINT = "Nudges the chat column over by the width of any open drawer, so the conversation stays centered and no drawer covers it.", WELCOME_REFLOW_HINT = "Nudges the landing page over by the width of any open drawer, so your recent chats stay centered and no drawer covers them.", SLASH_HINT = "When on, typing / in the chat input opens the slash-command menu. Commands added by other extensions appear there too.", PERSIST_OPEN_HINT = "Remembers which drawers were open and which tab each one showed after a reload, so your layout comes back the way you left it.", PERSIST_WIDTH_HINT = "Remembers the width you dragged each drawer to after a reload, so panel sizes come back the way you left them.", DRAG_DROP_HINT = "Drag a tab button to reorder it or move it to the other drawer. Mouse: press and drag after a short move. Touch: press and hold, then drag. Available on desktop-sized screens (wider than 600px); on phones, use Configure Tabs instead.", RESIZE_PANELS_HINT = "Adds a thin grab bar to the inner edge of each drawer. Drag it to make the drawer wider or narrower.", DEBUG_HINT = "Writes [Canvas] messages to the browser console and enables window.__canvasDebug() for inspecting Canvas internals. Useful when reporting a bug — otherwise leave it off.", UNHIDE_VANILLA_TABS_HINT = "Keeps Lumiverse's hidden-tab list empty so Canvas can access every panel. Panels hidden in both places are unhidden in Canvas too; other Canvas-only Configure Tabs hides stay. Turning this off stops automatic un-hiding but does not re-hide panels already shown.", _settingsPanelCtx = null, _storeMod = null, _dispatchMod = null, PANEL_STYLE_ID = "sidebar-ux-panel-styles", MODE_TILE_DEFS;
var init_panel = __esm(() => {
  init_track_warning();
  init_state();
  init_log();
  init_registry();
  init_render();
  Promise.resolve().then(() => (init_store(), exports_store)).then((m) => {
    _storeMod = m;
    refreshSettingsPanel();
  }).catch(() => {});
  Promise.resolve().then(() => (init_dispatch(), exports_dispatch)).then((m) => {
    _dispatchMod = m;
    refreshSettingsPanel();
  }).catch(() => {});
  MODE_TILE_DEFS = [
    {
      value: "vanilla",
      label: "Vanilla mode",
      caption: "Stock Lumiverse drawers",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="7" height="16" rx="2"/><rect x="14" y="4" width="7" height="16" rx="2"/></svg>'
    },
    {
      value: "taskbar",
      label: "Taskbar mode",
      caption: "Strips pinned to the edge",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><path d="M7 6.5h.01"/></svg>'
    },
    {
      value: "os",
      label: "OS mode",
      caption: "Start menu + minimize/close",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8h18"/><path d="M6 6h.01"/><path d="M9 6h.01"/><path d="M9 16h6"/></svg>'
    }
  ];
});

// src/layout/mode-recovery.ts
function isMobileViewportLocal3() {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 600px)").matches;
  } catch {
    return false;
  }
}
function planModeRecovery(layout) {
  try {
    const s = getSettings();
    if (s.secondSidebarEnabled !== true)
      return null;
    const model = getModel();
    if (!model || model.secondary.length !== 0)
      return null;
    const topDetached = layout?.detachedTabs;
    if (Array.isArray(topDetached) && topDetached.length > 0)
      return null;
    const host = getHost();
    if (!host)
      return null;
    const slot = isOsModeEnabled() ? getOsDualLayoutSlot() : getDualLayoutSlot();
    if (!slot || !layoutHasTabs(slot))
      return null;
    if (!slotResolves(slot, (id) => host.findKey(id) ?? null))
      return null;
    if (s.osMode && isMobileViewportLocal3())
      return null;
    dlog("[mode-recovery] plan: recovering entering dual slot", {
      tabOrder: Array.isArray(slot.tabOrder) ? slot.tabOrder.length : 0,
      detached: Array.isArray(slot.detachedTabs) ? slot.detachedTabs.length : 0,
      osMode: s.osMode
    });
    return slot;
  } catch (err) {
    dwarn("[mode-recovery] planModeRecovery failed:", err);
    return null;
  }
}
async function recoverModeLayoutAtBoot(slot) {
  const bestEffortUnsuppress = async () => {
    try {
      await Promise.resolve().then(() => init_main_persist());
      unsuppressMainDrawer();
    } catch (err) {
      dwarn("[mode-recovery] unsuppressMainDrawer failed:", err);
    }
  };
  try {
    const host = getHost();
    const model = getModel();
    if (!host || !model) {
      dwarn("[mode-recovery] host/model gone; skipping boot recovery", {
        host: !!host,
        model: !!model
      });
      await bestEffortUnsuppress();
      return;
    }
    const s = getSettings();
    const facetOpen = !!s.persistDrawerOpenState;
    const facetWidth = !!s.persistDrawerWidth;
    dlog("[mode-recovery] restoring entering dual slot", {
      tabOrder: Array.isArray(slot.tabOrder) ? slot.tabOrder.length : 0,
      detached: Array.isArray(slot.detachedTabs) ? slot.detachedTabs.length : 0,
      facetOpen,
      facetWidth,
      osActive: isOsModeEnabled()
    });
    let result;
    try {
      result = await restoreSingleModeLayout(slot, host, {
        restoreOpen: facetOpen,
        restoreWidth: facetWidth,
        osActive: isOsModeEnabled(),
        persistWhilePending: false
      });
    } catch (err) {
      dwarn("[mode-recovery] restoreSingleModeLayout threw:", err);
      await bestEffortUnsuppress();
      return;
    }
    dlog("[mode-recovery] restore result", { ok: result.ok, reason: result.reason ?? null });
    if (!result.ok) {
      dwarn(`[mode-recovery] dual-layout restore partial: ${result.reason ?? "unknown"}`);
      await bestEffortUnsuppress();
    }
    if (slot.secondary?.open === true && facetOpen) {
      await applySecondaryGeometry(slot, facetWidth);
    }
  } catch (err) {
    dwarn("[mode-recovery] boot recovery failed:", err);
    await bestEffortUnsuppress();
  }
}
async function applySecondaryGeometry(slot, facetWidth) {
  try {
    const sec = await Promise.resolve().then(() => (init_secondary(), {}));
    if (!isSecondaryShellLive()) {
      dlog("[mode-recovery] secondary shell not present; geometry skipped");
      return;
    }
    if (facetWidth && typeof slot.secondary?.width === "number") {
      const widthPx = Math.ceil(clampSidebarWidth(slot.secondary.width));
      document.documentElement.style.setProperty(SECONDARY_WIDTH_VAR, `${widthPx}px`);
    }
    const hasTabsToRestore = Array.isArray(slot.detachedTabs) && slot.detachedTabs.length > 0;
    if (hasTabsToRestore) {
      openSecondarySidebar();
    }
    dlog("[mode-recovery] secondary geometry applied", {
      width: facetWidth ? slot.secondary?.width ?? null : null,
      opened: hasTabsToRestore
    });
  } catch (err) {
    dwarn("[mode-recovery] secondary geometry failed:", err);
  }
}
var init_mode_recovery = __esm(() => {
  init_log();
  init_state();
  init_dispatch();
  init_mode_profiles();
  init_layout_model();
});

// src/frontend.ts
init_boot_diag();

// src/setup.ts
init_panel();
init_track_warning();

// src/layout/main-restore.ts
init_log();
init_snapshot();

// src/layout/parse-layout.ts
init_log();
function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function parseLayoutBlob(input) {
  if (!isPlainObject(input)) {
    dlog("parseLayoutBlob: top-level is not an object");
    return null;
  }
  const out = {
    detachedTabs: []
  };
  if (typeof input.version === "string")
    out.version = input.version;
  if ("settings" in input)
    out.settings = input.settings;
  if (Array.isArray(input.hiddenTabIds)) {
    const ids = [];
    for (const id of input.hiddenTabIds) {
      if (typeof id === "string" && id.length > 0)
        ids.push(id);
    }
    out.hiddenTabIds = ids;
  }
  if (isPlainObject(input.primary)) {
    const p = input.primary;
    const primary = {};
    if (typeof p.open === "boolean")
      primary.open = p.open;
    if (typeof p.width === "number" && isFinite(p.width))
      primary.width = p.width;
    if (p.tabId === null || typeof p.tabId === "string")
      primary.tabId = p.tabId;
    out.primary = primary;
  }
  if (isPlainObject(input.secondary)) {
    const s = input.secondary;
    const secondary = {};
    if (typeof s.open === "boolean")
      secondary.open = s.open;
    if (typeof s.width === "number" && isFinite(s.width))
      secondary.width = s.width;
    if (s.activeTabId === null || typeof s.activeTabId === "string") {
      secondary.activeTabId = s.activeTabId;
    }
    out.secondary = secondary;
  }
  if (Array.isArray(input.detachedTabs)) {
    for (const row of input.detachedTabs) {
      if (!isPlainObject(row)) {
        dlog("parseLayoutBlob: dropping non-object detachedTabs entry");
        continue;
      }
      if (typeof row.tabId !== "string" || !row.tabId) {
        dlog("parseLayoutBlob: dropping detachedTabs entry without string tabId");
        continue;
      }
      out.detachedTabs.push(row);
    }
  } else if (input.detachedTabs !== undefined) {
    dlog("parseLayoutBlob: detachedTabs is not an array; treating as empty");
  }
  for (const key of Object.keys(input)) {
    if (key === "primary" || key === "secondary" || key === "detachedTabs" || key === "version" || key === "settings" || key === "hiddenTabIds") {
      continue;
    }
    out[key] = input[key];
  }
  return out;
}

// src/layout/main-restore.ts
function applyMainDrawer(layout) {
  const restoreOpen = isOpenStatePersistenceEnabled();
  const restoreWidth = isWidthPersistenceEnabled();
  if (layout != null) {
    const parsed = parseLayoutBlob(layout);
    if (!parsed) {
      dwarn("applyMainDrawer: layout blob failed validation; unsuppress only");
      Promise.resolve().then(() => (init_main_persist(), {})).then(({}) => {
        unsuppressMainDrawer();
      }).catch((err) => {
        dwarn("applyMainDrawer: unsuppressMainDrawer failed:", err);
      });
      return;
    }
    layout = parsed;
  }
  if (!restoreOpen && !restoreWidth) {
    Promise.resolve().then(() => (init_main_persist(), {})).then(({}) => {
      unsuppressMainDrawer();
    }).catch((err) => {
      dwarn("applyMainDrawer: unsuppressMainDrawer failed:", err);
    });
    return;
  }
  if (!layout || !layout.primary) {
    Promise.resolve().then(() => (init_main_persist(), {})).then(({}) => {
      unsuppressMainDrawer();
    }).catch((err) => {
      dwarn("applyMainDrawer: unsuppressMainDrawer failed:", err);
    });
    return;
  }
  Promise.resolve().then(() => (init_main_persist(), {})).then(({}) => {
    restoreMainDrawerFromDom(layout.primary.open === true, typeof layout.primary.tabId === "string" ? layout.primary.tabId : null, restoreWidth && typeof layout.primary.width === "number" ? layout.primary.width : undefined, { restoreOpen, restoreWidth });
  }).catch((err) => {
    dwarn("applyMainDrawer: restoreMainDrawerFromDom failed:", err);
    Promise.resolve().then(() => (init_main_persist(), {})).then(({}) => {
      unsuppressMainDrawer();
    }).catch((e2) => {
      dwarn("applyMainDrawer: unsuppress after restore failure also failed:", e2);
    });
  });
}

// src/setup.ts
init_layout_load();
init_layout_repo();
init_settings_repo();
init_tag_buttons();
init_buttons();
init_state();
init_registry();
init_mode_reveal();
init_cleanup();
init_main_persist();
init_mobile_exclusion();
init_drawer_sync();
init_drawer_observer();
init_secondary_drawer();

// src/tabs/ghost-tabs.ts
init_dispatch();
init_secondary();
init_active_tab();
init_buttons();
init_log();
init_ghost_presentation();
var _unsub = null;
var _unsubPresentation = null;
var _prevSecondary = [];
function setSecondaryGhostVisibility(key, pending) {
  if (typeof document === "undefined")
    return;
  let escaped;
  try {
    escaped = CSS.escape(key);
  } catch {
    return;
  }
  const scope = getSecondaryTabList() ?? getSecondaryWrapper();
  const btn = scope?.querySelector(`button[data-canvas-facade-key="${escaped}"]`);
  if (!btn)
    return;
  if (pending) {
    btn.setAttribute("data-canvas-ghost-pending", "true");
    return;
  }
  btn.removeAttribute("data-canvas-ghost-pending");
}
function droppedSecondaryKeys(prevSecondary, model) {
  const out = [];
  for (const key of prevSecondary) {
    if (model.secondary.includes(key))
      continue;
    if (model.primary.includes(key))
      continue;
    out.push(key);
  }
  return out;
}
function sweepGhostSecondaryButton(key) {
  if (typeof document === "undefined")
    return;
  let escaped;
  try {
    escaped = CSS.escape(key);
  } catch {
    return;
  }
  const scope = getSecondaryTabList() ?? getSecondaryWrapper();
  const btn = scope?.querySelector(`button[data-canvas-facade-key="${escaped}"]`);
  const liveId = btn?.getAttribute("data-tab-id") || "";
  const wasActive = !!liveId && getActiveSecondaryTabId() === liveId;
  dlog("[ghost-tabs] sweeping dead secondary tab", { key, liveId, wasActive });
  if (liveId) {
    let roots = [];
    try {
      roots = Array.from(document.querySelectorAll(`[data-canvas-moved="${CSS.escape(liveId)}"]`));
    } catch {}
    for (const root of roots)
      root.remove();
    removeSecondaryTabButton(liveId);
  } else {
    btn?.remove();
  }
  if (!wasActive)
    return;
  setActiveSecondaryTabId(null);
  const list = getSecondaryTabList();
  const remaining = list ? Array.from(list.querySelectorAll("button[data-tab-id]")).filter((el) => !(el instanceof HTMLElement && el.style.display === "none")).length : 0;
  if (remaining === 0) {
    closeSecondarySidebar();
    updateDrawerTabVisibility();
  }
}
function onModelCommit() {
  const model = getModel();
  if (!model)
    return;
  const prev = _prevSecondary;
  _prevSecondary = model.secondary;
  for (const key of droppedSecondaryKeys(prev, model)) {
    sweepGhostSecondaryButton(key);
  }
  for (const key of getGhostPresentationPendingKeys()) {
    if (!model.primary.includes(key) && !model.secondary.includes(key)) {
      setGhostPresentationPending(key, false);
    }
  }
}
function startGhostTabSweeper() {
  stopGhostTabSweeper();
  const model = getModel();
  _prevSecondary = model ? model.secondary : [];
  _unsub = onModelChanged(onModelCommit);
  _unsubPresentation = onGhostPresentationChanged(setSecondaryGhostVisibility);
  for (const key of getGhostPresentationPendingKeys()) {
    setSecondaryGhostVisibility(key, true);
  }
  return stopGhostTabSweeper;
}
function stopGhostTabSweeper() {
  if (_unsub) {
    _unsub();
    _unsub = null;
  }
  if (_unsubPresentation) {
    _unsubPresentation();
    _unsubPresentation = null;
  }
  _prevSecondary = [];
}

// src/setup.ts
init_tab_position();
init_main_mirror_drawer();

// src/context-menu/index.ts
init_store();
init_assignment();
init_dispatch();
init_state();
init_tab_context_menu();
init_buttons();
init_drawer_sync();
init_log();
function clampMenuToViewport(menu) {
  const uiScale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--lumiverse-ui-scale")) || 1;
  const rect = menu.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (rect.right > vw - 8) {
    menu.style.left = `${(vw - rect.width - 8) / uiScale}px`;
  }
  if (rect.bottom > vh - 8) {
    menu.style.top = `${(vh - rect.height - 8) / uiScale}px`;
  }
}
var _pendingTabInfo = null;
var _injected = false;
var _observer2 = null;
function findLumiverseContextMenu() {
  const last = document.body.lastElementChild;
  if (!last || last.tagName !== "DIV")
    return null;
  const style = getComputedStyle(last);
  if (style.position !== "fixed")
    return null;
  if (style.zIndex !== "11000")
    return null;
  if (!last.querySelector("button"))
    return null;
  return last;
}
function stampHostTabLabelsMenuItem(menu) {
  const buttons = Array.from(menu.querySelectorAll("button"));
  if (buttons.length === 0)
    return;
  const norm = (t) => (t ?? "").replace(/\s+/g, " ").trim().toLocaleLowerCase();
  const isLabelsLabel = (t) => t === "hide tab labels" || t === "show tab labels";
  const isConfigureLabel = (t) => t === "configure tabs";
  let btn = buttons.find((b) => isLabelsLabel(norm(b.textContent))) ?? null;
  if (!btn) {
    const looksLikeTabMenu = buttons.some((b) => isConfigureLabel(norm(b.textContent)));
    if (!looksLikeTabMenu) {
      dlog("[tabmove] stampHostTabLabelsMenuItem: skip non-tab menu");
      return;
    }
    btn = buttons[0] ?? null;
  }
  if (!btn)
    return;
  const show = isShowTabLabels();
  const label = show ? "Hide tab labels" : "Show tab labels";
  if (btn.textContent !== label) {
    btn.textContent = label;
  }
  btn.style.color = show ? "var(--lumiverse-error, #e54545)" : "var(--lumiverse-text)";
  dlog("[tabmove] stampHostTabLabelsMenuItem", { show, label });
}
function startObserver() {
  if (_observer2)
    return;
  _observer2 = new MutationObserver(() => {
    requestAnimationFrame(() => {
      const menu = findLumiverseContextMenu();
      if (!menu)
        return;
      if (menu.dataset.canvasLabelsSynced !== "1") {
        stampHostTabLabelsMenuItem(menu);
        menu.dataset.canvasLabelsSynced = "1";
      }
      if (_injected || !_pendingTabInfo) {
        if (!_pendingTabInfo)
          stopObserver();
        return;
      }
      injectCanvasItem(menu, _pendingTabInfo);
      _injected = true;
      _pendingTabInfo = null;
      stopObserver();
    });
  });
  _observer2.observe(document.body, { childList: true });
}
function stopObserver() {
  if (_observer2) {
    _observer2.disconnect();
    _observer2 = null;
  }
}
function appendMenuDivider(menu) {
  const divider = document.createElement("div");
  divider.style.cssText = "height:1px;margin:4px 8px;background:var(--lumiverse-border)";
  menu.appendChild(divider);
}
function dismissHostMenu() {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
}
function menuLooksLikeTabMenu(menu) {
  const norm = (t) => (t ?? "").replace(/\s+/g, " ").trim().toLocaleLowerCase();
  const buttons = Array.from(menu.querySelectorAll("button"));
  return buttons.some((b) => {
    const t = norm(b.textContent);
    return t === "hide tab labels" || t === "show tab labels" || t === "configure tabs";
  });
}
function appendCanvasMenuItem(menu, label, onClick) {
  const refBtn = menu.querySelector("button");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = label;
  if (refBtn) {
    const rs = getComputedStyle(refBtn);
    btn.style.cssText = [
      "display",
      "alignItems",
      "gap",
      "width",
      "padding",
      "border",
      "borderRadius",
      "background",
      "fontFamily",
      "cursor",
      "transition",
      "textAlign"
    ].map((p) => `${p.replace(/([A-Z])/g, "-$1").toLowerCase()}:${rs.getPropertyValue(p.replace(/([A-Z])/g, "-$1").toLowerCase())}`).join(";");
    btn.style.color = "var(--lumiverse-text)";
    btn.style.fontSize = "calc(12.5px * var(--lumiverse-font-scale, 1))";
  } else {
    btn.style.cssText = `
      display:flex;align-items:center;gap:8px;width:100%;
      padding:8px 12px;border:none;border-radius:6px;background:none;
      color:var(--lumiverse-text);
      font-size:calc(12.5px * var(--lumiverse-font-scale, 1));
      font-family:inherit;cursor:pointer;transition:background 120ms ease;
      text-align:left;
    `;
  }
  btn.addEventListener("mouseenter", () => {
    btn.style.background = "var(--lumiverse-fill, rgba(255, 255, 255, 0.06))";
  });
  btn.addEventListener("mouseleave", () => {
    btn.style.background = "none";
  });
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
    dismissHostMenu();
  });
  menu.appendChild(btn);
  return btn;
}
function injectCanvasItem(menu, info) {
  if (menu.dataset.canvasLabelsSynced !== "1") {
    stampHostTabLabelsMenuItem(menu);
    menu.dataset.canvasLabelsSynced = "1";
  }
  let label;
  let targetSidebar;
  if (info.currentSidebar === "secondary") {
    label = "Move to main drawer";
    targetSidebar = "primary";
  } else {
    label = "Move to second drawer";
    targetSidebar = "secondary";
  }
  dlog(`[tabmove] injectCanvasItem: tabId="${info.tabId}" currentSidebar=${info.currentSidebar} -> target=${targetSidebar} label="${label}"`);
  const canShowMove = targetSidebar === "primary" || getSettings().secondSidebarEnabled;
  if (canShowMove) {
    appendMenuDivider(menu);
    appendCanvasMenuItem(menu, label, () => {
      dlog(`[tabmove] context-menu CLICK: tabId="${info.tabId}" target=${targetSidebar} label="${label}"`);
      placementFirstMoveByLiveId(info.tabId, targetSidebar).catch((err) => {
        dwarn("[tabmove] context-menu placement-first move failed:", err);
        dispatchMoveByLiveId(info.tabId, false).catch((err2) => {
          dwarn("[tabmove] context-menu dispatchMoveByLiveId fallback also failed:", err2);
        });
      });
    });
  } else {
    dwarn(`[tabmove] injectCanvasItem: move ABORTED — secondSidebarEnabled=false, move not injected for tabId="${info.tabId}"`);
  }
  if (isOsModeEnabled() && menuLooksLikeTabMenu(menu)) {
    const side = info.currentSidebar;
    let windowOpen = false;
    try {
      const host = getHost();
      const model = getModel();
      const key = host?.findKey?.(info.tabId) ?? null;
      windowOpen = !!(key && model && model.active[side] === key);
    } catch {
      windowOpen = false;
    }
    appendMenuDivider(menu);
    if (windowOpen) {
      appendCanvasMenuItem(menu, "Minimize", () => {
        Promise.resolve().then(() => (init_actions(), {})).then((m) => minimizeWindowByLiveId(info.tabId, side)).catch((err) => dwarn("[os] context-menu minimize failed:", err));
      });
    }
    appendCanvasMenuItem(menu, "Close", () => {
      Promise.resolve().then(() => (init_actions(), {})).then((m) => closeWindowByLiveId(info.tabId)).catch((err) => dwarn("[os] context-menu close failed:", err));
    });
  }
  clampMenuToViewport(menu);
}
var _contextMenuListenersActive = false;
var _handlers = { docCtxCapture: null, docClick: null, docScroll: null, docKey: null };
function startContextMenuListener() {
  if (_contextMenuListenersActive)
    return;
  const docCtxCapture = (e) => {
    const evt = e;
    hideAssignmentMenu();
    const target = evt.target;
    const tabBtn = target?.closest?.("button[title]");
    if (!tabBtn) {
      _pendingTabInfo = null;
      return;
    }
    if (isSettingsButton(tabBtn)) {
      _pendingTabInfo = null;
      return;
    }
    if (tabBtn.classList.contains("sidebar-ux-main-tab-mirror-btn")) {
      dlog("[tabmove] docCtxCapture: main-mirror btn — host forward handles it");
      _pendingTabInfo = null;
      return;
    }
    const sidebar = getMainSidebar();
    if (!sidebar || !sidebar.contains(tabBtn)) {
      dlog("[tabmove] docCtxCapture: skip (not in host sidebar)", {
        title: tabBtn.getAttribute("title"),
        classes: tabBtn.className
      });
      _pendingTabInfo = null;
      return;
    }
    const title = tabBtn.getAttribute("title") || "";
    const dataTabId = tabBtn.getAttribute("data-tab-id");
    let tabId;
    if (dataTabId) {
      tabId = dataTabId;
    } else {
      findStoreData(true);
      const tabs = getDrawerTabs();
      const matchedTab = tabs.find((t) => t.title === title);
      tabId = matchedTab?.id || title;
    }
    const currentSidebar = getTabSidebar(tabId);
    dlog(`[tabmove] docCtxCapture: tabBtn title="${title}" data-tab-id="${dataTabId || "(none)"}" ` + `-> resolved tabId="${tabId}" currentSidebar=${currentSidebar} ` + `(source=${dataTabId ? "data-tab-id" : "store-title-fallback"})`);
    _pendingTabInfo = { tabId, currentSidebar, btn: tabBtn };
    _injected = false;
    startObserver();
  };
  const docClick = (e) => {
    const t = e.target;
    const menu = document.querySelector(".canvas-tab-context-menu");
    if (menu && t && menu.contains(t))
      return;
    hideAssignmentMenu();
  };
  const docScroll = () => hideAssignmentMenu();
  const docKey = (e) => {
    if (e.key === "Escape")
      hideAssignmentMenu();
  };
  document.addEventListener("contextmenu", docCtxCapture, true);
  document.addEventListener("click", docClick);
  document.addEventListener("scroll", docScroll, true);
  document.addEventListener("keydown", docKey);
  _handlers = { docCtxCapture, docClick, docScroll, docKey };
  _contextMenuListenersActive = true;
}
function stopContextMenuListener() {
  if (!_contextMenuListenersActive)
    return;
  const h = _handlers;
  if (h.docCtxCapture)
    document.removeEventListener("contextmenu", h.docCtxCapture, true);
  if (h.docClick)
    document.removeEventListener("click", h.docClick);
  if (h.docScroll)
    document.removeEventListener("scroll", h.docScroll, true);
  if (h.docKey)
    document.removeEventListener("keydown", h.docKey);
  _handlers = { docCtxCapture: null, docClick: null, docScroll: null, docKey: null };
  _contextMenuListenersActive = false;
  stopObserver();
  _pendingTabInfo = null;
  _injected = false;
  hideAssignmentMenu();
}

// src/setup.ts
init_log();
init_boot_diag();
init_persist_debug();
init_fiber_scan();

// src/tabs/configure-intercept.ts
init_host_settings();
init_drawer_sync();
init_log();
var _interceptActive = false;
var _clickHandler = null;
function normalizeMenuLabel(text) {
  return (text ?? "").replace(/\s+/g, " ").trim().toLocaleLowerCase();
}
function isConfigureTabsLabel(label) {
  return label === "configure tabs";
}
function isTabLabelsToggleLabel(label) {
  return label === "hide tab labels" || label === "show tab labels";
}
function startConfigureTabsIntercept() {
  if (_interceptActive)
    return;
  _interceptActive = true;
  _clickHandler = (e) => {
    if (!_interceptActive)
      return;
    const menu = findLumiverseContextMenu();
    if (!menu)
      return;
    const target = e.target;
    if (!target || typeof target.closest !== "function")
      return;
    const btn = target.closest("button");
    if (!btn || !menu.contains(btn))
      return;
    const label = normalizeMenuLabel(btn.textContent);
    if (isTabLabelsToggleLabel(label)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      dismissHostContextMenu();
      const showLabels = isShowTabLabels();
      const next = !showLabels;
      const ok = patchHostDrawerSettings({ showTabLabels: next });
      syncSecondaryTabLabels(next);
      if (ok) {
        requestAnimationFrame(() => syncSecondaryTabLabels(next));
      }
      dlog("[configure-intercept] intercepted Hide/Show tab labels", { next, ok, label });
      return;
    }
    if (!isConfigureTabsLabel(label))
      return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    dismissHostContextMenu();
    dlog("[configure-intercept] intercepted Configure Tabs click, opening modal");
    Promise.resolve().then(() => (init_configure_modal(), {})).then((m) => openConfigureTabsModal()).catch((err) => {
      dwarn("[configure-intercept] Failed to open configure modal:", err);
    });
  };
  document.addEventListener("click", _clickHandler, true);
}
function stopConfigureTabsIntercept() {
  if (!_interceptActive)
    return;
  _interceptActive = false;
  if (_clickHandler) {
    document.removeEventListener("click", _clickHandler, true);
    _clickHandler = null;
  }
}
function dismissHostContextMenu() {
  document.dispatchEvent(new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true
  }));
}

// src/setup.ts
init_reflow();

// src/modals/weaver-lane.ts
init_store();
init_reflow();
init_log();
init_styles();
init_state();
init_strip_gutter();
init_mobile_exclusion();
var WEAVER_LANE_STYLE_ID = "canvas-weaver-lane-styles";
var WEAVER_LANE_ATTR = "data-canvas-weaver-lane";
var WEAVER_INSET_L_VAR = "--sidebar-ux-weaver-inset-l";
var WEAVER_INSET_R_VAR = "--sidebar-ux-weaver-inset-r";
var PIN_HOST_SEL3 = ".sidebar-ux-tab-list-pin-host";
var _observer3 = null;
var _rafId2 = null;
var _active5 = false;
var _resizeListening = false;
var _pollTimer = null;
var _taggedDialog = null;
var _drawersClosedForWeaver = false;
var POLL_MS = 250;
function closeBothDrawersForWeaver() {
  Promise.resolve().then(() => (init_secondary(), {})).then((m) => {
    try {
      if (isSecondarySidebarOpen())
        closeSecondarySidebar();
    } catch (err) {
      dwarn("[weaver-lane] closeSecondarySidebar failed:", err);
    }
  }).catch((err) => dwarn("[weaver-lane] secondary import failed:", err));
  Promise.resolve().then(() => (init_main_mirror_drawer(), {})).then((m) => {
    try {
      if (isMainMirrorActive()) {
        if (isCanvasMainOpen())
          closeCanvasMainDrawer();
        return;
      }
    } catch (err) {
      dwarn("[weaver-lane] closeCanvasMainDrawer failed:", err);
    }
    closeHostMainDrawer();
  }).catch((err) => {
    dwarn("[weaver-lane] main-mirror import failed:", err);
    closeHostMainDrawer();
  });
}
function closeHostMainDrawer() {
  Promise.all([
    Promise.resolve().then(() => (init_store(), {})),
    Promise.resolve().then(() => ({})),
    Promise.resolve().then(() => (init_main_persist(), {}))
  ]).then(([storeMod, dom, persist]) => {
    try {
      findStoreData(true);
      const snap = getStoreSnapshot();
      if (snap && typeof snap.closeDrawer === "function") {
        snap.closeDrawer();
        return;
      }
    } catch (err) {
      dwarn("[weaver-lane] store closeDrawer failed:", err);
    }
    try {
      const wrapper = getMainWrapper();
      if (!wrapper)
        return;
      const cls = wrapper.classList?.toString?.() ?? String(wrapper.className || "");
      if (!cls.includes("wrapperOpen"))
        return;
      const btn = findDrawerToggleButton(wrapper);
      if (btn) {
        try {
          btn.click();
        } catch {}
      }
    } catch (err) {
      dwarn("[weaver-lane] closeHostMainDrawer failed:", err);
    }
  }).catch((err) => dwarn("[weaver-lane] host main close import failed:", err));
}
function injectWeaverLaneStyles() {
  injectStyles(WEAVER_LANE_STYLE_ID, `
    [${WEAVER_LANE_ATTR}="1"] {
      position: fixed !important;
      inset: unset !important;
      top: 0 !important;
      bottom: 0 !important;
      left: var(${WEAVER_INSET_L_VAR}, 0px) !important;
      right: var(${WEAVER_INSET_R_VAR}, 0px) !important;
      /* Beat host --app-scaled-viewport-width which ignores strip insets. */
      width: auto !important;
      height: auto !important;
      max-width: none !important;
      max-height: none !important;
      box-sizing: border-box !important;
      overflow: hidden !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
    }
    /* Host .shell uses 95vw of the full viewport — size to the strip lane. */
    [${WEAVER_LANE_ATTR}="1"] > * {
      width: min(100%, 1180px) !important;
      max-width: 100% !important;
      height: min(100%, 880px) !important;
      max-height: 100% !important;
      box-sizing: border-box !important;
      flex: 0 1 auto !important;
    }
  `);
}
function setImportant2(el, prop, value) {
  el.style.setProperty(prop, value, "important");
}
function clearLaneInlineStyles(el) {
  for (const prop of [
    "position",
    "inset",
    "top",
    "bottom",
    "left",
    "right",
    "width",
    "height",
    "max-width",
    "max-height",
    "box-sizing",
    "overflow",
    "display",
    "align-items",
    "justify-content"
  ]) {
    el.style.removeProperty(prop);
  }
}
function clearShellInlineStyles(dialog) {
  const shell = dialog.firstElementChild;
  if (!shell)
    return;
  for (const prop of ["width", "max-width", "height", "max-height", "box-sizing", "flex"]) {
    shell.style.removeProperty(prop);
  }
}
function clearWeaverInsetVars() {
  if (typeof document === "undefined")
    return;
  const root = document.documentElement;
  root.style.removeProperty(WEAVER_INSET_L_VAR);
  root.style.removeProperty(WEAVER_INSET_R_VAR);
}
function measurePinStripInsets() {
  let left = 0;
  let right = 0;
  let top = 0;
  let bottom = 0;
  if (typeof document === "undefined" || typeof window === "undefined") {
    return { left, right, top, bottom };
  }
  const vw = document.documentElement.clientWidth || window.innerWidth || 0;
  const cap = TAB_LIST_WIDTH_PX + 8;
  for (const el of document.querySelectorAll(PIN_HOST_SEL3)) {
    const style = window.getComputedStyle?.(el);
    if (style && (style.display === "none" || style.visibility === "hidden"))
      continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1)
      continue;
    if (el.getAttribute?.("data-strip-axis") === "horizontal") {
      const edge = el.getAttribute?.("data-strip-edge");
      const h = Math.min(el.offsetHeight || rect.height, cap);
      if (edge === "top")
        top = Math.max(top, h);
      else if (edge === "bottom")
        bottom = Math.max(bottom, h);
      continue;
    }
    const w = el.offsetWidth;
    if (w < 8)
      continue;
    const mid = rect.left + rect.width / 2;
    const strip = Math.min(w, cap);
    if (mid < vw / 2)
      left = Math.max(left, strip);
    else
      right = Math.max(right, strip);
  }
  return { left, right, top, bottom };
}
function computeWeaverStripInsets() {
  const zero = { left: 0, right: 0, top: 0, bottom: 0 };
  if (typeof document === "undefined")
    return zero;
  if (isMobileViewport() && !isHorizontalStrip())
    return zero;
  if (!isTaskbarModeEnabled())
    return zero;
  const horizontal = isHorizontalStrip();
  let gutters = { left: 0, right: 0 };
  if (!horizontal) {
    try {
      gutters = computeStripGutters();
    } catch (err) {
      dwarn("[weaver-lane] computeStripGutters failed:", err);
    }
  }
  const live = measurePinStripInsets();
  return {
    left: Math.max(gutters.left, live.left),
    right: Math.max(gutters.right, live.right),
    top: live.top,
    bottom: live.bottom
  };
}
function applyLaneGeometry(dialog) {
  const insets = computeWeaverStripInsets();
  try {
    const root = document.documentElement;
    root.style.setProperty(WEAVER_INSET_L_VAR, `${insets.left}px`);
    root.style.setProperty(WEAVER_INSET_R_VAR, `${insets.right}px`);
  } catch (err) {
    dwarn("[weaver-lane] publish weaver inset vars failed:", err);
  }
  setImportant2(dialog, "position", "fixed");
  setImportant2(dialog, "inset", "unset");
  setImportant2(dialog, "top", `${insets.top}px`);
  setImportant2(dialog, "bottom", `${insets.bottom}px`);
  setImportant2(dialog, "left", `${insets.left}px`);
  setImportant2(dialog, "right", `${insets.right}px`);
  setImportant2(dialog, "width", "auto");
  setImportant2(dialog, "height", "auto");
  setImportant2(dialog, "max-width", "none");
  setImportant2(dialog, "max-height", "none");
  setImportant2(dialog, "box-sizing", "border-box");
  setImportant2(dialog, "overflow", "hidden");
  setImportant2(dialog, "display", "flex");
  setImportant2(dialog, "align-items", "center");
  setImportant2(dialog, "justify-content", "center");
  const shell = dialog.firstElementChild;
  if (shell) {
    setImportant2(shell, "width", "min(100%, 1180px)");
    setImportant2(shell, "max-width", "100%");
    setImportant2(shell, "height", "min(100%, 880px)");
    setImportant2(shell, "max-height", "100%");
    setImportant2(shell, "box-sizing", "border-box");
    setImportant2(shell, "flex", "0 1 auto");
  }
}
function findWeaverDialog() {
  if (typeof document === "undefined")
    return null;
  const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
  for (const d of dialogs) {
    const label = (d.getAttribute("aria-label") || "").toLowerCase();
    if (label.includes("weaver"))
      return d;
    if (d.getAttribute(WEAVER_LANE_ATTR) === "1")
      return d;
  }
  let modal = null;
  try {
    modal = getActiveModal(true);
  } catch (err) {
    dwarn("[weaver-lane] getActiveModal failed:", err);
  }
  if (modal === "weaver") {
    return document.querySelector('[role="dialog"][aria-modal="true"]');
  }
  return null;
}
function clearTaggedDialog() {
  if (_taggedDialog) {
    clearShellInlineStyles(_taggedDialog);
    clearLaneInlineStyles(_taggedDialog);
    _taggedDialog.removeAttribute(WEAVER_LANE_ATTR);
    _taggedDialog = null;
  } else if (typeof document !== "undefined") {
    const tagged = document.querySelector(`[${WEAVER_LANE_ATTR}="1"]`);
    if (tagged) {
      clearShellInlineStyles(tagged);
      clearLaneInlineStyles(tagged);
      tagged.removeAttribute(WEAVER_LANE_ATTR);
    }
  }
  clearWeaverInsetVars();
  setResizeListening(false);
  setPoll(false);
  try {
    publishContentLaneInsets();
  } catch {}
}
function setResizeListening(on) {
  if (typeof window === "undefined")
    return;
  if (on && !_resizeListening) {
    window.addEventListener("resize", scheduleApply);
    _resizeListening = true;
  } else if (!on && _resizeListening) {
    window.removeEventListener("resize", scheduleApply);
    _resizeListening = false;
  }
}
function setPoll(on) {
  if (on && _pollTimer === null) {
    _pollTimer = setInterval(() => {
      if (!_active5) {
        setPoll(false);
        return;
      }
      scheduleApply();
    }, POLL_MS);
  } else if (!on && _pollTimer !== null) {
    clearInterval(_pollTimer);
    _pollTimer = null;
  }
}
function applyWeaverLane() {
  if (!_active5)
    return;
  const dialog = findWeaverDialog();
  if (dialog) {
    if (_taggedDialog && _taggedDialog !== dialog) {
      clearShellInlineStyles(_taggedDialog);
      clearLaneInlineStyles(_taggedDialog);
      _taggedDialog.removeAttribute(WEAVER_LANE_ATTR);
    }
    dialog.setAttribute(WEAVER_LANE_ATTR, "1");
    _taggedDialog = dialog;
    applyLaneGeometry(dialog);
    setResizeListening(true);
    setPoll(true);
    if (!_drawersClosedForWeaver) {
      _drawersClosedForWeaver = true;
      closeBothDrawersForWeaver();
    }
    return;
  }
  if (_taggedDialog || typeof document !== "undefined" && document.querySelector(`[${WEAVER_LANE_ATTR}="1"]`)) {
    clearTaggedDialog();
  }
  _drawersClosedForWeaver = false;
}
function scheduleApply() {
  if (_rafId2 !== null)
    return;
  _rafId2 = requestAnimationFrame(() => {
    _rafId2 = null;
    applyWeaverLane();
  });
}
function startWeaverLane() {
  if (_observer3) {
    return () => {};
  }
  injectWeaverLaneStyles();
  _active5 = true;
  scheduleApply();
  _observer3 = new MutationObserver(() => {
    if (!_active5)
      return;
    scheduleApply();
  });
  _observer3.observe(document.body, { childList: true, subtree: true });
  return () => {
    _active5 = false;
    if (_rafId2 !== null) {
      cancelAnimationFrame(_rafId2);
      _rafId2 = null;
    }
    if (_observer3) {
      _observer3.disconnect();
      _observer3 = null;
    }
    setPoll(false);
    clearTaggedDialog();
    _drawersClosedForWeaver = false;
  };
}

// src/host/lumiverse/implementation.ts
init_store();
init_host_settings();
init_assignment();
init_active_tab();
init_canvas_hidden();
init_secondary();
init_secondary_drawer();
init_buttons();
init_drawer_observer();
init_identity();
init_main_mirror_drawer();
init_secondary();
init_live_tab_order();
init_styles();
init_main_persist();
init_log();
init_ghost_presentation();
var DEFAULT_WIDTH = 420;
var GHOST_FACADE_GRACE_MS = 1e4;
var _facadeMissingSince = new Map;
var _ghostRetryTimers = new Map;
function clearGhostRetry(key) {
  const timer = _ghostRetryTimers.get(key);
  if (timer !== undefined) {
    clearTimeout(timer);
    _ghostRetryTimers.delete(key);
  }
}
function armGhostRetry(key) {
  clearGhostRetry(key);
  const gen = currentLifecycleGeneration();
  const timer = setTimeout(() => {
    _ghostRetryTimers.delete(key);
    if (!isLifecycleCurrent(gen))
      return;
    emitWorldChanged();
  }, GHOST_FACADE_GRACE_MS + 250);
  _ghostRetryTimers.set(key, timer);
}
function forgetMissingFacadeKey(key, restorePresentation = true) {
  _facadeMissingSince.delete(key);
  clearGhostRetry(key);
  if (restorePresentation)
    setGhostPresentationPending(key, false);
}
var _worldNotifies = new Set;
function emitWorldChanged() {
  for (const notify of Array.from(_worldNotifies))
    notify();
}
function readSecondaryWidth2() {
  if (typeof document === "undefined")
    return DEFAULT_WIDTH;
  return parseFloat(document.documentElement.style.getPropertyValue(SECONDARY_WIDTH_VAR)) || DEFAULT_WIDTH;
}
function classifyTab(tabId, drawerExtensionId) {
  const bridge = getHostBridge();
  if (bridge?.ui?.getBuiltInTabRoot) {
    try {
      if (bridge.ui.getBuiltInTabRoot(tabId))
        return "builtin";
    } catch {}
  }
  return !drawerExtensionId || drawerExtensionId === "unknown" ? "builtin" : "extension";
}
function tabKeyFromDrawerTab(t) {
  if (classifyTab(t.id, t.extensionId) === "builtin")
    return builtinKey(t.id);
  return extensionKey(t.extensionId || "unknown", t.title);
}
function liveDrawerTabs() {
  return drawerObserver.getAllTabs().map((tab) => ({
    id: tab.tabId,
    extensionId: tab.extensionId === "unknown" ? "" : tab.extensionId,
    title: tab.title,
    root: tab.button,
    titles: tab.titles,
    key: tab.key ?? tabKeyFromDrawerTab({ id: tab.tabId, extensionId: tab.extensionId, title: tab.title })
  }));
}
function resolveTabKey(key) {
  return liveIdForKey(key, liveDrawerTabs());
}
function entryLocationFor(tab, assignments) {
  const direct = assignments.get(tab.key ?? tabKeyFromDrawerTab(tab));
  if (direct)
    return direct;
  for (const [facadeKey, side] of assignments) {
    const builtin = parseBuiltinKey(facadeKey);
    if (builtin && builtin === tab.title)
      return side;
    const ext = parseExtensionKey(facadeKey);
    if (ext && ext.tabName === tab.title)
      return side;
  }
  return "primary";
}
function buildHostEntry(tab) {
  const assignments = getTabAssignments();
  const location = entryLocationFor(tab, assignments);
  const key = tab.key;
  const canvasHidden = new Set(getCanvasHiddenTabIds());
  const hostHidden = !isMainMirrorActive() ? getHostDrawerSettings()?.hiddenTabIds ? new Set(getHostDrawerSettings().hiddenTabIds) : new Set : new Set;
  const isHidden = canvasHidden.has(tab.id) || hostHidden.has(tab.id);
  const primaryActive = resolvePrimaryActiveTabId();
  const secondaryActive = getActiveSecondaryTabId();
  return {
    key,
    liveId: tab.id,
    isBuiltin: !tab.extensionId,
    location,
    isHidden,
    isActiveInPrimary: primaryActive === tab.id,
    isActiveInSecondary: secondaryActive === tab.id,
    hasContentRoot: tab.root != null
  };
}
function buildEntryFromAssignment(tabKey) {
  const assignments = getTabAssignments();
  const location = assignments.get(tabKey) === "secondary" ? "secondary" : "primary";
  const liveId = resolveTabKey(tabKey);
  const canvasHidden = new Set(getCanvasHiddenTabIds());
  const isHidden = liveId !== null && canvasHidden.has(liveId);
  const primaryActive = resolvePrimaryActiveTabId();
  const secondaryActive = getActiveSecondaryTabId();
  return {
    key: tabKey,
    liveId: "",
    isBuiltin: false,
    location,
    isHidden,
    isActiveInPrimary: liveId !== null && primaryActive === liveId,
    isActiveInSecondary: liveId !== null && secondaryActive === liveId,
    hasContentRoot: false
  };
}
function mainShellOwnsPrimarySurface() {
  try {
    return typeof document !== "undefined" && document.documentElement.classList.contains(CANVAS_MAIN_ACTIVE_CLASS) && !isMainDrawerRestorePending();
  } catch {
    return false;
  }
}

class LumiverseHost {
  _dispose = null;
  shutdown() {
    this._dispose?.();
    this._dispose = null;
    for (const key of Array.from(_ghostRetryTimers.keys()))
      clearGhostRetry(key);
    _facadeMissingSince.clear();
    clearGhostPresentationPending();
  }
  observe() {
    findStoreData(true);
    const liveTabs = liveDrawerTabs();
    const seen = new Set;
    const entries = [];
    for (const t of liveTabs) {
      const key = t.key;
      seen.add(key);
      forgetMissingFacadeKey(key);
      entries.push(buildHostEntry(t));
    }
    const liveByTitle = new Map;
    for (const t of liveTabs) {
      if (!liveByTitle.has(t.title))
        liveByTitle.set(t.title, t.key);
    }
    const assignments = getTabAssignments();
    for (const [tabKey] of assignments) {
      if (seen.has(tabKey))
        continue;
      const title = parseBuiltinKey(tabKey) ?? parseExtensionKey(tabKey)?.tabName;
      if (title && liveByTitle.has(title))
        continue;
      if (isExtensionKey(tabKey)) {
        const nowMs = Date.now();
        let missingSince = _facadeMissingSince.get(tabKey);
        if (missingSince === undefined) {
          missingSince = nowMs;
          _facadeMissingSince.set(tabKey, missingSince);
          armGhostRetry(tabKey);
          setGhostPresentationPending(tabKey, true);
        }
        if (nowMs - missingSince >= GHOST_FACADE_GRACE_MS) {
          dlog("[host] observe: extension key absent past ghost grace — dropping from observed world", {
            key: tabKey,
            missingForMs: nowMs - missingSince
          });
          forgetMissingFacadeKey(tabKey, false);
          continue;
        }
      }
      entries.push(buildEntryFromAssignment(tabKey));
      seen.add(tabKey);
    }
    for (const key of Array.from(_facadeMissingSince.keys())) {
      if (!assignments.has(key))
        forgetMissingFacadeKey(key);
    }
    const secondaryIds = readVisibleTabIdsFromList(getSecondaryTabList());
    if (secondaryIds.length > 0) {
      const primaryEntries = entries.filter((e) => e.location !== "secondary");
      const secondaryEntries = entries.filter((e) => e.location === "secondary");
      const byLiveId = new Map(secondaryEntries.map((e) => [e.liveId, e]));
      const ordered = [];
      const placed = new Set;
      for (const id of secondaryIds) {
        const entry = byLiveId.get(id);
        if (entry && !placed.has(id)) {
          ordered.push(entry);
          placed.add(id);
        }
      }
      for (const e of secondaryEntries) {
        if (!placed.has(e.liveId))
          ordered.push(e);
      }
      entries.length = 0;
      entries.push(...primaryEntries, ...ordered);
    }
    const drawerSide = getMainDrawerSide() === "left" ? "left" : "right";
    let shellOwnsPrimary = false;
    let shellPrimaryOpen = false;
    let shellPrimaryWidth = 0;
    if (mainShellOwnsPrimarySurface()) {
      shellOwnsPrimary = true;
      try {
        shellPrimaryOpen = document.documentElement.classList.contains(CANVAS_MAIN_OPEN_CLASS);
        const w = parseFloat(document.documentElement.style.getPropertyValue(MAIN_MIRROR_WIDTH_VAR));
        shellPrimaryWidth = isFinite(w) && w > 0 ? w : 0;
      } catch {}
    }
    const primaryOpen = shellOwnsPrimary ? shellPrimaryOpen : isMainDrawerOpen();
    const primaryWidth = shellOwnsPrimary ? shellPrimaryWidth || getMainDrawerWidth() || DEFAULT_WIDTH : getMainDrawerWidth() || DEFAULT_WIDTH;
    const secondaryOpen = isSecondarySidebarOpen();
    const secondaryWidth = readSecondaryWidth2();
    return {
      tabs: entries,
      inventory: drawerObserver.getSnapshot(),
      drawerSide,
      primaryOpen,
      primaryWidth,
      secondaryOpen,
      secondaryWidth
    };
  }
  resolve(key) {
    return resolveTabKey(key);
  }
  findKey(id) {
    const tabs = liveDrawerTabs();
    if (isBuiltinKey(id) || isExtensionKey(id)) {
      const live = liveIdForKey(id, tabs);
      if (live !== null) {
        const key = keyForLiveId(live, tabs);
        if (key !== null)
          return key;
      }
      return null;
    }
    return keyForLiveId(id, tabs);
  }
  async placeTab(id, to) {
    try {
      const assignments = getTabAssignments();
      const key = this.findKey(id) ?? id;
      const current = assignments.get(key) ?? "primary";
      if (current === to)
        return { placed: true };
      ensureSecondaryShellMounted({ initialOpen: false });
      if (to === "secondary") {
        await assignToSecondary(id);
        return { placed: true };
      } else {
        await unassignFromSecondary(id);
        return { placed: true };
      }
    } catch (e) {
      return { placed: false, reason: String(e) };
    }
  }
  async setOrder(side, ids) {
    try {
      dlog("[host] setOrder:start", { side, ids });
      if (side === "secondary") {
        if (!secondaryTabButtonsReady(ids)) {
          dlog("[host] setOrder:secondary-not-ready", { ids });
          return "degraded";
        }
        reorderSecondaryTabButtons(ids);
        return "ok";
      }
      reorderHostMainTabButtons(ids);
      dlog("[host] setOrder:dom-reordered", { side, ids });
      return "ok";
    } catch {
      return "failed";
    }
  }
  async setHidden(_side, ids) {
    try {
      const armedGeneration = currentLifecycleGeneration();
      const assignments = getTabAssignments();
      const sideIds = new Set;
      for (const tab of liveDrawerTabs()) {
        const assignedSide = assignments.get(tab.key);
        if (assignedSide === "secondary" === (_side === "secondary")) {
          sideIds.add(tab.id);
        }
      }
      for (const [key, assignedSide] of assignments) {
        if (assignedSide === "secondary" === (_side === "secondary"))
          sideIds.add(key);
      }
      const canvasOtherSide = getCanvasHiddenTabIds().filter((id) => !sideIds.has(id));
      const closedOnlyLiveIds = new Set;
      try {
        await Promise.resolve().then(() => init_dispatch());
        const model = getModel();
        if (model && model.closed.length > 0) {
          const hiddenKeys = new Set(model.hidden);
          for (const key of model.closed) {
            if (hiddenKeys.has(key))
              continue;
            const liveId = resolveTabKey(key);
            if (liveId)
              closedOnlyLiveIds.add(liveId);
          }
        }
      } catch {}
      if (!isLifecycleCurrent(armedGeneration)) {
        dlog("[host] setHidden: dropped post-teardown continuation");
        return "degraded";
      }
      setCanvasHiddenTabIds([
        ...canvasOtherSide,
        ...ids.filter((id) => !closedOnlyLiveIds.has(id))
      ]);
      const effective = new Set([
        ...canvasOtherSide,
        ...ids,
        ...closedOnlyLiveIds
      ]);
      applyHiddenTabIdsToMirror(effective);
      applyHiddenTabIdsToSecondary(effective);
      applyHiddenTabIdsToHostMain(effective);
      return "ok";
    } catch {
      return "failed";
    }
  }
  async activate(side, id) {
    try {
      if (side === "secondary") {
        showSecondaryTab(id, { silent: true });
        return "ok";
      }
      const tabs = liveDrawerTabs();
      const tab = tabs.find((t) => t.id === id);
      if (!tab)
        return "degraded";
      const hostBtn = findMainTabButton(id);
      if (!hostBtn) {
        dlog("[host] activate: findMainTabButton returned null", { side, id });
        return "degraded";
      }
      try {
        hostBtn.click();
      } catch {}
      return "ok";
    } catch {
      return "failed";
    }
  }
  async setDrawer(side, s) {
    try {
      if (side === "secondary") {
        if (s.open) {
          openSecondarySidebar();
        } else {
          closeSecondarySidebar();
        }
        if (s.width > 0 && typeof document !== "undefined") {
          document.documentElement.style.setProperty(SECONDARY_WIDTH_VAR, `${s.width}px`);
        }
        return "ok";
      }
      if (mainShellOwnsPrimarySurface()) {
        dlog("[host] setDrawer: shell owns primary — stale echo suppressed", {
          open: s.open,
          width: s.width
        });
        return "ok";
      }
      const current = getHostDrawerSettings();
      if (current) {
        const patch = {};
        if (s.width > 0) {
          patch.width = s.width;
        }
        patchHostDrawerSettings({ ...current, ...patch });
      }
      const { applyMainMirrorDrawer } = await Promise.resolve().then(() => (init_main_mirror_drawer(), {}));
      if (s.open) {
        openCanvasMainDrawer();
      } else {
        closeCanvasMainDrawer();
      }
      if (s.width > 0) {
        if (typeof document !== "undefined") {
          document.documentElement.style.setProperty(MAIN_MIRROR_WIDTH_VAR, `${s.width}px`);
        }
      }
      return "ok";
    } catch {
      return "failed";
    }
  }
  async setSide(side) {
    try {
      const ds = await Promise.resolve().then(() => (init_drawer_sync(), {}));
      const res = await applyCanvasSideChange(side);
      dlog("[host] setSide", { side, result: res.writeOk ? "ok" : "degraded" });
      return res.writeOk ? "ok" : "degraded";
    } catch {
      return "failed";
    }
  }
  onWorldChanged(cb) {
    let disposed = false;
    let scheduled = false;
    const notify = () => {
      if (disposed || scheduled)
        return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        if (!disposed)
          cb();
      });
    };
    _worldNotifies.add(notify);
    const unreg1 = drawerObserver.onTabRegistered(notify);
    const unreg2 = drawerObserver.onTabUnregistered(notify);
    let sidebarObserver = null;
    const sidebar = getMainSidebar();
    if (sidebar) {
      sidebarObserver = new MutationObserver(notify);
      sidebarObserver.observe(sidebar, { childList: true, subtree: true });
    }
    let bodyObserver = null;
    if (!sidebar && typeof document !== "undefined" && document.body) {
      bodyObserver = new MutationObserver(() => {
        const readySidebar = getMainSidebar();
        if (!readySidebar || sidebarObserver || disposed)
          return;
        drawerObserver.start();
        sidebarObserver = new MutationObserver(notify);
        sidebarObserver.observe(readySidebar, { childList: true, subtree: true });
        bodyObserver?.disconnect();
        bodyObserver = null;
        notify();
      });
      bodyObserver.observe(document.body, { childList: true, subtree: true });
    }
    let mirrorObserver = null;
    const mirror = getMainMirrorDrawer();
    if (mirror) {
      mirrorObserver = new MutationObserver(notify);
      mirrorObserver.observe(mirror, {
        attributes: true,
        attributeFilter: ["class"],
        subtree: true
      });
    }
    const tabs = liveDrawerTabs();
    if (tabs.length > 0) {
      notify();
    }
    const dispose = () => {
      disposed = true;
      _worldNotifies.delete(notify);
      unreg1();
      unreg2();
      sidebarObserver?.disconnect();
      bodyObserver?.disconnect();
      mirrorObserver?.disconnect();
    };
    this._dispose = dispose;
    return dispose;
  }
}

// src/setup.ts
init_dispatch();
init_hidden_tabs();
function setup(ctx) {
  const generation = beginLifecycle();
  bootStep(`setup-start gen=${generation}`);
  const cancelBootWatchdog = armBootWatchdog(() => {
    if (generation === currentLifecycleGeneration()) {
      bootError(`setup-stall gen=${generation}`, new Error("boot did not finish in time"));
    }
  });
  dlog(`start gen=${generation}`);
  cancelLoadSavedLayout({ preserveGuard: true });
  cleanupAll();
  setBackendCtx(ctx);
  setLayoutRepoBackendCtx(ctx);
  setSettingsRepoBackendCtx(ctx);
  const unsubLayoutSaveResults = bindLayoutSaveResultBridge();
  const unsubSettingsSaveResults = bindSettingsSaveResultBridge();
  registerCleanup(() => {
    unsubLayoutSaveResults();
    unsubSettingsSaveResults();
  });
  registerCleanup(startTrackCheck(ctx));
  setHostBridgeContext(ctx);
  syncPersistDebugToBackend((msg) => ctx.sendToBackend(msg));
  plog(`setup start gen=${generation}`);
  let active = true;
  const isCurrent = () => active && generation === currentLifecycleGeneration();
  beginMainDrawerRestoreGuard();
  registerCleanup(() => {
    try {
      teardownMainMirror();
    } catch (err) {
      dwarn("teardownMainMirror on disable failed:", err);
    }
  });
  registerCleanup(() => {
    try {
      showAllMainTabButtons();
    } catch (err) {
      dwarn("showAllMainTabButtons on disable failed:", err);
    }
  });
  registerCleanup(unsuppressMainDrawer);
  registerCleanup(cancelModeReveal);
  registerCleanup(resetCanvasHiddenTabIds);
  registerCleanup(cancelScheduledHiddenTabsSync);
  const flushOnUnload = () => {
    try {
      flushPendingSaves();
    } catch (err) {
      dwarn("flushPendingSaves on unload failed:", err);
    }
  };
  window.addEventListener("pagehide", flushOnUnload);
  window.addEventListener("beforeunload", flushOnUnload);
  const onVisibilityChange = () => {
    if (document.visibilityState === "hidden")
      flushOnUnload();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);
  registerCleanup(() => {
    window.removeEventListener("pagehide", flushOnUnload);
    window.removeEventListener("beforeunload", flushOnUnload);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  });
  registerCleanup(() => {
    try {
      flushPendingSaves();
    } catch (err) {
      dwarn("flushPendingSaves on teardown failed:", err);
    }
  });
  registerCleanup(() => {
    document.getElementById("canvas-ux-context-menu-styles")?.remove();
    document.getElementById("canvas-os-start-menu-styles")?.remove();
    document.getElementById("sidebar-ux-reflow")?.remove();
    clearChatMargins();
    clearWelcomeReflow();
    document.getElementById("canvas-ux-secondary-mobile")?.remove();
    document.getElementById("sidebar-ux-shadow-disable-desktop")?.remove();
    document.getElementById("sidebar-ux-shadow-disable-mobile")?.remove();
    document.getElementById("sidebar-ux-location-horizontal")?.remove();
  });
  registerCleanup(cancelLayoutSave);
  mountSettingsPanel(ctx);
  for (const teardown of alwaysCleanups()) {
    registerCleanup(teardown);
  }
  Promise.all([
    loadLayoutFromDisk().catch((err) => {
      dwarn("Canvas: loadLayoutFromDisk failed:", err);
      return { status: "error", reason: String(err) };
    }),
    loadSettingsFromDisk().catch((err) => {
      dwarn("Canvas: loadSettingsFromDisk failed:", err);
      return { status: "error", reason: String(err) };
    })
  ]).then(async ([layoutResult, settingsResult]) => {
    dlog(`load resolved gen=${generation} layoutStatus=${layoutResult.status} settingsStatus=${settingsResult.status}`);
    bootStep(`loads-resolved gen=${generation}`, `layout=${layoutResult.status} settings=${settingsResult.status}`);
    if (!isCurrent()) {
      plog(`setup load ignored stale gen=${generation} current=${currentLifecycleGeneration()}`);
      cancelBootWatchdog();
      return;
    }
    if (settingsResult.status === "ok" || settingsResult.status === "empty") {
      armSettingsRepo();
    } else {
      dwarn(`Canvas: settings load ${settingsResult.status}: ${settingsResult.reason ?? "unknown"}`);
    }
    if (layoutResult.status === "ok" || layoutResult.status === "empty") {
      armLayoutRepo();
    } else {
      dwarn(`Canvas: layout load ${layoutResult.status}: ${layoutResult.reason ?? "unknown"}`);
    }
    const layout = layoutResult.status === "ok" ? layoutResult.data : null;
    if (layout?.version && layout.version !== CANVAS_VERSION) {
      dwarn(`Layout was saved by v${layout.version}, running v${CANVAS_VERSION}. ` + `Hard-refresh (Ctrl+F5) to load the updated extension.`);
    }
    const settingsPayload = settingsResult.status === "ok" ? settingsResult.data : null;
    setMobileViewportActive(isMobileViewport());
    hydrateSettings(settingsPayload?.settings ?? null);
    setDebug(getSettings().debugMode);
    setLastLoadedLayout(layout);
    try {
      await Promise.resolve().then(() => init_state());
      hydrateModeLayoutSlots(layout);
    } catch {}
    logPersistLoad("hydrate", {
      layout: layout ?? null,
      generation,
      reason: layout == null ? "null-layout→defaults" : "from-disk"
    });
    if (layout == null) {
      plog(`hydrate applied in-memory defaults (disk layout was null)`);
    }
    bootStep(`hydrate gen=${generation}`, layout == null ? "in-memory defaults (layout was null)" : "from-disk");
    try {
      await Promise.resolve().then(() => init_hidden_tabs());
      hydrateCanvasHiddenFromLayout(layout);
    } catch {}
    refreshSettingsPanel();
    if (getSettings().debugMode)
      installDebugEscapeHatch();
    try {
      const ok = await ensureUiPanelsPermission();
      if (!ok) {
        dwarn("Canvas: ui_panels permission not granted — built-in tab moves to " + "the second drawer will fail until the user grants panel access.");
      }
    } catch (err) {
      dwarn("Canvas: ensureUiPanelsPermission failed:", err);
    }
    if (!isCurrent())
      return;
    beginMainDrawerRestoreGuard();
    for (const feature of FEATURES) {
      if (!isCurrent())
        return;
      feature.init?.(ctx);
    }
    for (const feature of FEATURES) {
      if (!isCurrent())
        return;
      if (!feature.mount)
        continue;
      if (!feature.unconditional && !getSettings()[feature.id])
        continue;
      dlog(`mounting feature ${String(feature.id)}`);
      const teardown = feature.mount(ctx, layout);
      if (typeof teardown === "function")
        registerCleanup(teardown);
      dlog(`mounted feature ${String(feature.id)}`);
    }
    dlog(`all features mounted`);
    bootStep(`features-mounted gen=${generation}`);
    dlog(`startSideChangeWatcher`);
    startSideChangeWatcher();
    dlog(`startSideChangeWatcher done`);
    dlog(`startMainDrawerPersistence`);
    startMainDrawerPersistence();
    dlog(`startMainDrawerPersistence done`);
    registerCleanup(stopMainDrawerPersistence);
    dlog(`startMobileExclusion`);
    registerCleanup(startMobileExclusion(setMobileViewportActive));
    dlog(`startMobileExclusion done`);
    dlog(`drawerObserver.onTabRegistered`);
    drawerObserver.onTabRegistered(() => {
      tagMainSidebarButtons();
      Promise.resolve().then(() => (init_hidden_tabs(), {})).then((m) => {
        scheduleSyncHiddenTabsFromHost({
          unhideHostTabs: getSettings().unhideVanillaTabs
        });
      }).catch(() => {});
      Promise.resolve().then(() => (init_configure_modal(), {})).then((m) => {
        refreshConfigureDraftFromLive();
      }).catch(() => {});
    });
    dlog(`drawerObserver.start`);
    drawerObserver.start();
    dlog(`drawerObserver.start done`);
    dlog(`initSecondaryDrawer`);
    initSecondaryDrawer(ctx);
    dlog(`initSecondaryDrawer done`);
    registerCleanup(startGhostTabSweeper());
    dlog(`startContextMenuListener`);
    startContextMenuListener();
    dlog(`startContextMenuListener done`);
    registerCleanup(stopContextMenuListener);
    dlog(`startConfigureTabsIntercept`);
    startConfigureTabsIntercept();
    dlog(`startConfigureTabsIntercept done`);
    registerCleanup(stopConfigureTabsIntercept);
    dlog(`startWeaverLane`);
    registerCleanup(startWeaverLane());
    dlog(`startWeaverLane done`);
    registerCleanup(() => {
      teardownSecondaryDrawer();
      clearTabListPosition();
    });
    dlog(`new LumiverseHost`);
    const coreHost = new LumiverseHost;
    try {
      dlog(`bootstrapFromLayout:start`);
      bootstrapFromLayout(layout, coreHost, CANVAS_VERSION);
      dlog(`bootstrapFromLayout:returned (async reconcile still in flight)`);
      bootStep(`bootstrap gen=${generation}`);
    } catch (bootstrapErr) {
      dlog(`bootstrapFromLayout:threw`, bootstrapErr);
      bootError(`bootstrapFromLayout gen=${generation}`, bootstrapErr);
      dwarn("Canvas: bootstrapFromLayout threw synchronously:", bootstrapErr);
      throw bootstrapErr;
    }
    try {
      await Promise.resolve().then(() => init_chrome_locations());
      reconcileChromeLocations();
    } catch {}
    refreshSettingsPanel();
    registerCleanup(() => {
      shutdown();
      coreHost.shutdown();
    });
    registerCleanup(clearTabListPosition);
    try {
      await Promise.race([
        bootPlacementDone(),
        new Promise((resolve) => setTimeout(resolve, 1500))
      ]);
    } catch {}
    if (!isCurrent()) {
      dlog(`setup():.then superseded before mode-recovery gen=${generation}`);
      return;
    }
    dlog(`applyMainDrawer:pre`);
    const s = getSettings();
    const facetOpen = !!s.persistDrawerOpenState;
    const facetWidth = !!s.persistDrawerWidth;
    await Promise.resolve().then(() => init_mode_recovery());
    if (!isCurrent()) {
      dlog(`setup():.then superseded after mode-recovery import gen=${generation}`);
      return;
    }
    const entering = planModeRecovery(layout);
    if (entering) {
      dlog(`modeRecovery:enter`);
      await recoverModeLayoutAtBoot(entering);
      bootStep(`mode-recovery gen=${generation}`);
      dlog(`modeRecovery:done`);
    } else if (facetOpen || facetWidth) {
      dlog(`applyMainDrawer:call`);
      applyMainDrawer(layout);
      dlog(`applyMainDrawer:returned (async restore in flight)`);
    } else {
      dlog(`applyMainDrawer:skipped (no restore flags)`);
      unsuppressMainDrawer();
    }
    try {
      await Promise.resolve().then(() => init_os_mode());
      await syncOsMobileDrawerMode();
    } catch (err) {
      dlog("syncOsMobileDrawerMode failed (non-fatal)", err);
    }
    dlog(`setup():.then end gen=${generation}`);
    cancelBootWatchdog();
    bootStep(`setup-done gen=${generation}`, `elapsed since start`);
  }).catch((err) => {
    dlog(`setup():.then caught error gen=${generation}`, err);
    cancelBootWatchdog();
    bootError(`setup gen=${generation}`, err);
    if (!isCurrent())
      return;
    dwarn("Canvas: split persistence load failed, mounting with defaults:", err);
    logPersistLoad("null-response", {
      reason: "load-promise-reject",
      generation,
      layout: null
    });
    disarmLayoutRepo();
    disarmSettingsRepo();
    try {
      unsuppressMainDrawer();
    } catch {}
  });
  let disposed = false;
  return () => {
    if (disposed)
      return;
    disposed = true;
    active = false;
    cancelBootWatchdog();
    if (generation !== currentLifecycleGeneration())
      return;
    plog(`setup teardown gen=${generation}`);
    endLifecycle(generation);
    cleanupAll();
    cancelLoadSavedLayout();
    disarmLayoutRepo();
    disarmSettingsRepo();
    setSettingsRepoBackendCtx(null);
    clearSettingsPanelContext();
    if (getBackendCtx() === ctx)
      setBackendCtx(null);
    setHostBridgeContext(null);
  };
}

// src/frontend.ts
installBootDiag();
export {
  setup
};
